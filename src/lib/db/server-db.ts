import { createClient, type Client, type InStatement } from '@libsql/client';
import { assertServerOnly } from '@/lib/config/assert-server-only';

assertServerOnly('src/lib/db/server-db.ts');
import {
  CentralTablesSyncSchema, CustomRecipeSchema, FoodItemSchema, FoodLogEntrySchema,
  PinnedFoodSchema, SyncTombstoneSchema, TrainingDaySummarySchema, UserGoalsSchema, WeightLogEntrySchema,
} from './backup';
import type {
  CustomRecipe, FoodItem, FoodLogEntry, PinnedFood,
  SyncTableName, SyncTombstone, TrainingDaySummary, UserGoals, WeightLogEntry,
} from '@/types/nutrition';

export type CentralTableName = SyncTableName;
export type ServerDbMode = 'turso-cloud' | 'local-sqlite' | 'vercel-ephemeral';
export const TOMBSTONE_RETENTION_MS = 90 * 86_400_000;
const SHORTCUT_SYNC_METADATA_KEY = 'shortcut_last_sync_at';

export interface ServerDbStatus { configured: boolean; mode: ServerDbMode; label: string; }
export interface ShortcutSyncStatus { connected: boolean; lastSyncedAt: string | null; }
export interface CentralTablesPayload {
  foodLogs: FoodLogEntry[]; foodsCache: FoodItem[]; customRecipes: CustomRecipe[];
  userGoals: UserGoals[]; weightLogs: WeightLogEntry[]; pinnedFoods: PinnedFood[];
  tombstones: SyncTombstone[];
  trainingDays?: TrainingDaySummary[];
}
export interface CentralTableCounts {
  foodLogs: number; foodsCache: number; customRecipes: number; userGoals: number;
  weightLogs: number; pinnedFoods: number; tombstones?: number; trainingDays?: number;
}
export interface AllCentralTablesResult { tables: CentralTablesPayload; counts: CentralTableCounts; }
export interface TableMutationInput {
  table: CentralTableName; op: 'put' | 'delete' | 'clear';
  values?: unknown[]; keys?: string[]; deletedAt?: number;
}

