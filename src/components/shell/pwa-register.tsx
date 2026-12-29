'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Download, RefreshCw, Share, X } from 'lucide-react';
import { db } from '@/lib/db/opencalory-db';
import { exportBackupJson } from '@/lib/db/backup';
import {
  getCatalogSyncState,
  subscribeCatalogSync,
  type CatalogSyncState,
} from '@/lib/foods/client-catalog';
import { unregisterAndPurgeServiceWorker } from '@/lib/pwa/sw-recovery';
import {
  handleSwBroadcastStatus,
  initInstallPromptListener,
  requestPersistentStorage,
  warmOfflineCacheFromClient,
  type SwOfflineStatus,
} from '@/lib/pwa/offline-readiness';

const IOS_NUDGE_DISMISSED_KEY = 'opencalory_ios_a2hs_dismissed_v1';
const CHUNK_RECOVERY_KEY = 'opencalory_chunk_recovery_ts';
const CHUNK_RECOVERY_COOLDOWN_MS = 15_000;

const iosNudgeListeners = new Set<() => void>();
let iosNudgeDismissedInMemory = false;

function notifyIosNudgeListeners(): void {
  for (const listener of iosNudgeListeners) listener();
}

function isIosSafariTab(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIosDevice =
    /iphone|ipad|ipod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIosDevice) return false;

  const isSafari = /safari/i.test(ua) && !/crios|fxios|edgios|opios|duckduckgo/i.test(ua);
  if (!isSafari) return false;

  const navStandalone = Boolean(
    (navigator as Navigator & { standalone?: boolean }).standalone
  );
  const mediaStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;

  return !navStandalone && !mediaStandalone;
}

function subscribeOnlineStatus(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('online', onStoreChange);
  window.addEventListener('offline', onStoreChange);
  return () => {
    window.removeEventListener('online', onStoreChange);
    window.removeEventListener('offline', onStoreChange);
  };
}

function getOfflineSnapshot(): boolean {
  return typeof navigator !== 'undefined' && !navigator.onLine;
}

function subscribeIosNudge(onStoreChange: () => void): () => void {
  iosNudgeListeners.add(onStoreChange);
  if (typeof window === 'undefined') {
    return () => {
      iosNudgeListeners.delete(onStoreChange);
    };
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === IOS_NUDGE_DISMISSED_KEY) {
      onStoreChange();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    iosNudgeListeners.delete(onStoreChange);
    window.removeEventListener('storage', onStorage);
  };
}

function getIosNudgeSnapshot(): boolean {
  if (typeof window === 'undefined' || iosNudgeDismissedInMemory) return false;
  try {
    if (window.localStorage.getItem(IOS_NUDGE_DISMISSED_KEY) === '1') {
      return false;
    }
  } catch {
    // Ignore private browsing storage errors
  }
  return isIosSafariTab();
}

function isChunkLoadFailure(err: unknown): boolean {
  const msg =
    typeof err === 'string'
      ? err
      : err && typeof err === 'object' && 'message' in err
        ? String((err as { message?: unknown }).message ?? '')
        : '';
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name ?? '')
      : '';
  return (
    name === 'ChunkLoadError' ||
    /ChunkLoadError|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module/i.test(
      msg
    )
  );
}

function trySafeChunkRecovery(): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const last = Number(window.sessionStorage?.getItem(CHUNK_RECOVERY_KEY) ?? '0');
    if (Number.isFinite(last) && now - last < CHUNK_RECOVERY_COOLDOWN_MS) {
      return;
    }
    window.sessionStorage?.setItem(CHUNK_RECOVERY_KEY, String(now));
    window.location.reload();
  } catch {
    // Ignore reload/storage errors
  }
}

