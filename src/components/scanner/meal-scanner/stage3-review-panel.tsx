'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, ChefHat, ChevronDown, Loader2, Plus, Send } from 'lucide-react';
import { SyncUnlockCard } from '@/components/auth/sync-unlock-modal';
import { HitlIngredientRow } from '@/components/scanner/hitl-ingredient-row';
import type { AiDraftItem } from '@/stores/logger-store';
import { ALL_STAGE3_MICROS } from './scanner-helpers';

export interface Stage3ReviewPanelProps {
  imageDataUrl?: string | null;
  items: AiDraftItem[];
  totalCalories: number;
  summaryMacroColumns: Array<{ val: number; label: string; cls: string; testId?: string }>;
  totalMicros: Record<string, number>;
  showMicros: boolean;
  onToggleMicros: () => void;
  syncAuthLocked: boolean;
  refineError: string | null;
  onClearRefineError: () => void;
  draftRevision: number;
  onChangeGrams: (id: string, grams: number) => void;
  onDeleteItem: (id: string) => void;
  onOpenSwapModal: (item: AiDraftItem) => void;
  onAddMissingIngredient: () => void;
  refineInstruction: string;
  onRefineInstructionChange: (value: string) => void;
  isRefining: boolean;
  onSubmitRefine: (e?: React.FormEvent) => void;
  isSubmittingLog: boolean;
  onSaveAsRecipe: () => void;
  onConfirmAndLog: () => void;
}

