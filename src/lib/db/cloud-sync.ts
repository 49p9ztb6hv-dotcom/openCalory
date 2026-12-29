import Dexie, {
  type DBCore, type DBCoreMutateRequest, type DBCoreMutateResponse,
  type DBCoreTable, type Middleware,
} from 'dexie';
import type { OpenCaloryDB } from './opencalory-db';
import type {
  CustomRecipe, FoodItem, FoodLogEntry, PinnedFood,
  SyncTombstone, TrainingDaySummary, UserGoals, WeightLogEntry,
} from '@/types/nutrition';
import type { CentralTableCounts, CentralTableName, ServerDbMode } from './server-db';
import { useLoggerStore } from '@/stores/logger-store';
import { isLocalOnlyMode } from '@/lib/config/local-only';

export class SyncAuthError extends Error {
  constructor(message = 'Sync authentication required') {
    super(message);
    this.name = 'SyncAuthError';
  }
}

const SYNC_TABLES = new Set<CentralTableName>(['foodLogs', 'foodsCache', 'customRecipes', 'userGoals', 'weightLogs', 'pinnedFoods']);
const ALL_DEXIE_TABLES = ['foodLogs', 'foodsCache', 'customRecipes', 'userGoals', 'weightLogs', 'pinnedFoods', 'tombstones'] as const;
const MIGRATED_KEY = 'opencalory_central_migrated_v1';
const DIRTY_SYNC_KEY = 'opencalory_dirty_sync';
const LAST_SYNCED_AT_KEY = 'opencalory_last_synced_at';
export const PENDING_REPLACE_SYNC_KEY = 'opencalory_pending_replace_sync';
const DEFAULT_CHUNK_MAX_BYTES = 1_200_000;
const DEFAULT_CHUNK_MAX_ROWS = 400;
const SYNC_CLOCK_SKEW_BUFFER_MS = 5_000;
const SYNC_BROADCAST_CHANNEL = 'opencalory_sync_events';

export interface SyncBroadcastEvent {
  type: 'sync_complete' | 'wipe_all' | 'local_only_changed';
  timestamp: number;
}

let sharedBroadcastChannel: BroadcastChannel | null = null;

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!sharedBroadcastChannel) {
    try {
      sharedBroadcastChannel = new BroadcastChannel(SYNC_BROADCAST_CHANNEL);
    } catch {
      return null;
    }
  }
  return sharedBroadcastChannel;
}

export function broadcastSyncEvent(event: SyncBroadcastEvent): void {
  try {
    getBroadcastChannel()?.postMessage(event);
  } catch {
    // ignore broadcast failures
  }
}

export function subscribeSyncEvents(
  listener: (event: SyncBroadcastEvent) => void
): () => void {
  const ch = getBroadcastChannel();
  if (!ch) return () => {};
  const handler = (ev: MessageEvent) => {
    const data = ev.data as Partial<SyncBroadcastEvent> | null;
    if (
      data &&
      (data.type === 'sync_complete' ||
        data.type === 'wipe_all' ||
        data.type === 'local_only_changed') &&
      typeof data.timestamp === 'number'
    ) {
      listener(data as SyncBroadcastEvent);
    }
  };
  ch.addEventListener('message', handler);
  return () => ch.removeEventListener('message', handler);
}

function measureUtf8Bytes(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length * 2;
}

export function partitionTablesIntoChunks(
  tables: Record<string, unknown[]>,
  maxBytes = DEFAULT_CHUNK_MAX_BYTES,
  maxRows = DEFAULT_CHUNK_MAX_ROWS
): Array<Record<string, unknown[]>> {
  const chunks: Array<Record<string, unknown[]>> = [];
  let current: Record<string, unknown[]> = {};
  let currentRows = 0;
  let currentBytes = 2; // '{}'

  const flush = () => {
    if (currentRows > 0) {
      chunks.push(current);
      current = {};
      currentRows = 0;
      currentBytes = 2;
    }
  };

  for (const [tableName, rows] of Object.entries(tables)) {
    if (!Array.isArray(rows) || rows.length === 0) continue;
    for (const row of rows) {
      const rowBytes = measureUtf8Bytes(JSON.stringify(row)) + 2;
      const keyOverhead = current[tableName] ? 0 : measureUtf8Bytes(tableName) + 6;
      if (
        currentRows > 0 &&
        (currentRows >= maxRows || currentBytes + keyOverhead + rowBytes > maxBytes)
      ) {
        flush();
      }
      if (!current[tableName]) {
        current[tableName] = [];
        currentBytes += measureUtf8Bytes(tableName) + 6;
      }
      current[tableName].push(row);
      currentRows += 1;
      currentBytes += rowBytes;
    }
  }
  flush();
  return chunks.length > 0 ? chunks : [{}];
}

