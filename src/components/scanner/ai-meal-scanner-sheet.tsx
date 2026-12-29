"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Camera,
  Upload,
  Sparkles,
  X,
  AlertTriangle,
  Loader2,
  RotateCcw,
  ArrowLeft,
  FileText,
} from 'lucide-react';
import { useLoggerStore, getTodayIsoDate, AiDraftItem } from '@/stores/logger-store';
import { db, generateId } from '@/lib/db/opencalory-db';
import { scaleNutrition } from '@/lib/nutrition/scaling';
import { resolveNewMealSlot } from '@/lib/nutrition/meal-category';
import { compressImageToJpeg } from '@/lib/media/image-compress';
import { loadStaples } from '@/lib/foods/staples-search';
import {
  consumeProgressStream,
  type AiProgressPhase,
} from '@/lib/ai/meal-scan-progress';
import { SyncUnlockCard } from '@/components/auth/sync-unlock-modal';
import { RecipeBuilderModal } from '@/components/recipes/recipe-builder-modal';
import { useFocusTrap } from '@/hooks/use-focus-trap';
import { HitlVerificationSwapModal } from './hitl-verification-swap-modal';
import { MealScanProgressPill } from './meal-scanner/meal-scan-progress-pill';
import { Stage3ReviewPanel } from './meal-scanner/stage3-review-panel';
import {
  ALL_STAGE3_MICROS,
  CLIENT_SCAN_CACHE_LIMIT,
  DEFAULT_CLIENT_SCAN_TIMEOUT_MS,
  CLIENT_TIMEOUT_GRACE_MS,
  MAX_SCAN_RETRY_ATTEMPTS,
  MEAL_SCAN_JPEG_QUALITY,
  MEAL_SCAN_MAX_DIMENSION,
  RETRYABLE_SCAN_STATUSES,
  SPECULATIVE_SCAN_DEBOUNCE_MS,
  TEXT_MEAL_EXAMPLES,
  VALID_VERIFIED_SOURCES,
  cloneDraftItems,
  normalizeDraftItem,
  parseClientRetryDelayMs,
  parseServerTimeoutHeaderMs,
  tryDeterministicRefine,
  waitWithAbort,
} from './meal-scanner/scanner-helpers';
import type {
  CustomRecipeIngredient,
  FoodLogEntry,
  FoodSource,
  MacroNutrients,
  Micronutrients,
} from '@/types/nutrition';

export { tryDeterministicRefine };

export interface AiMealScannerSheetProps {
  open: boolean;
  date?: string;
  mealSlot?: string;
  enableSpeculativeScan?: boolean;
  onClose: () => void;
}

