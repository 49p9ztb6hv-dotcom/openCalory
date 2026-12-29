import { db } from './opencalory-db';
import {
  broadcastSyncEvent,
  isCloudSyncEnabled,
  runWithoutCloudSync,
  syncWithCentralDb,
} from './cloud-sync';
import { useLoggerStore } from '@/stores/logger-store';

export interface WipeAllDataOptions {
  /** Also send a replace wipe to the configured central server DB. */
  includeServer?: boolean;
  /** Keep offline food catalog caches (WASM/OPFS) intact while clearing user data. */
  keepCatalogCache?: boolean;
}

export interface WipeAllDataResult {
  localCleared: boolean;
  serverCleared: boolean;
}

function clearOpenCaloryStorageKeys(storage: Storage | undefined): void {
  if (!storage) return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && (key.startsWith('opencalory_') || key.startsWith('opencalory:'))) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
}

/**
 * Full DSR data erasure / "Lock & Clear Device" wipe:
 * clears all 8 Dexie tables, openCalory localStorage/sessionStorage keys,
 * in-memory Zustand draft state, Cache Storage (optional), revokes sync session cookie,
 * and optionally clears the synced central server database.
 */
export async function wipeAllDeviceData(
  options: WipeAllDataOptions = {}
): Promise<WipeAllDataResult> {
  const { includeServer = false, keepCatalogCache = true } = options;

  const allTables = [
    db.foodLogs,
    db.foodsCache,
    db.customRecipes,
    db.userGoals,
    db.weightLogs,
    db.pinnedFoods,
    db.tombstones,
    db.trainingDays,
  ];

  await runWithoutCloudSync(async () => {
    await db.transaction('rw', allTables, async () => {
      await Promise.all(allTables.map((table) => table.clear()));
    });
  });

  let serverCleared = false;
  if (includeServer && isCloudSyncEnabled()) {
    try {
      await syncWithCentralDb(db, { forcePushMode: 'replace' });
      serverCleared = true;
    } catch {
      serverCleared = false;
    }
  }

  // Revoke server sync session cookie if online
  if (typeof fetch === 'function' && typeof window !== 'undefined') {
    try {
      await fetch('/api/auth/sync-session', {
        method: 'DELETE',
        cache: 'no-store',
      });
    } catch {
      // ignore offline revoke failure
    }
  }

  if (typeof window !== 'undefined') {
    clearOpenCaloryStorageKeys(window.localStorage);
    clearOpenCaloryStorageKeys(window.sessionStorage);
  }

  // Clear Cache Storage app caches (optionally preserving offline WASM catalog)
  if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
    try {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => {
            if (!name.startsWith('opencalory-')) return false;
            if (keepCatalogCache && name.includes('wasm')) return false;
            return true;
          })
          .map((name) => caches.delete(name))
      );
    } catch {
      // ignore Cache Storage errors
    }
  }

  useLoggerStore.setState({
    aiDraft: null,
    editingEntry: null,
    editingWeight: null,
    prefillWeight: null,
    recipeSeedIngredients: null,
    undoToast: null,
    activeSheet: null,
  });

  broadcastSyncEvent({ type: 'wipe_all', timestamp: Date.now() });

  return { localCleared: true, serverCleared };
}