function getRowTimestamp(row: unknown): number {
  if (!row || typeof row !== 'object') return 0;
  const r = row as { updatedAt?: number; createdAt?: number; pinnedAt?: number };
  return Math.max(r.updatedAt ?? 0, r.createdAt ?? 0, r.pinnedAt ?? 0);
}

async function withCrossTabSyncLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          locks?: {
            request: <R>(name: string, callback: () => Promise<R>) => Promise<R>;
          };
        }).locks
      : undefined;
  if (locks && typeof locks.request === 'function') {
    return locks.request('opencalory_sync_lock', fn);
  }
  return fn();
}

let forceEnableInTests = false;
let isHydratingFromServer = false;
let tombstoneQueue: Promise<void> = Promise.resolve();
let mutationQueue: Promise<void> = Promise.resolve();
let inFlightSync: Promise<CentralSyncResult> | null = null;

export interface CentralSyncResult {
  ok: boolean; configured: boolean; mode: ServerDbMode; label: string;
  counts: CentralTableCounts; syncedAt: number;
}
interface SyncApiResponse {
  ok: boolean; configured?: boolean; mode?: ServerDbMode; label?: string;
  tables?: Partial<{
    foodLogs: FoodLogEntry[]; foodsCache: FoodItem[]; customRecipes: CustomRecipe[];
    userGoals: UserGoals[]; weightLogs: WeightLogEntry[]; pinnedFoods: PinnedFood[];
    tombstones: SyncTombstone[]; trainingDays: TrainingDaySummary[];
  }>;
  counts?: CentralTableCounts; error?: string; serverTime?: number; incremental?: boolean; committed?: boolean;
}

const lsGet = (k: string): string | null => { try { return typeof window !== 'undefined' ? window.localStorage?.getItem(k) ?? null : null; } catch { return null; } };
const lsSet = (k: string, v: string) => { try { if (typeof window !== 'undefined') window.localStorage?.setItem(k, v); } catch { /* ignore */ } };
const lsDel = (k: string) => { try { if (typeof window !== 'undefined') window.localStorage?.removeItem(k); } catch { /* ignore */ } };

function enqueueTombstoneWork(work: () => Promise<void>): Promise<void> {
  const run = async () => { try { await Dexie.ignoreTransaction(work); } catch { /* ignore teardown */ } };
  tombstoneQueue = tombstoneQueue.then(run, run);
  return tombstoneQueue;
}

export const setCloudSyncEnabledForTests = (enabled: boolean) => { forceEnableInTests = enabled; };
export const isCloudSyncEnabled = (): boolean =>
  !isLocalOnlyMode() && (forceEnableInTests || (typeof window !== 'undefined' && process.env.NODE_ENV !== 'test'));
export const isHydratingCentralDb = (): boolean => isHydratingFromServer;

export async function runWithoutCloudSync<T>(fn: () => Promise<T>): Promise<T> {
  const prev = isHydratingFromServer;
  isHydratingFromServer = true;
  try {
    return await fn();
  } finally {
    isHydratingFromServer = prev;
  }
}

export function pushMutationToCentralDb(payload: {
  table: CentralTableName; op: 'put' | 'delete' | 'clear';
  values?: unknown[]; keys?: string[]; deletedAt?: number;
}): Promise<void> {
  const run = async () => {
    if (isLocalOnlyMode()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      lsSet(DIRTY_SYNC_KEY, '1');
      return;
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 10_000) : null;
    try {
      const res = await fetch('/api/db/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mutate', ...payload }),
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (res.status === 401) { lsSet(DIRTY_SYNC_KEY, '1'); useLoggerStore.getState().setSyncAuthLocked(true); return; }
      if (res.status === 403) { return; }
      if (!res.ok) { lsSet(DIRTY_SYNC_KEY, '1'); return; }
      if (useLoggerStore.getState().syncAuthLocked) useLoggerStore.getState().setSyncAuthLocked(false);
    } catch { lsSet(DIRTY_SYNC_KEY, '1'); }
    finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
    }
  };
  mutationQueue = mutationQueue.then(run, run);
  return mutationQueue;
}