export function AiMealScannerSheet({
  open,
  date,
  mealSlot,
  enableSpeculativeScan,
  onClose,
}: AiMealScannerSheetProps) {
  const storeDate = useLoggerStore((s) => s.activeDate);
  const storeMealSlot = useLoggerStore((s) => s.activeMealSlot);
  const effectiveDate = date ?? storeDate ?? getTodayIsoDate();
  const effectiveMealSlot = mealSlot ?? storeMealSlot ?? 'log';

  const aiDraft = useLoggerStore((s) => s.aiDraft);
  const setAiDraft = useLoggerStore((s) => s.setAiDraft);
  const resetDraft = useLoggerStore((s) => s.resetDraft);
  const syncAuthLocked = useLoggerStore((s) => s.syncAuthLocked);

  const [inputMode, setInputMode] = useState<'photo' | 'text'>('photo');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [contextPrompt, setContextPrompt] = useState<string>('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [scanPhase, setScanPhase] = useState<AiProgressPhase | null>(null);
  const [scanChunks, setScanChunks] = useState(0);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [scanError, setScanError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  const [refineInstruction, setRefineInstruction] = useState('');
  const [isRefining, setIsRefining] = useState(false);
  const [refineError, setRefineError] = useState<string | null>(null);
  const [isSwapModalOpen, setIsSwapModalOpen] = useState(false);
  const [swapTargetItem, setSwapTargetItem] = useState<AiDraftItem | null>(null);
  const [isRecipeBuilderOpen, setIsRecipeBuilderOpen] = useState(false);
  const [recipeSeedIngredients, setRecipeSeedIngredients] = useState<CustomRecipeIngredient[] | null>(null);
  const [showMicros, setShowMicros] = useState(false);
  const [isRescanning, setIsRescanning] = useState(false);

  useFocusTrap(sheetRef, open && !isSwapModalOpen && !isRecipeBuilderOpen);

  useEffect(() => {
    const hasUnsavedWork = open && Boolean(
      (aiDraft && aiDraft.items.length > 0) || imageDataUrl || contextPrompt.trim()
    );
    if (!hasUnsavedWork) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [open, aiDraft, imageDataUrl, contextPrompt]);
  const [isSubmittingLog, setIsSubmittingLog] = useState(false);
  const [draftRevision, setDraftRevision] = useState(0);

  const shouldSpeculate = enableSpeculativeScan ?? process.env.NODE_ENV !== 'test';
  const scanCacheRef = useRef<Map<string, AiDraftItem[]>>(new Map());
  const analyzeRequestIdRef = useRef(0);
  const inFlightScanRef = useRef<{
    key: string;
    promise: Promise<AiDraftItem[]>;
    controller: AbortController;
    isSpeculative: boolean;
    phase: AiProgressPhase | null;
    chunks: number;
  } | null>(null);

  const [prevDraft, setPrevDraft] = useState(aiDraft);
  if (aiDraft !== prevDraft) {
    setPrevDraft(aiDraft);
    if (aiDraft?.imageDataUrl) {
      setImageDataUrl(aiDraft.imageDataUrl);
      setInputMode('photo');
    } else if (aiDraft && !aiDraft.imageDataUrl && aiDraft.contextPrompt) {
      setInputMode('text');
    }
    if (aiDraft?.contextPrompt) setContextPrompt(aiDraft.contextPrompt);
  }

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) {
      setIsAnalyzing(false);
      setScanPhase(null);
      setScanChunks(0);
      setRetryAttempt(0);
      setIsRefining(false);
      setScanError(null);
      setRefineError(null);
      setRefineInstruction('');
      setIsSwapModalOpen(false);
      setSwapTargetItem(null);
      setIsRecipeBuilderOpen(false);
      setRecipeSeedIngredients(null);
      setIsRescanning(false);
      setIsSubmittingLog(false);
      if (!aiDraft) {
        setInputMode('photo');
        setImageDataUrl(null);
        setContextPrompt('');
      }
    }
  }

  const hasDraftItems = Boolean(aiDraft?.items?.length);
  const showReviewStage = hasDraftItems && !isRescanning;
  const showPreScanHitl = !showReviewStage && Boolean(imageDataUrl);

  const executeMealScan = useCallback(
    async (imgUrl: string | null, ctxPrompt: string, speculative: boolean): Promise<AiDraftItem[]> => {
      const trimmedImg = imgUrl ? imgUrl.trim() : '';
      const trimmedPrompt = ctxPrompt.trim();
      const cacheKey = `${trimmedImg || 'text-only'}::${trimmedPrompt}`;

      const cached = scanCacheRef.current.get(cacheKey);
      if (cached) return cloneDraftItems(cached);

      const activeInFlight = inFlightScanRef.current;
      if (activeInFlight && activeInFlight.key === cacheKey) {
        if (!speculative) {
          activeInFlight.isSpeculative = false;
          setScanPhase(activeInFlight.phase ?? 'connecting');
          setScanChunks(activeInFlight.chunks);
        }
        return cloneDraftItems(await activeInFlight.promise);
      }
      if (activeInFlight) {
        activeInFlight.controller.abort();
        inFlightScanRef.current = null;
      }

      const controller = new AbortController();
      const maxRetries = speculative ? 0 : MAX_SCAN_RETRY_ATTEMPTS;

      const updateProgress = (phase: AiProgressPhase, chunks?: number) => {
        const cur = inFlightScanRef.current;
        if (!cur || cur.controller !== controller) return;
        cur.phase = phase;
        if (typeof chunks === 'number') cur.chunks = chunks;
        if (!cur.isSpeculative) {
          setScanPhase(phase);
          if (typeof chunks === 'number') setScanChunks(chunks);
        }
      };

      const promise = (async (): Promise<AiDraftItem[]> => {
        const requestBody: { imageDataUrl?: string; contextPrompt?: string } = {
          ...(trimmedImg ? { imageDataUrl: trimmedImg } : {}),
          ...(trimmedPrompt || trimmedImg ? { contextPrompt: trimmedPrompt } : {}),
        };

        for (let attempt = 0; ; ) {
          if (!speculative) {
            setRetryAttempt(attempt);
            setScanPhase('connecting');
            setScanChunks(0);
          }

          const attemptStartedAt = Date.now();
          const attemptController = new AbortController();
          let timedOut = false;
          const onOuterAbort = () => attemptController.abort();
          controller.signal.addEventListener('abort', onOuterAbort, { once: true });
          let timeoutId = setTimeout(() => {
            timedOut = true;
            attemptController.abort();
          }, DEFAULT_CLIENT_SCAN_TIMEOUT_MS);

          let res: Response | null = null;
          let data: { items?: Partial<AiDraftItem>[]; error?: string };
          try {
            res = await fetch('/api/ai/meal-scan', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'text/event-stream, application/x-ndjson, application/json',
              },
              body: JSON.stringify(requestBody),
              signal: attemptController.signal,
            });

            const serverTimeoutMs = parseServerTimeoutHeaderMs(res.headers);
            if (serverTimeoutMs !== null) {
              clearTimeout(timeoutId);
              const remainingMs = Math.max(
                1_000,
                serverTimeoutMs + CLIENT_TIMEOUT_GRACE_MS - (Date.now() - attemptStartedAt)
              );
              timeoutId = setTimeout(() => {
                timedOut = true;
                attemptController.abort();
              }, remainingMs);
            }

            data = await consumeProgressStream<{ items?: Partial<AiDraftItem>[]; error?: string }>(res, {
              onProgress: updateProgress,
            });
          } catch (err: unknown) {
            if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
            const errStatus =
              typeof (err as { status?: unknown })?.status === 'number'
                ? (err as { status: number }).status
                : res && !res.ok
                  ? res.status
                  : undefined;

            if (errStatus === 401) {
              useLoggerStore.getState().setSyncAuthLocked(true);
              throw new Error(
                err instanceof Error && err.message
                  ? err.message
                  : 'Sync & AI locked. Enter your passphrase below to unlock and retry.'
              );
            }

            if (errStatus !== undefined) {
              const errMsg = err instanceof Error && err.message ? err.message : `Meal scan failed with status ${errStatus}`;
              const canRetry =
                attempt < maxRetries &&
                !controller.signal.aborted &&
                RETRYABLE_SCAN_STATUSES.has(errStatus) &&
                !(errStatus === 503 && /not configured/i.test(errMsg));
              if (canRetry) {
                const delayMs = parseClientRetryDelayMs(res?.headers, attempt);
                attempt += 1;
                await waitWithAbort(delayMs, controller.signal);
                continue;
              }
              throw new Error(errMsg);
            }

            if (timedOut) throw new Error('AI meal scan timed out. Please try again.');
            if (attempt < maxRetries) {
              const delayMs = parseClientRetryDelayMs(undefined, attempt);
              attempt += 1;
              await waitWithAbort(delayMs, controller.signal);
              continue;
            }
            throw err instanceof Error ? err : new Error('Network error while scanning meal. Please try again.');
          } finally {
            clearTimeout(timeoutId);
            controller.signal.removeEventListener('abort', onOuterAbort);
          }

          if (!Array.isArray(data?.items) || data.items.length === 0) {
            if (attempt < maxRetries && !controller.signal.aborted) {
              const delayMs = parseClientRetryDelayMs(res?.headers, attempt);
              attempt += 1;
              await waitWithAbort(delayMs, controller.signal);
              continue;
            }
            throw new Error('No food items detected. Please try again or add items manually.');
          }

          const itemsWithIds = data.items.map((it) => normalizeDraftItem(it, 'Unknown food', false));
          if (scanCacheRef.current.has(cacheKey)) {
            scanCacheRef.current.delete(cacheKey);
          } else if (scanCacheRef.current.size >= CLIENT_SCAN_CACHE_LIMIT) {
            const oldestKey = scanCacheRef.current.keys().next().value;
            if (oldestKey !== undefined) scanCacheRef.current.delete(oldestKey);
          }
          scanCacheRef.current.set(cacheKey, cloneDraftItems(itemsWithIds));
          return itemsWithIds;
        }
      })().finally(() => {
        if (inFlightScanRef.current?.controller === controller) inFlightScanRef.current = null;
      });

      inFlightScanRef.current = { key: cacheKey, promise, controller, isSpeculative: speculative, phase: 'connecting', chunks: 0 };
      return cloneDraftItems(await promise);
    },
    []
  );

  useEffect(() => {
    if (!open && inFlightScanRef.current) {
      analyzeRequestIdRef.current += 1;
      inFlightScanRef.current.controller.abort();
      inFlightScanRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    return () => {
      analyzeRequestIdRef.current += 1;
      if (inFlightScanRef.current) {
        inFlightScanRef.current.controller.abort();
        inFlightScanRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (open && shouldSpeculate) loadStaples().catch(() => {});
  }, [open, shouldSpeculate]);

  useEffect(() => {
    if (!shouldSpeculate || !open || !showPreScanHitl || !imageDataUrl) return;
    const trimmed = contextPrompt.trim();
    const cacheKey = `${imageDataUrl}::${trimmed}`;
    if (scanCacheRef.current.has(cacheKey) || inFlightScanRef.current?.key === cacheKey) return;
    const timer = setTimeout(() => {
      executeMealScan(imageDataUrl, trimmed, true).catch(() => {});
    }, SPECULATIVE_SCAN_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [shouldSpeculate, open, showPreScanHitl, imageDataUrl, contextPrompt, executeMealScan]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSwapModalOpen && !isRecipeBuilderOpen) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isSwapModalOpen, isRecipeBuilderOpen, onClose]);

  const handleChangeGrams = useCallback(
    (itemId: string, newGrams: number) => {
      const cur = useLoggerStore.getState().aiDraft;
      if (cur) setAiDraft({ ...cur, items: cur.items.map((it) => (it.id === itemId ? { ...it, grams: newGrams } : it)) });
    },
    [setAiDraft]
  );

  const handleDeleteItem = useCallback(
    (itemId: string) => {
      const cur = useLoggerStore.getState().aiDraft;
      if (cur) setAiDraft({ ...cur, items: cur.items.filter((it) => it.id !== itemId) });
    },
    [setAiDraft]
  );

  const handleOpenSwapModal = useCallback((item: AiDraftItem) => {
    setSwapTargetItem(item);
    setIsSwapModalOpen(true);
  }, []);

  const handleSwapItem = useCallback(
    (
      targetItemId: string,
      verifiedItem: {
        name: string;
        per100g: MacroNutrients;
        microsPer100g?: Micronutrients;
        verifiedSource: string;
        verifiedFoodId: string;
      }
    ) => {
      const cur = useLoggerStore.getState().aiDraft;
      if (!cur) return;
      setAiDraft({
        ...cur,
        items: cur.items.map((it) => (it.id === targetItemId ? { ...it, ...verifiedItem } : it)),
      });
    },
    [setAiDraft]
  );

  const handleAddCustomItem = useCallback(
    (newItem: AiDraftItem) => {
      const cur = useLoggerStore.getState().aiDraft || { imageDataUrl: null, contextPrompt: '', items: [] };
      setAiDraft({ ...cur, items: [...cur.items, newItem] });
    },
    [setAiDraft]
  );

  const draftItems = aiDraft?.items;
  const { totalCalories, totalProtein, totalCarbs, totalFat, totalFiber, totalMicros } = useMemo(() => {
    let calories = 0, protein = 0, carbs = 0, fat = 0, fiber = 0;
    const microsMap: Record<string, number> = Object.fromEntries(ALL_STAGE3_MICROS.map((m) => [m.key, 0]));
    if (draftItems) {
      for (const item of draftItems) {
        const { macros, micros } = scaleNutrition(item.per100g, item.microsPer100g ?? {}, 'per100g', item.grams);
        calories += macros.calories;
        protein += macros.protein;
        carbs += macros.carbs;
        fat += macros.fat;
        fiber += macros.fiber;
        for (const [k, v] of Object.entries(micros)) {
          if (typeof v === 'number' && Number.isFinite(v)) microsMap[k] = (microsMap[k] ?? 0) + v;
        }
      }
    }
    return { totalCalories: calories, totalProtein: protein, totalCarbs: carbs, totalFat: fat, totalFiber: fiber, totalMicros: microsMap };
  }, [draftItems]);

  if (!open) return null;

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setScanError(null);
      setImageDataUrl(await compressImageToJpeg(file, MEAL_SCAN_MAX_DIMENSION, MEAL_SCAN_JPEG_QUALITY));
    } catch (err) {
      console.error('Failed to compress image:', err);
      setScanError('Failed to process image. Please try again with another photo.');
    }
  };

  const handleCancelScan = () => {
    analyzeRequestIdRef.current += 1;
    if (inFlightScanRef.current) {
      inFlightScanRef.current.controller.abort();
      inFlightScanRef.current = null;
    }
    setIsAnalyzing(false);
    setScanPhase(null);
    setScanChunks(0);
    setRetryAttempt(0);
  };

  const handleAnalyzeMeal = async () => {
    const trimmedContext = contextPrompt.trim();
    const effectiveImage = inputMode === 'text' ? null : imageDataUrl;
    if (!effectiveImage && !trimmedContext) return;

    const requestId = ++analyzeRequestIdRef.current;
    setIsAnalyzing(true);
    setScanPhase('connecting');
    setScanChunks(0);
    setScanError(null);

    try {
      const itemsWithIds = await executeMealScan(effectiveImage, trimmedContext, false);
      if (analyzeRequestIdRef.current !== requestId) return;
      setAiDraft({ imageDataUrl: effectiveImage, contextPrompt: trimmedContext, items: itemsWithIds });
      setIsRescanning(false);
    } catch (err: unknown) {
      const isAbortError =
        analyzeRequestIdRef.current !== requestId ||
        (err instanceof Error && err.name === 'AbortError') ||
        (typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError');
      if (!isAbortError) setScanError(err instanceof Error ? err.message : 'Failed to analyze meal');
    } finally {
      if (analyzeRequestIdRef.current === requestId) {
        setIsAnalyzing(false);
        setScanPhase(null);
        setScanChunks(0);
        setRetryAttempt(0);
      }
    }
  };

  const handleStartManualDraft = () => {
    handleCancelScan();
    setImageDataUrl(null);
    setContextPrompt('');
    setScanError(null);
    setAiDraft({ imageDataUrl: null, contextPrompt: '', items: [] });
    setSwapTargetItem(null);
    setIsSwapModalOpen(true);
    setIsRescanning(false);
  };

  const handleRefineAi = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const instruction = refineInstruction.trim();
    if (!instruction || !aiDraft || aiDraft.items.length === 0 || isRefining) return;

    const deterministicItems = tryDeterministicRefine(aiDraft.items, instruction);
    if (deterministicItems) {
      setRefineError(null);
      setAiDraft({ ...aiDraft, items: deterministicItems });
      setDraftRevision((r) => r + 1);
      setRefineInstruction('');
      return;
    }

    setIsRefining(true);
    setRefineError(null);
    try {
      const res = await fetch('/api/ai/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: aiDraft.items, instruction, contextPrompt: aiDraft.contextPrompt }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        useLoggerStore.getState().setSyncAuthLocked(true);
        throw new Error(data.error || 'Sync & AI locked. Enter your passphrase below to unlock and retry.');
      }
      if (!res.ok) throw new Error(data.error || `Refinement failed with status ${res.status}`);
      if (!Array.isArray(data.items)) throw new Error('Invalid response received from refinement service');

      const refinedItems = data.items.map((it: Partial<AiDraftItem>) => normalizeDraftItem(it, 'Refined item', true));
      setAiDraft({ ...aiDraft, items: refinedItems });
      setDraftRevision((r) => r + 1);
      setRefineInstruction('');
    } catch (err: unknown) {
      setRefineError(err instanceof Error ? err.message : 'Failed to refine meal');
    } finally {
      setIsRefining(false);
    }
  };

  const handleSaveAsRecipe = () => {
    if (!aiDraft?.items.length) return;
    setRecipeSeedIngredients(
      aiDraft.items.map((item) => {
        const safeGrams = typeof item.grams === 'number' && Number.isFinite(item.grams) && item.grams > 0 ? item.grams : 100;
        const scaled = scaleNutrition(item.per100g, item.microsPer100g ?? {}, 'per100g', safeGrams);
        return {
          foodId: item.verifiedFoodId || item.id,
          name: item.name,
          amount: safeGrams,
          unit: 'g',
          gramWeight: safeGrams,
          gramsPerUnit: 1,
          baseBasis: 'per100g',
          baseNutrients: { ...item.per100g },
          baseMicros: { ...(item.microsPer100g ?? {}) },
          nutritionSnapshot: { ...scaled.macros, micros: scaled.micros },
        };
      })
    );
    setIsRecipeBuilderOpen(true);
  };

  const handleConfirmAndLog = async () => {
    if (!aiDraft?.items.length || isSubmittingLog) return;
    setIsSubmittingLog(true);
    try {
      const now = Date.now();
      const entries: FoodLogEntry[] = aiDraft.items.map((item) => {
        const scaled = scaleNutrition(item.per100g, item.microsPer100g ?? {}, 'per100g', item.grams);
        const validSource: FoodSource =
          item.verifiedSource && VALID_VERIFIED_SOURCES.has(item.verifiedSource as FoodSource)
            ? (item.verifiedSource as FoodSource)
            : 'ai_scan';
        return {
          id: generateId(),
          date: effectiveDate,
          mealSlot: resolveNewMealSlot(effectiveMealSlot),
          foodId: item.verifiedFoodId || item.id,
          name: item.name,
          source: validSource,
          amount: item.grams,
          unit: 'g',
          nutritionSnapshot: { ...scaled.macros, micros: scaled.micros },
          createdAt: now,
        };
      });
      await db.transaction('rw', db.foodLogs, async () => {
        await db.foodLogs.bulkAdd(entries);
      });
      resetDraft();
      setInputMode('photo');
      setImageDataUrl(null);
      setContextPrompt('');
      setRefineInstruction('');
      setScanError(null);
      setRefineError(null);
      setIsSwapModalOpen(false);
      setSwapTargetItem(null);
      setIsRecipeBuilderOpen(false);
      setRecipeSeedIngredients(null);
      setIsRescanning(false);
      onClose();
    } catch (err) {
      console.error('Failed to log meal entries:', err);
    } finally {
      setIsSubmittingLog(false);
    }
  };

  const renderAnalyzeSection = (disabled: boolean) => (
    <>
      <button
        type="button"
        onClick={handleAnalyzeMeal}
        disabled={disabled || isAnalyzing}
        className="tactile-press w-full py-3 rounded-full bg-foreground text-background font-semibold text-xs hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2 shadow-xs"
      >
        {isAnalyzing ? (
          <>
            <Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-hidden="true" />
            <span>
              {retryAttempt > 0
                ? `Retrying scan (${retryAttempt + 1}/${MAX_SCAN_RETRY_ATTEMPTS + 1})...`
                : 'Analyzing meal...'}
            </span>
          </>
        ) : (
          <>
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <span>Analyze Meal</span>
          </>
        )}
      </button>
      {isAnalyzing ? (
        <MealScanProgressPill phase={scanPhase} chunks={scanChunks} onCancel={handleCancelScan} />
      ) : null}
      <p className="text-[11px] text-muted-foreground leading-snug text-center px-1">
        Photos (EXIF stripped) &amp; meal text are sent to your configured AI endpoint. Values are AI estimates—verify portions &amp; allergens before logging.
      </p>
    </>
  );

  const renderScanAuthAndError = (helpText: string) => (
    <>
      {syncAuthLocked && <SyncUnlockCard compact onUnlocked={() => setScanError(null)} />}
      {scanError && !syncAuthLocked && (
        <div className="p-3 rounded-xl bg-surface-sub border border-border text-[var(--neutral-over)] text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="flex-1 space-y-1">
            <p>{scanError}</p>
            <p className="text-[11px] text-muted-foreground">{helpText}</p>
          </div>
        </div>
      )}
    </>
  );

  const skipManualButton = (
    <div className="text-center pt-1">
      <button
        type="button"
        onClick={handleStartManualDraft}
        className="text-xs text-muted-foreground hover:text-foreground font-medium underline-offset-4 hover:underline"
      >
        Skip photo &amp; log ingredients manually
      </button>
    </div>
  );

  const summaryMacroColumns = [
    { val: totalProtein, label: 'Prot', cls: 'text-[var(--macro-protein)]' },
    { val: totalCarbs, label: 'Carb', cls: 'text-[var(--macro-carbs)]' },
    { val: totalFat, label: 'Fat', cls: 'text-[var(--macro-fat)]' },
    { val: totalFiber, label: 'Fib', cls: 'text-[var(--macro-fiber)]', testId: 'hitl-total-fiber' },
  ];

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="AI Meal Scanner"
        data-testid="ai-meal-scanner-sheet"
        className="modal-viewport-overlay z-50 flex flex-col justify-end sm:items-center sm:justify-center sm:p-6 bg-black/72 animate-backdrop-in"
        onClick={onClose}
      >
        <div
          ref={sheetRef}
          className="modal-viewport-sheet w-full max-w-lg mx-auto surface-elevated-sheet rounded-t-2xl sm:rounded-xl px-4 sm:px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5 animate-sheet-in sm:animate-modal-in flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-9 h-1 rounded-full bg-border mx-auto mb-3 shrink-0 sm:hidden" aria-hidden="true" />
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div className="flex items-center gap-2.5">
              {showPreScanHitl ? (
                <button
                  type="button"
                  onClick={() => {
                    handleCancelScan();
                    setImageDataUrl(null);
                    setScanError(null);
                  }}
                  aria-label="Back to photo upload"
                  className="touch-target tactile-press w-8 h-8 rounded-full bg-surface-sub border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-card"
                  title="Choose a different photo"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <div className="w-8 h-8 rounded-xl bg-[var(--macro-calories)]/15 flex items-center justify-center text-[var(--macro-calories)]">
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                </div>
              )}
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  {showReviewStage ? 'Review AI Meal' : showPreScanHitl ? "What's in this meal?" : 'AI Meal Scanner'}
                </h2>
                <p className="text-[11px] text-muted-foreground">Logging for {effectiveDate}</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {showReviewStage && (
                <button
                  type="button"
                  onClick={() => {
                    if (aiDraft && !aiDraft.imageDataUrl && aiDraft.contextPrompt) setInputMode('text');
                    setIsRescanning(true);
                  }}
                  aria-label="Re-scan or take new photo"
                  className="touch-target tactile-press p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-surface-sub mr-0.5"
                  title="Edit meal context / re-scan"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close AI scanner"
                className="touch-target tactile-press p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-surface-sub"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {!showReviewStage && !showPreScanHitl ? (
            <div className="pt-3.5 flex-1 overflow-y-auto overscroll-contain space-y-4">
              <div
                role="tablist"
                aria-label="Meal scan input mode"
                className="grid grid-cols-2 gap-1.5 p-1 bg-surface-sub rounded-full border border-border/60"
              >
                {([
                  ['photo', 'Photo', Camera],
                  ['text', 'Describe Meal', FileText],
                ] as const).map(([mode, label, Icon]) => (
                  <button
                    key={mode}
                    type="button"
                    role="tab"
                    aria-selected={inputMode === mode}
                    onClick={() => {
                      handleCancelScan();
                      setInputMode(mode);
                      if (mode === 'text') setImageDataUrl(null);
                      setScanError(null);
                    }}
                    className={`tactile-press flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-full text-xs transition-colors ${
                      inputMode === mode
                        ? 'bg-foreground text-background font-semibold shadow-xs'
                        : 'text-muted-foreground hover:text-foreground font-medium'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              {renderScanAuthAndError(
                'Check your AI configuration in Settings, retry with a clearer description or photo, or log items manually below.'
              )}

              {inputMode === 'photo' ? (
                <div className="space-y-3">
                  <div
                    onClick={() => uploadInputRef.current?.click()}
                    className="w-full rounded-2xl border-2 border-dashed border-border hover:border-[var(--macro-calories)]/60 bg-surface-sub/50 flex flex-col items-center justify-center p-5 transition-colors cursor-pointer"
                  >
                    <div className="w-12 h-12 rounded-full bg-[var(--macro-calories)]/15 flex items-center justify-center text-[var(--macro-calories)] mb-2.5">
                      <Camera className="w-6 h-6" aria-hidden="true" />
                    </div>
                    <span className="text-xs font-semibold text-foreground">Take photo or upload image</span>
                    <span className="text-[11px] text-muted-foreground mt-1 text-center">
                      Next, tell the AI what&apos;s in your meal before scanning for higher accuracy
                    </span>

                    <div className="grid grid-cols-2 gap-2.5 w-full mt-4" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="tactile-press py-2.5 px-3 rounded-full bg-foreground text-background font-semibold text-xs hover:opacity-90 flex items-center justify-center gap-1.5 shadow-xs"
                      >
                        <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Take Photo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => uploadInputRef.current?.click()}
                        className="tactile-press py-2.5 px-3 rounded-full bg-card border border-border text-foreground hover:bg-surface-sub font-semibold text-xs flex items-center justify-center gap-1.5 shadow-xs"
                      >
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Upload Photo</span>
                      </button>
                    </div>
                  </div>

                  <input
                    ref={cameraInputRef}
                    id="meal-camera-capture"
                    data-testid="meal-camera-input"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    aria-label="Camera capture input"
                    onChange={handleImageFileChange}
                    className="sr-only"
                  />
                  <input
                    ref={uploadInputRef}
                    id="meal-photo-upload"
                    type="file"
                    accept="image/*"
                    aria-label="Upload meal photo"
                    onChange={handleImageFileChange}
                    className="sr-only"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="meal-text-description"
                      className="text-xs font-semibold text-foreground flex items-center justify-between"
                    >
                      <span>Describe what you ate</span>
                      <span className="text-[10px] font-medium text-muted-foreground">Text-only AI estimate</span>
                    </label>
                    <textarea
                      id="meal-text-description"
                      value={contextPrompt}
                      onChange={(e) => setContextPrompt(e.target.value)}
                      placeholder="Describe your meal (e.g., 2 boiled eggs, 150g white rice, and 1 cup black coffee)..."
                      rows={4}
                      autoFocus
                      className="w-full p-3 text-base sm:text-xs rounded-xl bg-surface-sub border border-border focus:border-border-focus text-foreground placeholder:text-muted-foreground/60 resize-none"
                    />
                    <p className="text-[10px] text-muted-foreground">
                      Include approximate weights, counts, brands, cooking oils, or sauces. You can review and adjust every ingredient before logging.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[10px] font-medium text-muted-foreground block">Quick examples:</span>
                    <div className="flex flex-wrap gap-1.5">
                      {TEXT_MEAL_EXAMPLES.map((example) => (
                        <button
                          key={example}
                          type="button"
                          onClick={() => setContextPrompt(example)}
                          className="tactile-press text-left px-2.5 py-1 rounded-full bg-surface-sub border border-border/60 text-[11px] text-muted-foreground hover:text-foreground hover:bg-card transition-colors"
                        >
                          {example}
                        </button>
                      ))}
                    </div>
                  </div>

                  {renderAnalyzeSection(!contextPrompt.trim())}
                </div>
              )}

              {skipManualButton}
            </div>
          ) : !showReviewStage && showPreScanHitl ? (
            <div className="pt-4 flex-1 overflow-y-auto overscroll-contain space-y-4">
              {renderScanAuthAndError(
                'Check your AI configuration in Settings, retry with a clearer photo, or skip to manual entry below.'
              )}

              <div>
                <label htmlFor="meal-photo-upload" aria-label="Upload meal photo" className="block cursor-pointer">
                  <div className="relative rounded-2xl overflow-hidden border border-border group">
                    <img src={imageDataUrl ?? undefined} alt="Meal preview" className="w-full h-44 object-cover" />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 text-white text-xs font-medium">
                      <Upload className="w-4 h-4" />
                      <span>Change Photo</span>
                    </div>
                  </div>
                  <input
                    id="meal-photo-upload"
                    type="file"
                    accept="image/*"
                    aria-label="Upload meal photo"
                    onChange={handleImageFileChange}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="meal-context-prompt"
                  className="text-xs font-semibold text-foreground flex items-center justify-between"
                >
                  <span>Tell AI what&apos;s in the meal</span>
                  <span className="text-[10px] font-medium text-primary">Before vision scan</span>
                </label>
                <textarea
                  id="meal-context-prompt"
                  value={contextPrompt}
                  onChange={(e) => setContextPrompt(e.target.value)}
                  placeholder="List ingredients, cooking oil, sauces, prep style, or weights (e.g. 2 tbsp olive oil, grilled chicken breast, basmati rice)..."
                  rows={3}
                  autoFocus
                  className="w-full p-3 text-base sm:text-xs rounded-xl bg-surface-sub border border-border focus:border-border-focus text-foreground placeholder:text-muted-foreground/60 resize-none"
                />
                <p className="text-[10px] text-muted-foreground">
                  The AI combines your notes with the photo so hidden oils, sauces, and ingredients aren&apos;t guessed wrong.
                </p>
              </div>

              <div className="pt-1 space-y-2">
                {renderAnalyzeSection(!imageDataUrl)}
                {skipManualButton}
              </div>
            </div>
          ) : (
            <Stage3ReviewPanel
              imageDataUrl={aiDraft?.imageDataUrl}
              items={aiDraft?.items ?? []}
              totalCalories={totalCalories}
              summaryMacroColumns={summaryMacroColumns}
              totalMicros={totalMicros}
              showMicros={showMicros}
              onToggleMicros={() => setShowMicros((prev) => !prev)}
              syncAuthLocked={syncAuthLocked}
              refineError={refineError}
              onClearRefineError={() => setRefineError(null)}
              draftRevision={draftRevision}
              onChangeGrams={handleChangeGrams}
              onDeleteItem={handleDeleteItem}
              onOpenSwapModal={handleOpenSwapModal}
              onAddMissingIngredient={() => {
                setSwapTargetItem(null);
                setIsSwapModalOpen(true);
              }}
              refineInstruction={refineInstruction}
              onRefineInstructionChange={setRefineInstruction}
              isRefining={isRefining}
              onSubmitRefine={handleRefineAi}
              isSubmittingLog={isSubmittingLog}
              onSaveAsRecipe={handleSaveAsRecipe}
              onConfirmAndLog={handleConfirmAndLog}
            />
          )}
        </div>
      </div>

      {isSwapModalOpen && (
        <HitlVerificationSwapModal
          open={isSwapModalOpen}
          targetItem={swapTargetItem}
          onClose={() => {
            setIsSwapModalOpen(false);
            setSwapTargetItem(null);
          }}
          onSwapItem={handleSwapItem}
          onAddCustomItem={handleAddCustomItem}
        />
      )}

      {isRecipeBuilderOpen && (
        <RecipeBuilderModal
          isOpen={isRecipeBuilderOpen}
          initialIngredients={recipeSeedIngredients}
          onClose={() => setIsRecipeBuilderOpen(false)}
        />
      )}
    </>
  );
}