export function Stage3ReviewPanel({
  imageDataUrl,
  items,
  totalCalories,
  summaryMacroColumns,
  totalMicros,
  showMicros,
  onToggleMicros,
  syncAuthLocked,
  refineError,
  onClearRefineError,
  draftRevision,
  onChangeGrams,
  onDeleteItem,
  onOpenSwapModal,
  onAddMissingIngredient,
  refineInstruction,
  onRefineInstructionChange,
  isRefining,
  onSubmitRefine,
  isSubmittingLog,
  onSaveAsRecipe,
  onConfirmAndLog,
}: Stage3ReviewPanelProps) {
  return (
    <div className="pt-3 flex-1 flex flex-col min-h-0">
      <div className="bg-surface-sub rounded-2xl p-3 border border-border mb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {imageDataUrl && (
            <img
              src={imageDataUrl}
              alt="Scanned meal thumbnail"
              className="w-12 h-12 rounded-xl object-cover border border-border shrink-0"
            />
          )}
          <div className="min-w-0">
            <div className="flex items-baseline gap-1">
              <span
                data-testid="hitl-total-calories"
                className="text-xl font-bold text-[var(--macro-calories)] tabular-nums tracking-tight"
              >
                {Math.round(totalCalories)}
              </span>
              <span className="text-xs font-semibold text-muted-foreground">kcal</span>
            </div>
            <p className="text-[10px] text-muted-foreground">Total estimated meal nutrition</p>
          </div>
        </div>

        <div className="grid grid-cols-4 sm:flex sm:items-center gap-2 sm:gap-2.5 text-center sm:text-right text-xs tabular-nums text-muted-foreground border-t sm:border-t-0 border-border/50 pt-2 sm:pt-0">
          {summaryMacroColumns.map((col) => (
            <div key={col.label}>
              <span className={`block font-bold ${col.cls}`} data-testid={col.testId}>
                {Math.round(col.val * 10) / 10}g
              </span>
              <span className="text-[10px] uppercase">{col.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="mb-3 rounded-2xl bg-surface-sub/60 border border-border shrink-0">
        <button
          type="button"
          onClick={onToggleMicros}
          aria-expanded={showMicros}
          className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-medium text-muted-foreground hover:text-foreground"
        >
          <span>Estimated Micronutrients &amp; Extended (18)</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-200 ${showMicros ? 'rotate-180 text-foreground' : ''}`}
            aria-hidden="true"
          />
        </button>
        <div className="accordion-grid" data-open={showMicros ? 'true' : 'false'} aria-hidden={!showMicros}>
          <div className="accordion-inner">
            <div
              data-testid="hitl-micronutrients-grid"
              className="px-3 pb-2.5 pt-1.5 border-t border-border/60 grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1.5 text-[11px] tabular-nums"
            >
              {ALL_STAGE3_MICROS.map((meta) => (
                <div key={meta.key} className="flex items-center justify-between gap-1">
                  <span className="text-muted-foreground truncate">{meta.name}</span>
                  <span className="font-semibold text-foreground shrink-0">
                    {Math.round((totalMicros[meta.key] ?? 0) * 10) / 10}{meta.unit}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {syncAuthLocked && (
        <div className="mb-2 shrink-0">
          <SyncUnlockCard compact onUnlocked={onClearRefineError} />
        </div>
      )}

      {refineError && !syncAuthLocked && (
        <div className="mb-2 p-2.5 rounded-xl bg-surface-sub border border-border text-[var(--neutral-over)] text-xs flex items-start gap-2 shrink-0">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="flex-1 space-y-0.5">
            <p>{refineError}</p>
            <p className="text-[11px] text-muted-foreground">
              Edit ingredient weights directly below or retry with a shorter instruction.
            </p>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto overscroll-contain space-y-2.5 pr-0.5">
        {items.map((item) => (
          <HitlIngredientRow
            key={item.id}
            item={item}
            draftRevision={draftRevision}
            onChangeGrams={onChangeGrams}
            onDeleteItem={onDeleteItem}
            onOpenVerifySwap={onOpenSwapModal}
          />
        ))}
        <button
          type="button"
          onClick={onAddMissingIngredient}
          className="tactile-press w-full py-2.5 px-3 rounded-xl border border-dashed border-border hover:border-[var(--macro-calories)]/60 bg-surface-sub/40 hover:bg-surface-sub text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center justify-center gap-2"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Add Missing Ingredient</span>
        </button>
      </div>

      <div className="pt-3 mt-2 border-t border-border space-y-2.5 shrink-0">
        <form onSubmit={onSubmitRefine} className="flex items-center gap-1.5">
          <input
            type="text"
            value={refineInstruction}
            onChange={(e) => onRefineInstructionChange(e.target.value)}
            placeholder="E.g., remove the cheese, make the chicken 200g..."
            disabled={isRefining}
            className="flex-1 px-3 py-2 text-base sm:text-xs rounded-xl bg-surface-sub border border-border focus:ring-2 focus:ring-ring text-foreground placeholder:text-muted-foreground/60"
          />
          <button
            type="submit"
            disabled={isRefining || !refineInstruction.trim()}
            className="tactile-press px-3.5 py-2 rounded-full bg-card border border-border text-foreground hover:bg-surface-sub font-semibold text-xs disabled:opacity-50 flex items-center gap-1 shrink-0 shadow-xs"
          >
            {isRefining ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="w-3.5 h-3.5 text-[var(--macro-calories)]" aria-hidden="true" />
            )}
            <span>Refine</span>
          </button>
        </form>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <button
            type="button"
            onClick={onSaveAsRecipe}
            disabled={isSubmittingLog || items.length === 0}
            className="tactile-press py-2.5 px-4 rounded-full bg-surface-sub border border-border text-foreground hover:bg-card font-semibold text-xs disabled:opacity-50 flex items-center justify-center gap-1.5 shrink-0"
          >
            <ChefHat className="w-3.5 h-3.5 text-[var(--macro-calories)]" aria-hidden="true" />
            <span>Save as Recipe</span>
          </button>

          <button
            type="button"
            onClick={onConfirmAndLog}
            disabled={isSubmittingLog || items.length === 0}
            className="tactile-press flex-1 py-3 px-4 rounded-full bg-foreground text-background font-semibold text-xs hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2 shadow-xs"
          >
            {isSubmittingLog ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Logging meal entries...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Confirm &amp; Log</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