export async function flushPendingMutationsForTests(): Promise<void> {
  await tombstoneQueue; await mutationQueue; await tombstoneQueue; await mutationQueue;
}

export function createCentralSyncMiddleware(getDb: () => OpenCaloryDB): Middleware<DBCore> {
  return {
    stack: 'dbcore',
    name: 'CentralSyncMiddleware',
    create(downlevelCore: DBCore): Partial<DBCore> {
      return {
        table(tableName: string): DBCoreTable {
          const downlevelTable = downlevelCore.table(tableName);
          if (!SYNC_TABLES.has(tableName as CentralTableName)) return downlevelTable;
          const typedTable = tableName as CentralTableName;

          return {
            ...downlevelTable,
            async mutate(req: DBCoreMutateRequest): Promise<DBCoreMutateResponse> {
              const res = await downlevelTable.mutate(req);
              if (!isCloudSyncEnabled() || isHydratingFromServer) return res;

              if (req.type === 'add' || req.type === 'put') {
                const values = Array.isArray(req.values) ? req.values.filter((_, idx) => !res.failures?.[idx]) : [];
                if (values.length > 0 && Array.isArray(req.values)) {
                  const tombIds: string[] = [];
                  for (let idx = 0; idx < req.values.length; idx++) {
                    if (res.failures?.[idx]) continue;
                    const rawVal = req.values[idx] as { id?: unknown } | undefined;
                    const recordId =
                      rawVal && typeof rawVal.id === 'string' && rawVal.id.length > 0
                        ? rawVal.id
                        : res.results?.[idx] !== undefined ? String(res.results[idx]) : null;
                    if (recordId) tombIds.push(`${typedTable}:${recordId}`);
                  }
                  if (tombIds.length > 0) void enqueueTombstoneWork(async () => { await getDb().tombstones.bulkDelete(tombIds); });
                  void pushMutationToCentralDb({ table: typedTable, op: 'put', values });
                } else if (req.type === 'put' && req.updates?.keys?.length) {
                  const updateKeys = [...req.updates.keys];
                  void enqueueTombstoneWork(async () => { await getDb().tombstones.bulkDelete(updateKeys.map((k) => `${typedTable}:${String(k)}`)); });
                  void Promise.resolve().then(async () => {
                    try {
                      const rows = (await Dexie.ignoreTransaction(() => getDb().table(typedTable).bulkGet(updateKeys))).filter(Boolean);
                      if (rows.length > 0) await pushMutationToCentralDb({ table: typedTable, op: 'put', values: rows });
                    } catch { lsSet(DIRTY_SYNC_KEY, '1'); }
                  });
                }
              } else if (req.type === 'delete') {
                const keys = (req.keys ?? []).filter((_, idx) => !res.failures?.[idx]).map(String).filter(Boolean);
                if (keys.length > 0) {
                  const deletedAt = Date.now();
                  void enqueueTombstoneWork(async () => {
                    await getDb().tombstones.bulkPut(keys.map((recordId) => ({ id: `${typedTable}:${recordId}`, tableName: typedTable, recordId, deletedAt })));
                  });
                  void pushMutationToCentralDb({ table: typedTable, op: 'delete', keys, deletedAt });
                }
              } else if (req.type === 'deleteRange') {
                void enqueueTombstoneWork(async () => {
                  await getDb().tombstones.where('tableName').equals(typedTable).delete();
                });
                void pushMutationToCentralDb({ table: typedTable, op: 'clear' });
              }
              return res;
            },
          };
        },
      };
    },
  };
}