export function PwaRegister() {
  const isOffline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOfflineSnapshot,
    () => false
  );
  const showIosNudge = useSyncExternalStore(
    subscribeIosNudge,
    getIosNudgeSnapshot,
    () => false
  );
  const [iosHasExistingLocalData, setIosHasExistingLocalData] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [catalogState, setCatalogState] = useState<CatalogSyncState>(() => getCatalogSyncState());
  const reloadOnControllerRef = useRef(false);

  useEffect(() => {
    return subscribeCatalogSync(setCatalogState);
  }, []);

  useEffect(() => {
    if (!showIosNudge) return;
    let active = true;
    void Promise.all([
      db.foodLogs.count(),
      db.weightLogs.count(),
      db.userGoals.count(),
    ])
      .then(([logs, weights, goals]) => {
        if (active) setIosHasExistingLocalData(logs + weights + goals > 0);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [showIosNudge]);

  const handleIosBackupExport = async () => {
    try {
      const json = await exportBackupJson();
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `opencalory-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore export failures
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Emergency SW kill-switch via ?reset-sw=1
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('reset-sw') === '1') {
        url.searchParams.delete('reset-sw');
        void unregisterAndPurgeServiceWorker().finally(() => {
          window.location.replace(url.toString());
        });
        return;
      }
    } catch {
      // ignore URL parsing errors
    }

    const cleanupInstallPrompt = initInstallPromptListener();

    // Protect IndexedDB + OPFS + Cache Storage from browser eviction
    void requestPersistentStorage();

    // Auto-recover cleanly if a lazy chunk fails during an offline/deploy transition
    const onWindowError = (event: ErrorEvent) => {
      if (isChunkLoadFailure(event.error ?? event.message)) {
        trySafeChunkRecovery();
      }
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isChunkLoadFailure(event.reason)) {
        trySafeChunkRecovery();
      }
    };
    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);

    if (!navigator.serviceWorker) {
      return () => {
        cleanupInstallPrompt();
        window.removeEventListener('error', onWindowError);
        window.removeEventListener('unhandledrejection', onUnhandledRejection);
      };
    }

    let cancelled = false;
    let registrationRef: ServiceWorkerRegistration | null = null;

    const triggerWarm = () => {
      if (cancelled) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      void warmOfflineCacheFromClient(false);
    };

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; status?: SwOfflineStatus } | null;
      if (data?.type === 'OFFLINE_CACHE_STATUS' && data.status) {
        handleSwBroadcastStatus(data.status);
      }
    };

    const onControllerChange = () => {
      if (reloadOnControllerRef.current) {
        reloadOnControllerRef.current = false;
        window.location.reload();
        return;
      }
      triggerWarm();
    };

    const onOnline = () => {
      void registrationRef?.update?.().catch(() => undefined);
      triggerWarm();
    };

    navigator.serviceWorker.addEventListener?.('message', onSwMessage);
    navigator.serviceWorker.addEventListener?.('controllerchange', onControllerChange);
    window.addEventListener('online', onOnline);

    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((reg) => {
        if (cancelled) return;
        registrationRef = reg;
        if (reg.waiting && navigator.serviceWorker.controller) {
          setWaitingWorker(reg.waiting);
        }
        reg.addEventListener?.('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (
              installing.state === 'installed' &&
              navigator.serviceWorker.controller &&
              !cancelled
            ) {
              setWaitingWorker(reg.waiting ?? installing);
            }
          });
        });
        void reg?.update?.().catch(() => undefined);
        triggerWarm();
      })
      .catch((err) => {
        // Non-fatal, e.g. private browsing or unsupported environment
        console.debug('Service Worker registration skipped/failed:', err);
      });

    return () => {
      cancelled = true;
      cleanupInstallPrompt();
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
      window.removeEventListener('online', onOnline);
      navigator.serviceWorker?.removeEventListener?.('message', onSwMessage);
      navigator.serviceWorker?.removeEventListener?.('controllerchange', onControllerChange);
    };
  }, []);

  const dismissIosNudge = () => {
    try {
      window.localStorage.setItem(IOS_NUDGE_DISMISSED_KEY, '1');
    } catch {
      iosNudgeDismissedInMemory = true;
    }
    notifyIosNudgeListeners();
  };

  const applyPendingSwUpdate = () => {
    if (!waitingWorker) return;
    reloadOnControllerRef.current = true;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    setWaitingWorker(null);
  };

  if (!isOffline && !showIosNudge && !waitingWorker) {
    return null;
  }

  const offlineCatalogSummary =
    catalogState.status === 'ready'
      ? `${typeof catalogState.foodCount === 'number' && catalogState.foodCount > 0 ? catalogState.foodCount.toLocaleString() : '130k'} offline catalog active`
      : 'Local storage & 2,500 staples active';

  return (
    <div className="side-rail-overlay side-rail-toast-region fixed top-[calc(env(safe-area-inset-top,0px)+0.5rem)] lg:top-16 inset-x-0 lg:left-[232px] z-50 flex flex-col items-center gap-2 px-4 pointer-events-none">
      {waitingWorker && (
        <aside
          role="status"
          aria-live="polite"
          data-testid="sw-update-toast"
          className="surface-floating-bar pointer-events-auto px-3.5 py-2 rounded-xl border border-border text-xs text-foreground flex items-center gap-3 shadow-sm"
        >
          <span>New version of openCalory is ready.</span>
          <button
            type="button"
            onClick={applyPendingSwUpdate}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-foreground text-background font-semibold text-[11px]"
          >
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            <span>Reload</span>
          </button>
          <button
            type="button"
            onClick={() => setWaitingWorker(null)}
            aria-label="Dismiss update notification"
            className="p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </aside>
      )}

      {isOffline && (
        <aside
          role="status"
          aria-live="polite"
          data-testid="offline-status-pill"
          className="px-3 py-1.5 rounded-lg surface-floating-bar text-foreground text-xs font-medium border border-border flex items-center gap-2 select-none whitespace-nowrap"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--macro-fat)] animate-pulse" aria-hidden="true" />
          <span>Offline Mode — {offlineCatalogSummary}</span>
        </aside>
      )}

      {showIosNudge && (
        <aside
          role="note"
          aria-label="Install openCalory for 7-day storage protection"
          data-testid="ios-a2hs-nudge"
          className="surface-floating-bar pointer-events-auto w-full max-w-md rounded-xl border border-border px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-foreground"
        >
          <span className="w-7 h-7 rounded-lg bg-surface-sub border border-border flex items-center justify-center text-[var(--macro-calories)] shrink-0">
            <Share className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
          <div className="flex-1 space-y-1.5">
            <p className="leading-snug text-muted-foreground">
              <span className="font-semibold text-foreground">Add to Home Screen</span>{' '}
              for Safari 7-day offline storage protection.
              {iosHasExistingLocalData && (
                <>
                  {' '}
                  <span className="text-[var(--neutral-over)] font-medium">
                    iOS Home Screen apps use a separate storage sandbox — export a backup first so you can import your existing logs after installing.
                  </span>
                </>
              )}
            </p>
            {iosHasExistingLocalData && (
              <button
                type="button"
                onClick={() => void handleIosBackupExport()}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-surface-sub border border-border text-[11px] font-semibold text-foreground"
              >
                <Download className="w-3 h-3" aria-hidden="true" />
                <span>Export Backup Before Installing</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={dismissIosNudge}
            aria-label="Dismiss Add to Home Screen notice"
            className="touch-target p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-surface-sub shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </aside>
      )}
    </div>
  );
}