const SQL_TABLE_MAP: Record<CentralTableName, string> = {
  foodLogs: 'food_logs', foodsCache: 'foods_cache', customRecipes: 'custom_recipes',
  userGoals: 'user_goals', weightLogs: 'weight_logs', pinnedFoods: 'pinned_foods',
};
const DATA_TABLE_NAMES: CentralTableName[] = ['foodLogs', 'foodsCache', 'customRecipes', 'userGoals', 'weightLogs', 'pinnedFoods'];

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS food_logs (id TEXT PRIMARY KEY, date TEXT NOT NULL, meal_slot TEXT NOT NULL, food_id TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_food_logs_date ON food_logs(date);
CREATE TABLE IF NOT EXISTS foods_cache (id TEXT PRIMARY KEY, barcode TEXT, source TEXT NOT NULL, name TEXT NOT NULL, updated_at INTEGER NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_foods_cache_barcode ON foods_cache(barcode);
CREATE TABLE IF NOT EXISTS custom_recipes (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS user_goals (id TEXT PRIMARY KEY, updated_at INTEGER NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS weight_logs (id TEXT PRIMARY KEY, date TEXT NOT NULL, recorded_at TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_weight_logs_date_recorded ON weight_logs(date DESC, recorded_at DESC, created_at DESC);
CREATE TABLE IF NOT EXISTS pinned_foods (id TEXT PRIMARY KEY, kind TEXT NOT NULL, ref_id TEXT NOT NULL, pinned_at INTEGER NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tombstones (id TEXT PRIMARY KEY, table_name TEXT NOT NULL, record_id TEXT NOT NULL, deleted_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_tombstones_table_record ON tombstones(table_name, record_id);
CREATE INDEX IF NOT EXISTS idx_tombstones_deleted_at ON tombstones(deleted_at);
CREATE TABLE IF NOT EXISTS training_days (id TEXT PRIMARY KEY, date TEXT NOT NULL, session_count INTEGER NOT NULL, duration_sec INTEGER NOT NULL, working_sets INTEGER NOT NULL, volume_kg REAL NOT NULL, updated_at INTEGER NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_training_days_date ON training_days(date DESC);
CREATE TABLE IF NOT EXISTS server_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sync_replace_staging (session_id TEXT NOT NULL, table_name TEXT NOT NULL, record_id TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (session_id, table_name, record_id));
CREATE INDEX IF NOT EXISTS idx_sync_replace_staging_created ON sync_replace_staging(created_at);
INSERT OR REPLACE INTO server_metadata (key, value, updated_at) VALUES ('opensuite_weight_source_openlyft', '1', CAST(strftime('%s', 'now') AS INTEGER) * 1000);
`;

const REPLACE_STAGING_TTL_MS = 3_600_000; // 1 hour

let cachedClient: Client | null = null;
let cachedConfigKey: string | null = null;
let schemaReadyPromise: Promise<void> | null = null;

function resolveConnectionConfig(): { url: string; authToken?: string; status: ServerDbStatus } {
  const rawUrl = process.env.TURSO_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim();
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || process.env.DATABASE_AUTH_TOKEN?.trim();
  if (rawUrl) {
    const isLocal = rawUrl.startsWith('file:') || rawUrl === ':memory:';
    return {
      url: rawUrl, authToken: authToken || undefined,
      status: isLocal
        ? { configured: true, mode: 'local-sqlite', label: 'Local SQLite' }
        : { configured: true, mode: 'turso-cloud', label: 'Turso Cloud (libSQL)' },
    };
  }
  if (process.env.NODE_ENV === 'test') {
    return { url: ':memory:', status: { configured: true, mode: 'local-sqlite', label: 'Local SQLite (Test Memory)' } };
  }
  if (process.env.VERCEL === '1') {
    return { url: 'file:/tmp/opencalory.db', status: { configured: false, mode: 'vercel-ephemeral', label: 'Ephemeral (/tmp) — Set TURSO_DATABASE_URL' } };
  }
  return { url: 'file:./opencalory.db', status: { configured: true, mode: 'local-sqlite', label: 'Local SQLite (opencalory.db)' } };
}

export function getLibsqlClient(): Client {
  const config = resolveConnectionConfig();
  const key = `${config.url}|${config.authToken ?? ''}`;
  if (!cachedClient || cachedConfigKey !== key) {
    cachedClient?.close();
    cachedClient = createClient({ url: config.url, authToken: config.authToken });
    cachedConfigKey = key;
    schemaReadyPromise = null;
  }
  return cachedClient;
}

export function resetServerDbForTests(): void {
  cachedClient?.close();
  cachedClient = null;
  cachedConfigKey = null;
  schemaReadyPromise = null;
}

export const getServerDbStatus = (): ServerDbStatus => resolveConnectionConfig().status;

async function ensureColumnExists(client: Client, sql: string): Promise<void> {
  try {
    await client.execute(sql);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/duplicate column name/i.test(msg)) {
      throw err;
    }
  }
}

export async function ensureServerSchema(): Promise<void> {
  const client = getLibsqlClient();
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await client.executeMultiple(SCHEMA_SQL);
      await ensureColumnExists(client, 'ALTER TABLE food_logs ADD COLUMN updated_at INTEGER');
      await ensureColumnExists(client, 'ALTER TABLE custom_recipes ADD COLUMN updated_at INTEGER');
      await client.execute('UPDATE food_logs SET updated_at = created_at WHERE updated_at IS NULL');
      await client.execute('UPDATE custom_recipes SET updated_at = created_at WHERE updated_at IS NULL');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_food_logs_updated_at ON food_logs(updated_at)');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_custom_recipes_updated_at ON custom_recipes(updated_at)');
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
}

const getRecordTimestamp = (item: { updatedAt?: number; createdAt?: number; pinnedAt?: number }): number =>
  Math.max(item.updatedAt ?? 0, item.createdAt ?? 0, item.pinnedAt ?? 0);

function buildPreparedPut(table: CentralTableName, rawItem: unknown): { id: string; stmt: InStatement } {
  switch (table) {
    case 'foodLogs': {
      const i = FoodLogEntrySchema.parse(rawItem);
      const updatedAt = i.updatedAt ?? i.createdAt;
      const normalized = { ...i, updatedAt };
      return { id: i.id, stmt: { sql: 'INSERT OR REPLACE INTO food_logs (id, date, meal_slot, food_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?)', args: [i.id, i.date, i.mealSlot ?? 'log', i.foodId, i.createdAt, updatedAt, JSON.stringify(normalized)] } };
    }
    case 'foodsCache': {
      const i = FoodItemSchema.parse(rawItem);
      return { id: i.id, stmt: { sql: 'INSERT OR REPLACE INTO foods_cache (id, barcode, source, name, updated_at, data) VALUES (?, ?, ?, ?, ?, ?)', args: [i.id, i.barcode ?? null, i.source, i.name, i.updatedAt, JSON.stringify(i)] } };
    }
    case 'customRecipes': {
      const i = CustomRecipeSchema.parse(rawItem);
      const updatedAt = i.updatedAt ?? i.createdAt;
      const normalized = { ...i, updatedAt };
      return { id: i.id, stmt: { sql: 'INSERT OR REPLACE INTO custom_recipes (id, name, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?)', args: [i.id, i.name, i.createdAt, updatedAt, JSON.stringify(normalized)] } };
    }
    case 'userGoals': {
      const i = UserGoalsSchema.parse(rawItem);
      return { id: i.id, stmt: { sql: 'INSERT OR REPLACE INTO user_goals (id, updated_at, data) VALUES (?, ?, ?)', args: [i.id, i.updatedAt, JSON.stringify(i)] } };
    }
    case 'weightLogs': {
      const i = WeightLogEntrySchema.parse(rawItem);
      return { id: i.id, stmt: { sql: 'INSERT OR REPLACE INTO weight_logs (id, date, recorded_at, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?)', args: [i.id, i.date, i.recordedAt, i.createdAt, i.updatedAt, JSON.stringify(i)] } };
    }
    case 'pinnedFoods': {
      const i = PinnedFoodSchema.parse(rawItem);
      return { id: i.id, stmt: { sql: 'INSERT OR REPLACE INTO pinned_foods (id, kind, ref_id, pinned_at, data) VALUES (?, ?, ?, ?, ?)', args: [i.id, i.kind, i.refId, i.pinnedAt, JSON.stringify(i)] } };
    }
  }
}

const buildTombstoneUpsertStatement = (t: SyncTombstone): InStatement => ({
  sql: 'INSERT INTO tombstones (id, table_name, record_id, deleted_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET deleted_at = MAX(tombstones.deleted_at, excluded.deleted_at)',
  args: [`${t.tableName}:${t.recordId}`, t.tableName, t.recordId, t.deletedAt],
});

function parseJsonRows<T>(rows: Array<Record<string, unknown>>, schema: { parse: (v: unknown) => T }): T[] {
  const out: T[] = [];
  for (const row of rows) if (typeof row.data === 'string') out.push(schema.parse(JSON.parse(row.data)));
  return out;
}

function collectTombstones(target: Map<string, SyncTombstone>, list: SyncTombstone[], cutoff: number): void {
  for (const t of list) {
    if (t.deletedAt < cutoff) continue;
    const key = `${t.tableName}:${t.recordId}`;
    const prev = target.get(key);
    if (!prev || t.deletedAt > prev.deletedAt) target.set(key, { ...t, id: key });
  }
}

async function readAllCentralTables(
  executor: Pick<Client, 'execute'>
): Promise<AllCentralTablesResult> {
  const cutoff = Date.now() - TOMBSTONE_RETENTION_MS;
  const [foodLogsRes, foodsCacheRes, customRecipesRes, userGoalsRes, weightLogsRes, pinnedFoodsRes, tombstonesRes, trainingDaysRes] =
    await Promise.all([
      executor.execute('SELECT data FROM food_logs ORDER BY created_at ASC'),
      executor.execute('SELECT data FROM foods_cache ORDER BY updated_at DESC'),
      executor.execute('SELECT data FROM custom_recipes ORDER BY created_at ASC'),
      executor.execute('SELECT data FROM user_goals ORDER BY updated_at DESC'),
      executor.execute('SELECT data FROM weight_logs ORDER BY date DESC, recorded_at DESC, created_at DESC'),
      executor.execute('SELECT data FROM pinned_foods ORDER BY pinned_at DESC'),
      executor.execute({ sql: 'SELECT id, table_name, record_id, deleted_at FROM tombstones WHERE deleted_at >= ? ORDER BY deleted_at DESC', args: [cutoff] }),
      executor.execute('SELECT data FROM training_days ORDER BY date DESC'),
    ]);

  const foodLogs = parseJsonRows(foodLogsRes.rows as Array<Record<string, unknown>>, FoodLogEntrySchema) as FoodLogEntry[];
  const foodsCache = parseJsonRows(foodsCacheRes.rows as Array<Record<string, unknown>>, FoodItemSchema) as FoodItem[];
  const customRecipes = parseJsonRows(customRecipesRes.rows as Array<Record<string, unknown>>, CustomRecipeSchema) as CustomRecipe[];
  const userGoals = parseJsonRows(userGoalsRes.rows as Array<Record<string, unknown>>, UserGoalsSchema) as UserGoals[];
  const weightLogs = parseJsonRows(weightLogsRes.rows as Array<Record<string, unknown>>, WeightLogEntrySchema) as WeightLogEntry[];
  const pinnedFoods = parseJsonRows(pinnedFoodsRes.rows as Array<Record<string, unknown>>, PinnedFoodSchema) as PinnedFood[];
  const trainingDays = parseJsonRows(trainingDaysRes.rows as Array<Record<string, unknown>>, TrainingDaySummarySchema) as TrainingDaySummary[];
  const tombstones: SyncTombstone[] = [];
  for (const r of tombstonesRes.rows as Array<Record<string, unknown>>) {
    if (typeof r.id === 'string' && typeof r.table_name === 'string' && typeof r.record_id === 'string') {
      tombstones.push(SyncTombstoneSchema.parse({ id: r.id, tableName: r.table_name, recordId: r.record_id, deletedAt: Number(r.deleted_at) }));
    }
  }
  return {
    tables: { foodLogs, foodsCache, customRecipes, userGoals, weightLogs, pinnedFoods, tombstones, trainingDays },
    counts: { foodLogs: foodLogs.length, foodsCache: foodsCache.length, customRecipes: customRecipes.length, userGoals: userGoals.length, weightLogs: weightLogs.length, pinnedFoods: pinnedFoods.length, tombstones: tombstones.length, trainingDays: trainingDays.length },
  };
}

export async function getAllCentralTables(): Promise<AllCentralTablesResult> {
  await ensureServerSchema();
  return readAllCentralTables(getLibsqlClient());
}

export async function getCentralTablesSince(
  sinceMs?: number
): Promise<AllCentralTablesResult & { serverTime: number; incremental: boolean }> {
  await ensureServerSchema();
  const serverTime = Date.now();
  if (sinceMs === undefined || !Number.isFinite(sinceMs) || sinceMs <= 0) {
    const full = await readAllCentralTables(getLibsqlClient());
    return { ...full, serverTime, incremental: false };
  }

  const client = getLibsqlClient();
  const cutoff = Math.max(sinceMs, serverTime - TOMBSTONE_RETENTION_MS);
  const [foodLogsRes, foodsCacheRes, customRecipesRes, userGoalsRes, weightLogsRes, pinnedFoodsRes, tombstonesRes, trainingDaysRes] =
    await Promise.all([
      client.execute({ sql: 'SELECT data FROM food_logs WHERE COALESCE(updated_at, created_at) >= ? ORDER BY created_at ASC', args: [sinceMs] }),
      client.execute({ sql: 'SELECT data FROM foods_cache WHERE updated_at >= ? ORDER BY updated_at DESC', args: [sinceMs] }),
      client.execute({ sql: 'SELECT data FROM custom_recipes WHERE COALESCE(updated_at, created_at) >= ? ORDER BY created_at ASC', args: [sinceMs] }),
      client.execute({ sql: 'SELECT data FROM user_goals WHERE updated_at >= ? ORDER BY updated_at DESC', args: [sinceMs] }),
      client.execute({ sql: 'SELECT data FROM weight_logs WHERE updated_at >= ? ORDER BY date DESC, recorded_at DESC, created_at DESC', args: [sinceMs] }),
      client.execute({ sql: 'SELECT data FROM pinned_foods WHERE pinned_at >= ? ORDER BY pinned_at DESC', args: [sinceMs] }),
      client.execute({ sql: 'SELECT id, table_name, record_id, deleted_at FROM tombstones WHERE deleted_at >= ? ORDER BY deleted_at DESC', args: [cutoff] }),
      client.execute({ sql: 'SELECT data FROM training_days WHERE updated_at >= ? ORDER BY date DESC', args: [sinceMs] }),
    ]);

  const foodLogs = parseJsonRows(foodLogsRes.rows as Array<Record<string, unknown>>, FoodLogEntrySchema) as FoodLogEntry[];
  const foodsCache = parseJsonRows(foodsCacheRes.rows as Array<Record<string, unknown>>, FoodItemSchema) as FoodItem[];
  const customRecipes = parseJsonRows(customRecipesRes.rows as Array<Record<string, unknown>>, CustomRecipeSchema) as CustomRecipe[];
  const userGoals = parseJsonRows(userGoalsRes.rows as Array<Record<string, unknown>>, UserGoalsSchema) as UserGoals[];
  const weightLogs = parseJsonRows(weightLogsRes.rows as Array<Record<string, unknown>>, WeightLogEntrySchema) as WeightLogEntry[];
  const pinnedFoods = parseJsonRows(pinnedFoodsRes.rows as Array<Record<string, unknown>>, PinnedFoodSchema) as PinnedFood[];
  const trainingDays = parseJsonRows(trainingDaysRes.rows as Array<Record<string, unknown>>, TrainingDaySummarySchema) as TrainingDaySummary[];
  const tombstones: SyncTombstone[] = [];
  for (const r of tombstonesRes.rows as Array<Record<string, unknown>>) {
    if (typeof r.id === 'string' && typeof r.table_name === 'string' && typeof r.record_id === 'string') {
      tombstones.push(SyncTombstoneSchema.parse({ id: r.id, tableName: r.table_name, recordId: r.record_id, deletedAt: Number(r.deleted_at) }));
    }
  }
  return {
    tables: { foodLogs, foodsCache, customRecipes, userGoals, weightLogs, pinnedFoods, tombstones, trainingDays },
    counts: { foodLogs: foodLogs.length, foodsCache: foodsCache.length, customRecipes: customRecipes.length, userGoals: userGoals.length, weightLogs: weightLogs.length, pinnedFoods: pinnedFoods.length, tombstones: tombstones.length, trainingDays: trainingDays.length },
    serverTime,
    incremental: true,
  };
}

export async function detectSharedOpenLyftDb(): Promise<boolean> {
  const status = getServerDbStatus();
  if (!status.configured) return false;
  try {
    await ensureServerSchema();
    const res = await getLibsqlClient().execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('ol_workouts', 'ol_routines', 'ol_user_settings') LIMIT 1"
    );
    return res.rows.length > 0;
  } catch {
    return false;
  }
}

export async function getAllTrainingDays(): Promise<TrainingDaySummary[]> {
  await ensureServerSchema();
  const res = await getLibsqlClient().execute('SELECT data FROM training_days ORDER BY date DESC');
  return parseJsonRows(res.rows as Array<Record<string, unknown>>, TrainingDaySummarySchema) as TrainingDaySummary[];
}

export async function upsertTrainingDays(days: TrainingDaySummary[]): Promise<number> {
  if (days.length === 0) return 0;
  await ensureServerSchema();
  const client = getLibsqlClient();
  const existingRes = await client.execute('SELECT id, updated_at FROM training_days');
  const existingUpdated = new Map<string, number>();
  for (const r of existingRes.rows as Array<Record<string, unknown>>) {
    if (typeof r.id === 'string') existingUpdated.set(r.id, Number(r.updated_at ?? 0));
  }
  const stmts: InStatement[] = [];
  for (const raw of days) {
    const td = TrainingDaySummarySchema.parse(raw);
    const prev = existingUpdated.get(td.id);
    if (prev !== undefined && td.updatedAt < prev) continue;
    existingUpdated.set(td.id, td.updatedAt);
    stmts.push({
      sql: `INSERT OR REPLACE INTO training_days
            (id, date, session_count, duration_sec, working_sets, volume_kg, updated_at, data)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        td.id, td.date, td.sessionCount, td.durationSec,
        td.workingSets, td.volumeKg, td.updatedAt, JSON.stringify(td),
      ],
    });
  }
  if (stmts.length > 0) await client.batch(stmts, 'write');
  return stmts.length;
}

export async function mergeIncomingWeightLogs(entries: WeightLogEntry[]): Promise<number> {
  if (entries.length === 0) return 0;
  await ensureServerSchema();
  const client = getLibsqlClient();
  const existingRes = await client.execute('SELECT id, updated_at FROM weight_logs');
  const existingUpdated = new Map<string, number>();
  for (const r of existingRes.rows as Array<Record<string, unknown>>) {
    if (typeof r.id === 'string') existingUpdated.set(r.id, Number(r.updated_at ?? 0));
  }
  const toPut: WeightLogEntry[] = [];
  for (const entry of entries) {
    const prev = existingUpdated.get(entry.id);
    if (prev !== undefined && entry.updatedAt < prev) continue;
    existingUpdated.set(entry.id, entry.updatedAt);
    toPut.push(entry);
  }
  if (toPut.length > 0) {
    await applyTableMutation({ table: 'weightLogs', op: 'put', values: toPut });
  }
  return toPut.length;
}

export async function getWeightLogById(id: string): Promise<WeightLogEntry | null> {
  await ensureServerSchema();
  const res = await getLibsqlClient().execute({ sql: 'SELECT data FROM weight_logs WHERE id = ? LIMIT 1', args: [id] });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  return row && typeof row.data === 'string' ? WeightLogEntrySchema.parse(JSON.parse(row.data)) : null;
}

export async function getLatestWeightLog(
  date?: string,
  options?: { excludeSources?: Array<WeightLogEntry['source']> }
): Promise<WeightLogEntry | null> {
  await ensureServerSchema();
  const excludeList = options?.excludeSources?.length ? Array.from(new Set(options.excludeSources)) : [];
  const excludeSet = excludeList.length > 0 ? new Set(excludeList) : null;
  const where: string[] = [];
  const args: string[] = [];
  if (date) { where.push('date = ?'); args.push(date); }
  if (excludeList.length > 0) {
    where.push(`(json_extract(data, '$.source') IS NULL OR json_extract(data, '$.source') NOT IN (${excludeList.map(() => '?').join(', ')}))`);
    args.push(...excludeList);
  }
  const whereSql = where.length > 0 ? ` WHERE ${where.join(' AND ')}` : '';
  const orderSql = date ? 'ORDER BY recorded_at DESC, created_at DESC' : 'ORDER BY date DESC, recorded_at DESC, created_at DESC';
  const res = await getLibsqlClient().execute({ sql: `SELECT data FROM weight_logs${whereSql} ${orderSql} LIMIT 1`, args });
  for (const r of res.rows as Array<Record<string, unknown>>) {
    if (typeof r.data !== 'string') continue;
    const entry = WeightLogEntrySchema.parse(JSON.parse(r.data));
    if (!excludeSet?.has(entry.source)) return entry;
  }
  return null;
}

export async function recordShortcutSyncTimestamp(isoTimestamp = new Date().toISOString()): Promise<void> {
  await ensureServerSchema();
  await getLibsqlClient().execute({
    sql: 'INSERT INTO server_metadata (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    args: [SHORTCUT_SYNC_METADATA_KEY, isoTimestamp, Date.now()],
  });
}

export async function getShortcutSyncStatus(): Promise<ShortcutSyncStatus> {
  await ensureServerSchema();
  const res = await getLibsqlClient().execute({ sql: 'SELECT value FROM server_metadata WHERE key = ? LIMIT 1', args: [SHORTCUT_SYNC_METADATA_KEY] });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  const lastSyncedAt = row && typeof row.value === 'string' && row.value.trim() ? row.value.trim() : null;
  return { connected: lastSyncedAt !== null, lastSyncedAt };
}

export async function applyTableMutation(input: TableMutationInput): Promise<void> {
  await ensureServerSchema();
  const client = getLibsqlClient();
  const sqlTable = SQL_TABLE_MAP[input.table];
  if (!sqlTable) throw new Error(`Unsupported table: ${String(input.table)}`);

  if (input.op === 'clear') {
    await client.batch([`DELETE FROM ${sqlTable}`, { sql: 'DELETE FROM tombstones WHERE table_name = ?', args: [input.table] }], 'write');
    return;
  }
  if (input.op === 'delete') {
    const keys = (input.keys ?? []).filter((k) => typeof k === 'string' && k.length > 0);
    if (keys.length === 0) return;
    const deletedAt = typeof input.deletedAt === 'number' && Number.isFinite(input.deletedAt) ? input.deletedAt : Date.now();
    const stmts: InStatement[] = [];
    for (const key of keys) {
      stmts.push({ sql: `DELETE FROM ${sqlTable} WHERE id = ?`, args: [key] });
      stmts.push(buildTombstoneUpsertStatement({ id: `${input.table}:${key}`, tableName: input.table, recordId: key, deletedAt }));
    }
    await client.batch(stmts, 'write');
    return;
  }
  if (input.op === 'put') {
    const values = input.values ?? [];
    if (values.length === 0) return;
    const existingGoals = new Map<string, number>();
    if (input.table === 'userGoals') {
      const res = await client.execute('SELECT id, updated_at FROM user_goals');
      for (const r of res.rows as Array<Record<string, unknown>>) {
        if (typeof r.id === 'string') existingGoals.set(r.id, Number(r.updated_at ?? 0));
      }
    }
    const stmts: InStatement[] = [];
    for (const raw of values) {
      if (input.table === 'userGoals') {
        const g = UserGoalsSchema.parse(raw);
        const prevTs = existingGoals.get(g.id);
        if (prevTs !== undefined && prevTs > g.updatedAt && g.updatedAt === 0) continue;
        const p = buildPreparedPut('userGoals', g);
        stmts.push(p.stmt, { sql: 'DELETE FROM tombstones WHERE id = ?', args: [`userGoals:${p.id}`] });
      } else {
        const p = buildPreparedPut(input.table, raw);
        stmts.push(p.stmt, { sql: 'DELETE FROM tombstones WHERE id = ?', args: [`${input.table}:${p.id}`] });
      }
    }
    if (stmts.length > 0) await client.batch(stmts, 'write');
    return;
  }
  throw new Error(`Unsupported operation: ${String(input.op)}`);
}

function buildValidatedPut(table: CentralTableName, item: unknown, preSerialized?: string): InStatement {
  switch (table) {
    case 'foodLogs': {
      const i = item as FoodLogEntry;
      const updatedAt = i.updatedAt ?? i.createdAt;
      const json = preSerialized ?? JSON.stringify({ ...i, updatedAt });
      return { sql: 'INSERT OR REPLACE INTO food_logs (id, date, meal_slot, food_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?)', args: [i.id, i.date, i.mealSlot ?? 'log', i.foodId, i.createdAt, updatedAt, json] };
    }
    case 'foodsCache': {
      const i = item as FoodItem;
      const json = preSerialized ?? JSON.stringify(i);
      return { sql: 'INSERT OR REPLACE INTO foods_cache (id, barcode, source, name, updated_at, data) VALUES (?, ?, ?, ?, ?, ?)', args: [i.id, i.barcode ?? null, i.source, i.name, i.updatedAt, json] };
    }
    case 'customRecipes': {
      const i = item as CustomRecipe;
      const updatedAt = i.updatedAt ?? i.createdAt;
      const json = preSerialized ?? JSON.stringify({ ...i, updatedAt });
      return { sql: 'INSERT OR REPLACE INTO custom_recipes (id, name, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?)', args: [i.id, i.name, i.createdAt, updatedAt, json] };
    }
    case 'userGoals': {
      const i = item as UserGoals;
      const json = preSerialized ?? JSON.stringify(i);
      return { sql: 'INSERT OR REPLACE INTO user_goals (id, updated_at, data) VALUES (?, ?, ?)', args: [i.id, i.updatedAt, json] };
    }
    case 'weightLogs': {
      const i = item as WeightLogEntry;
      const json = preSerialized ?? JSON.stringify(i);
      return { sql: 'INSERT OR REPLACE INTO weight_logs (id, date, recorded_at, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?)', args: [i.id, i.date, i.recordedAt, i.createdAt, i.updatedAt, json] };
    }
    case 'pinnedFoods': {
      const i = item as PinnedFood;
      const json = preSerialized ?? JSON.stringify(i);
      return { sql: 'INSERT OR REPLACE INTO pinned_foods (id, kind, ref_id, pinned_at, data) VALUES (?, ?, ?, ?, ?)', args: [i.id, i.kind, i.refId, i.pinnedAt, json] };
    }
  }
}

export async function syncCentralTables(incomingTables: unknown, mode: 'merge' | 'replace'): Promise<AllCentralTablesResult> {
  await ensureServerSchema();
  const client = getLibsqlClient();
  const tables = CentralTablesSyncSchema.parse(incomingTables ?? {});
  const cutoff = Date.now() - TOMBSTONE_RETENTION_MS;

  const tx = await client.transaction('write');
  try {
    if (mode === 'replace') {
      for (const t of DATA_TABLE_NAMES) {
        await tx.execute(`DELETE FROM ${SQL_TABLE_MAP[t]}`);
      }
      await tx.execute('DELETE FROM tombstones');
      for (const t of DATA_TABLE_NAMES) {
        const list = tables[t];
        for (let i = 0; i < list.length; i++) {
          await tx.execute(buildValidatedPut(t, list[i]));
        }
      }
      const active = new Map<string, SyncTombstone>();
      collectTombstones(active, tables.tombstones, cutoff);
      for (const tomb of active.values()) {
        await tx.execute(buildTombstoneUpsertStatement(tomb));
      }
      const finalState = await readAllCentralTables(tx);
      await tx.commit();
      return finalState;
    }

    const existing = await readAllCentralTables(tx);
    const mergedTombstones = new Map<string, SyncTombstone>();
    collectTombstones(mergedTombstones, existing.tables.tombstones, cutoff);
    collectTombstones(mergedTombstones, tables.tombstones, cutoff);

    const revivedTombstoneIds = new Set<string>();
    const survivingTs: Record<CentralTableName, Map<string, number>> = {
      foodLogs: new Map(),
      foodsCache: new Map(),
      customRecipes: new Map(),
      userGoals: new Map(),
      weightLogs: new Map(),
      pinnedFoods: new Map(),
    };
    const existingRowsByTable: Record<CentralTableName, Map<string, unknown>> = {
      foodLogs: new Map(), foodsCache: new Map(), customRecipes: new Map(),
      userGoals: new Map(), weightLogs: new Map(), pinnedFoods: new Map(),
    };

    const stmts: InStatement[] = [];

    for (const t of DATA_TABLE_NAMES) {
      const byId = existingRowsByTable[t];
      for (const row of existing.tables[t]) {
        const key = `${t}:${row.id}`;
        const tomb = mergedTombstones.get(key);
        const ts = getRecordTimestamp(row);
        if (tomb && ts < tomb.deletedAt) {
          stmts.push({ sql: `DELETE FROM ${SQL_TABLE_MAP[t]} WHERE id = ?`, args: [row.id] });
          continue;
        }
        if (tomb && ts >= tomb.deletedAt) {
          mergedTombstones.delete(key);
          revivedTombstoneIds.add(key);
        }
        byId.set(row.id, row);
        survivingTs[t].set(row.id, ts);
      }
    }

    for (const t of DATA_TABLE_NAMES) {
      const byId = existingRowsByTable[t];
      for (const row of tables[t]) {
        const key = `${t}:${row.id}`;
        const tomb = mergedTombstones.get(key);
        const ts = getRecordTimestamp(row);
        if (tomb && ts < tomb.deletedAt) continue;
        if (tomb && ts >= tomb.deletedAt) {
          mergedTombstones.delete(key);
          revivedTombstoneIds.add(key);
        }
        const prev = survivingTs[t].get(row.id);
        if (prev !== undefined && (t === 'userGoals' ? ts <= prev : ts < prev)) {
          continue;
        }
        survivingTs[t].set(row.id, ts);
        const existingRow = byId.get(row.id);
        const incomingJson = JSON.stringify(row);
        if (existingRow !== undefined && JSON.stringify(existingRow) === incomingJson) {
          continue;
        }
        byId.set(row.id, row);
        stmts.push(buildValidatedPut(t, row, incomingJson));
      }
    }

    // Selective tombstone maintenance (never blanket DELETE FROM tombstones on merge)
    stmts.push({ sql: 'DELETE FROM tombstones WHERE deleted_at < ?', args: [cutoff] });
    for (const revivedId of revivedTombstoneIds) {
      stmts.push({ sql: 'DELETE FROM tombstones WHERE id = ?', args: [revivedId] });
    }
    const existingTombstoneMap = new Map(existing.tables.tombstones.map((t) => [`${t.tableName}:${t.recordId}`, t.deletedAt]));
    for (const tomb of mergedTombstones.values()) {
      const prevDel = existingTombstoneMap.get(`${tomb.tableName}:${tomb.recordId}`);
      if (prevDel === undefined || tomb.deletedAt > prevDel) {
        stmts.push(buildTombstoneUpsertStatement(tomb));
      }
    }

    for (const stmt of stmts) {
      await tx.execute(stmt);
    }

    const finalState = await readAllCentralTables(tx);
    await tx.commit();
    return finalState;
  } catch (err) {
    try {
      await tx.rollback();
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

export interface SyncChunkInput {
  mode: 'merge' | 'replace';
  replaceSessionId?: string;
  chunkIndex: number;
  totalChunks: number;
  tables: unknown;
}

export async function applySyncChunk(
  input: SyncChunkInput
): Promise<AllCentralTablesResult & { serverTime: number; committed: boolean }> {
  await ensureServerSchema();
  const { mode, chunkIndex, totalChunks } = input;
  if (
    !Number.isInteger(totalChunks) ||
    totalChunks < 1 ||
    !Number.isInteger(chunkIndex) ||
    chunkIndex < 0 ||
    chunkIndex >= totalChunks
  ) {
    throw new Error('Invalid sync chunk index or totalChunks');
  }

  if (mode === 'merge') {
    const merged = await syncCentralTables(input.tables, 'merge');
    return {
      ...merged,
      serverTime: Date.now(),
      committed: chunkIndex === totalChunks - 1,
    };
  }

  const sessionId =
    typeof input.replaceSessionId === 'string' ? input.replaceSessionId.trim() : '';
  if (!sessionId || sessionId.length > 128) {
    throw new Error('replaceSessionId is required for chunked replace sync');
  }

  const tables = CentralTablesSyncSchema.parse(input.tables ?? {});
  const client = getLibsqlClient();
  const now = Date.now();
  const cutoff = now - TOMBSTONE_RETENTION_MS;
  const staleStagingCutoff = now - REPLACE_STAGING_TTL_MS;

  const tx = await client.transaction('write');
  try {
    await tx.execute({
      sql: 'DELETE FROM sync_replace_staging WHERE created_at < ?',
      args: [staleStagingCutoff],
    });
    if (chunkIndex === 0) {
      await tx.execute({
        sql: 'DELETE FROM sync_replace_staging WHERE session_id = ?',
        args: [sessionId],
      });
    }

    for (const t of DATA_TABLE_NAMES) {
      for (const row of tables[t]) {
        await tx.execute({
          sql: 'INSERT OR REPLACE INTO sync_replace_staging (session_id, table_name, record_id, payload, created_at) VALUES (?, ?, ?, ?, ?)',
          args: [sessionId, t, row.id, JSON.stringify(row), now],
        });
      }
    }
    for (const tomb of tables.tombstones) {
      const tombId = `${tomb.tableName}:${tomb.recordId}`;
      await tx.execute({
        sql: 'INSERT OR REPLACE INTO sync_replace_staging (session_id, table_name, record_id, payload, created_at) VALUES (?, ?, ?, ?, ?)',
        args: [sessionId, 'tombstones', tombId, JSON.stringify({ ...tomb, id: tombId }), now],
      });
    }

    if (chunkIndex < totalChunks - 1) {
      await tx.commit();
      return {
        tables: {
          foodLogs: [],
          foodsCache: [],
          customRecipes: [],
          userGoals: [],
          weightLogs: [],
          pinnedFoods: [],
          tombstones: [],
        },
        counts: {
          foodLogs: 0,
          foodsCache: 0,
          customRecipes: 0,
          userGoals: 0,
          weightLogs: 0,
          pinnedFoods: 0,
          tombstones: 0,
        },
        serverTime: Date.now(),
        committed: false,
      };
    }

    const stagedRes = await tx.execute({
      sql: 'SELECT table_name, payload FROM sync_replace_staging WHERE session_id = ?',
      args: [sessionId],
    });

    for (const t of DATA_TABLE_NAMES) {
      await tx.execute(`DELETE FROM ${SQL_TABLE_MAP[t]}`);
    }
    await tx.execute('DELETE FROM tombstones');

    const activeTombstones = new Map<string, SyncTombstone>();
    for (const r of stagedRes.rows as Array<Record<string, unknown>>) {
      const tableName = String(r.table_name ?? '');
      const payloadStr = typeof r.payload === 'string' ? r.payload : '';
      if (!payloadStr) continue;
      if (tableName === 'tombstones') {
        const tomb = SyncTombstoneSchema.parse(JSON.parse(payloadStr));
        collectTombstones(activeTombstones, [tomb], cutoff);
      } else if (DATA_TABLE_NAMES.includes(tableName as CentralTableName)) {
        const parsed = JSON.parse(payloadStr) as unknown;
        await tx.execute(buildPreparedPut(tableName as CentralTableName, parsed).stmt);
      }
    }
    for (const tomb of activeTombstones.values()) {
      await tx.execute(buildTombstoneUpsertStatement(tomb));
    }

    await tx.execute({
      sql: 'DELETE FROM sync_replace_staging WHERE session_id = ?',
      args: [sessionId],
    });

    const finalState = await readAllCentralTables(tx);
    await tx.commit();
    return {
      ...finalState,
      serverTime: Date.now(),
      committed: true,
    };
  } catch (err) {
    try {
      await tx.rollback();
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}