async function runSyncWithCentralDb(dbInstance: OpenCaloryDB, options?: { forcePushMode?: 'merge' | 'replace' }): Promise<CentralSyncResult> {
  if (options?.forcePushMode === 'replace') lsSet(PENDING_REPLACE_SYNC_KEY, '1');
  await tombstoneQueue;
  await mutationQueue;

  const hasPendingReplace = lsGet(PENDING_REPLACE_SYNC_KEY) === '1';
  const effectivePushMode: 'merge' | 'replace' = options?.forcePushMode === 'replace' || hasPendingReplace ? 'replace' : 'merge';
  const needsPush = Boolean(options?.forcePushMode) || hasPendingReplace || lsGet(MIGRATED_KEY) !== '1' || lsGet(DIRTY_SYNC_KEY) === '1';

  let data: SyncApiResponse;
  if (needsPush) {
    const entries = await Promise.all(ALL_DEXIE_TABLES.map((t) => dbInstance[t].toArray()));
    const tables: Record<string, unknown[]> = Object.fromEntries(ALL_DEXIE_TABLES.map((t, i) => [t, entries[i] ?? []]));
    const chunks = partitionTablesIntoChunks(tables);

    if (chunks.length === 1) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 15_000) : null;
      let res: Response;
      try {
        res = await fetch('/api/db/sync', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'sync', mode: effectivePushMode, tables }),
          ...(controller ? { signal: controller.signal } : {}),
        });
      } catch (err) {
        lsSet(DIRTY_SYNC_KEY, '1');
        throw err;
      } finally {
        if (timeoutId !== null) clearTimeout(timeoutId);
      }
      if (res.status === 401) { lsSet(DIRTY_SYNC_KEY, '1'); useLoggerStore.getState().setSyncAuthLocked(true); throw new SyncAuthError(); }
      if (res.status === 403) {
        let bodyCode: string | undefined;
        try {
          bodyCode = ((await res.json()) as { code?: string }).code;
        } catch {
          // ignore parse errors
        }
        if (bodyCode === 'SYNC_KEY_REQUIRED') {
          const c = await Promise.all(ALL_DEXIE_TABLES.map((t) => dbInstance[t].count()));
          return {
            ok: true, configured: false, mode: 'vercel-ephemeral', label: 'Local Browser Only (Set SYNC_ACCESS_KEY to enable sync)',
            counts: { foodLogs: c[0] ?? 0, foodsCache: c[1] ?? 0, customRecipes: c[2] ?? 0, userGoals: c[3] ?? 0, weightLogs: c[4] ?? 0, pinnedFoods: c[5] ?? 0, tombstones: c[6] ?? 0 },
            syncedAt: Date.now(),
          };
        }
      }
      if (!res.ok) { lsSet(DIRTY_SYNC_KEY, '1'); throw new Error(`Central DB sync failed (${res.status})`); }
      data = (await res.json()) as SyncApiResponse;
      if (!data.ok) { lsSet(DIRTY_SYNC_KEY, '1'); throw new Error(data.error || 'Central DB sync returned an error'); }
    } else {
      const replaceSessionId =
        effectivePushMode === 'replace' && typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `replace-${Date.now()}`;
      let lastChunkData: SyncApiResponse | null = null;
      for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), 15_000) : null;
        let res: Response;
        try {
          res = await fetch('/api/db/sync', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'sync_chunk',
              mode: effectivePushMode,
              ...(effectivePushMode === 'replace' ? { replaceSessionId } : {}),
              chunkIndex,
              totalChunks: chunks.length,
              tables: chunks[chunkIndex],
            }),
            ...(controller ? { signal: controller.signal } : {}),
          });
        } catch (err) {
          lsSet(DIRTY_SYNC_KEY, '1');
          throw err;
        } finally {
          if (timeoutId !== null) clearTimeout(timeoutId);
        }
        if (res.status === 401) { lsSet(DIRTY_SYNC_KEY, '1'); useLoggerStore.getState().setSyncAuthLocked(true); throw new SyncAuthError(); }
        if (res.status === 403) {
          let bodyCode: string | undefined;
          try {
            bodyCode = ((await res.json()) as { code?: string }).code;
          } catch {
            // ignore parse errors
          }
          if (bodyCode === 'SYNC_KEY_REQUIRED') {
            const c = await Promise.all(ALL_DEXIE_TABLES.map((t) => dbInstance[t].count()));
            return {
              ok: true, configured: false, mode: 'vercel-ephemeral', label: 'Local Browser Only (Set SYNC_ACCESS_KEY to enable sync)',
              counts: { foodLogs: c[0] ?? 0, foodsCache: c[1] ?? 0, customRecipes: c[2] ?? 0, userGoals: c[3] ?? 0, weightLogs: c[4] ?? 0, pinnedFoods: c[5] ?? 0, tombstones: c[6] ?? 0 },
              syncedAt: Date.now(),
            };
          }
        }
        if (!res.ok) { lsSet(DIRTY_SYNC_KEY, '1'); throw new Error(`Central DB sync chunk failed (${res.status})`); }
        const chunkJson = (await res.json()) as SyncApiResponse;
        if (!chunkJson.ok) { lsSet(DIRTY_SYNC_KEY, '1'); throw new Error(chunkJson.error || 'Central DB sync chunk returned an error'); }
        lastChunkData = chunkJson;
      }
      data = lastChunkData ?? { ok: false, error: 'Empty chunk response' };
    }

    if (data.configured) {
      lsSet(MIGRATED_KEY, '1');
      lsDel(DIRTY_SYNC_KEY);
      if (effectivePushMode === 'replace') lsDel(PENDING_REPLACE_SYNC_KEY);
    }
  } else {
    const rawLastSynced = lsGet(LAST_SYNCED_AT_KEY);
    const parsedLastSynced = rawLastSynced ? Number(rawLastSynced) : NaN;
    const sinceParam =
      Number.isFinite(parsedLastSynced) && parsedLastSynced > SYNC_CLOCK_SKEW_BUFFER_MS
        ? `?since=${Math.floor(parsedLastSynced - SYNC_CLOCK_SKEW_BUFFER_MS)}`
        : '';
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 15_000) : null;
    let res: Response;
    try {
      res = await fetch(`/api/db/sync${sinceParam}`, {
        method: 'GET',
        headers: { 'Cache-Control': 'no-cache' },
        ...(controller ? { signal: controller.signal } : {}),
      });
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
    }
    if (res.status === 401) { useLoggerStore.getState().setSyncAuthLocked(true); throw new SyncAuthError(); }
    if (res.status === 403) {
      let bodyCode: string | undefined;
      try {
        bodyCode = ((await res.json()) as { code?: string }).code;
      } catch {
        // ignore parse errors
      }
      if (bodyCode === 'SYNC_KEY_REQUIRED') {
        const c = await Promise.all(ALL_DEXIE_TABLES.map((t) => dbInstance[t].count()));
        return {
          ok: true, configured: false, mode: 'vercel-ephemeral', label: 'Local Browser Only (Set SYNC_ACCESS_KEY to enable sync)',
          counts: { foodLogs: c[0] ?? 0, foodsCache: c[1] ?? 0, customRecipes: c[2] ?? 0, userGoals: c[3] ?? 0, weightLogs: c[4] ?? 0, pinnedFoods: c[5] ?? 0, tombstones: c[6] ?? 0 },
          syncedAt: Date.now(),
        };
      }
    }
    if (!res.ok) throw new Error(`Central DB fetch failed (${res.status})`);
    data = (await res.json()) as SyncApiResponse;
    if (!data.ok) throw new Error(data.error || 'Central DB fetch returned an error');
  }

  if (useLoggerStore.getState().syncAuthLocked) useLoggerStore.getState().setSyncAuthLocked(false);

  if (!data.configured) {
    lsSet(DIRTY_SYNC_KEY, '1');
    const c = await Promise.all(ALL_DEXIE_TABLES.map((t) => dbInstance[t].count()));
    return {
      ok: true, configured: false, mode: data.mode ?? 'vercel-ephemeral', label: data.label ?? 'Ephemeral (/tmp)',
      counts: { foodLogs: c[0] ?? 0, foodsCache: c[1] ?? 0, customRecipes: c[2] ?? 0, userGoals: c[3] ?? 0, weightLogs: c[4] ?? 0, pinnedFoods: c[5] ?? 0, tombstones: c[6] ?? 0 },
      syncedAt: Date.now(),
    };
  }

  const incoming = data.tables ?? {};
  const hasTrainingDays = Array.isArray(incoming.trainingDays);
  const dexieTables = hasTrainingDays
    ? [...ALL_DEXIE_TABLES.map((t) => dbInstance[t]), dbInstance.trainingDays]
    : ALL_DEXIE_TABLES.map((t) => dbInstance[t]);
  isHydratingFromServer = true;
  try {
    await dbInstance.transaction('rw', dexieTables, async () => {
      if (needsPush && effectivePushMode === 'replace') {
        await Promise.all(dexieTables.map((t) => t.clear()));
        for (const t of ALL_DEXIE_TABLES) {
          const rows = incoming[t];
          if (rows && rows.length > 0) await (dbInstance[t] as unknown as { bulkPut(r: unknown[]): Promise<unknown> }).bulkPut(rows);
        }
        if (hasTrainingDays && incoming.trainingDays!.length > 0) {
          await dbInstance.trainingDays.bulkPut(incoming.trainingDays!);
        }
        return;
      }

      // Non-destructive LWW merge on pull/merge so concurrent local edits are never wiped
      const incomingTombstones = incoming.tombstones ?? [];
      if (incomingTombstones.length > 0) {
        await dbInstance.tombstones.bulkPut(incomingTombstones);
        const tombByTable = new Map<CentralTableName, SyncTombstone[]>();
        for (const tomb of incomingTombstones) {
          const list = tombByTable.get(tomb.tableName) ?? [];
          list.push(tomb);
          tombByTable.set(tomb.tableName, list);
        }
        for (const [tableName, tombs] of tombByTable.entries()) {
          const table = dbInstance[tableName] as unknown as {
            bulkGet(keys: string[]): Promise<unknown[]>;
            bulkDelete(keys: string[]): Promise<void>;
          };
          const localRows = await table.bulkGet(tombs.map((tb) => tb.recordId));
          const toDelete: string[] = [];
          for (let i = 0; i < tombs.length; i++) {
            const local = localRows[i];
            const tomb = tombs[i];
            if (local && tomb && getRowTimestamp(local) < tomb.deletedAt) {
              toDelete.push(tomb.recordId);
            }
          }
          if (toDelete.length > 0) {
            await table.bulkDelete(toDelete);
          }
        }
      }

      const dataTableNames = ['foodLogs', 'foodsCache', 'customRecipes', 'userGoals', 'weightLogs', 'pinnedFoods'] as const;
      for (const t of dataTableNames) {
        const rows = incoming[t];
        if (!rows || rows.length === 0) continue;
        const table = dbInstance[t] as unknown as {
          bulkGet(keys: string[]): Promise<unknown[]>;
          bulkPut(r: unknown[]): Promise<unknown>;
        };
        const ids = rows.map((r) => (r as { id: string }).id);
        const existingLocal = await table.bulkGet(ids);
        const toPut: unknown[] = [];
        for (let i = 0; i < rows.length; i++) {
          const inc = rows[i];
          const loc = existingLocal[i];
          if (!loc) {
            toPut.push(inc);
            continue;
          }
          const incTs = getRowTimestamp(inc);
          const locTs = getRowTimestamp(loc);
          if (t === 'userGoals' && incTs === 0 && locTs > 0) {
            continue;
          }
          if (incTs >= locTs) {
            toPut.push(inc);
          }
        }
        if (toPut.length > 0) {
          await table.bulkPut(toPut);
        }
      }

      if (hasTrainingDays && incoming.trainingDays!.length > 0) {
        const existingDays = await dbInstance.trainingDays.bulkGet(
          incoming.trainingDays!.map((d) => d.id)
        );
        const toPutDays: TrainingDaySummary[] = [];
        for (let i = 0; i < incoming.trainingDays!.length; i++) {
          const inc = incoming.trainingDays![i];
          const loc = existingDays[i];
          if (inc && (!loc || inc.updatedAt >= loc.updatedAt)) {
            toPutDays.push(inc);
          }
        }
        if (toPutDays.length > 0) {
          await dbInstance.trainingDays.bulkPut(toPutDays);
        }
      }
    });
  } finally {
    isHydratingFromServer = false;
  }

  const syncedAt = typeof data.serverTime === 'number' && Number.isFinite(data.serverTime) ? data.serverTime : Date.now();
  lsSet(LAST_SYNCED_AT_KEY, String(syncedAt));
  broadcastSyncEvent({ type: 'sync_complete', timestamp: syncedAt });

  return {
    ok: true, configured: Boolean(data.configured), mode: data.mode ?? 'local-sqlite', label: data.label ?? 'Central Database',
    counts: data.counts ?? {
      foodLogs: incoming.foodLogs?.length ?? 0, foodsCache: incoming.foodsCache?.length ?? 0,
      customRecipes: incoming.customRecipes?.length ?? 0, userGoals: incoming.userGoals?.length ?? 0,
      weightLogs: incoming.weightLogs?.length ?? 0, pinnedFoods: incoming.pinnedFoods?.length ?? 0,
      tombstones: incoming.tombstones?.length ?? 0,
    },
    syncedAt,
  };
}

export async function syncWithCentralDb(dbInstance: OpenCaloryDB, options?: { forcePushMode?: 'merge' | 'replace' }): Promise<CentralSyncResult> {
  if (options?.forcePushMode === 'replace') lsSet(PENDING_REPLACE_SYNC_KEY, '1');
  if (inFlightSync && !options?.forcePushMode) return inFlightSync;
  if (inFlightSync && options?.forcePushMode) await inFlightSync.catch(() => {});
  const promise = withCrossTabSyncLock(() => runSyncWithCentralDb(dbInstance, options)).finally(() => { if (inFlightSync === promise) inFlightSync = null; });
  inFlightSync = promise;
  return promise;
}
