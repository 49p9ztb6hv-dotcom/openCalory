import crypto from 'node:crypto';
import fs from 'node:fs';
import { assertServerOnly } from '@/lib/config/assert-server-only';

assertServerOnly('src/lib/foods/server-catalog.ts');
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import { createClient, type Client, type Row } from '@libsql/client';
import type { FoodItem } from '@/types/nutrition';
import {
  catalogRowToFoodItem,
  type CatalogFoodRow,
  type CatalogManifest,
} from '@/lib/foods/catalog-schema';
import {
  fileExistsNonEmpty,
  getActiveCatalogGzipPath,
  getActiveCatalogManifest,
} from '@/lib/foods/catalog-paths';
import { normalizeBarcode } from '@/lib/foods/dedup';
import {
  buildFtsMatchPlan,
  FTS_CANDIDATE_QUERY_SQL,
  ftsInnerCandidateLimit,
  rankCandidates,
  rowRecordToCatalogFoodRow,
  sanitizeFtsQuery,
  tokenizeQuery,
  type CandidateRow,
} from '@/lib/foods/fts-query';
import {
  initFtsRankerWasmFromBytes,
  isFtsRankerWasmReady,
} from '@/lib/foods/fts-ranker-wasm';

export { sanitizeFtsQuery, getActiveCatalogManifest, getActiveCatalogGzipPath };

const SEARCH_CACHE_MAX = 256;
const searchResultCache = new Map<string, FoodItem[]>();

let cachedConn: CatalogConnection | null = null;
let cachedEnvCatalogDir: string | undefined = undefined;
let initConnPromise: Promise<CatalogConnection | null> | null = null;

const FTS_CANDIDATE_LITE_SQL = `WITH top_ids AS (
  SELECT rowid, bm25(foods_fts, 10.0, 5.0, 4.0, 1.0) AS fts_bm25
  FROM foods_fts
  WHERE foods_fts MATCH ?
  ORDER BY fts_bm25 ASC
  LIMIT ?
)
SELECT f.rowid, f.id, f.name, f.brand, f.aliases, f.region, f.accuracy_tier, f.search_rank, t.fts_bm25
FROM top_ids t
JOIN foods f ON f.rowid = t.rowid
ORDER BY (t.fts_bm25 - (f.search_rank * 0.05) + (f.accuracy_tier * 1.2)) ASC
LIMIT ?`;

interface NodeSqliteStatement {
  all(...params: unknown[]): Array<Record<string, unknown>>;
  get(...params: unknown[]): Record<string, unknown> | undefined;
}

interface NodeSqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): NodeSqliteStatement;
  close(): void;
}

interface CatalogConnection {
  dbPath: string;
  sqliteDb: NodeSqliteDatabase | null;
  ftsLiteStmt: NodeSqliteStatement | null;
  rowByRowidStmt: NodeSqliteStatement | null;
  client: Client | null;
  candidateCache: Map<string, CandidateRow[]>;
  foodItemByRowid: Map<number, FoodItem>;
}

const CANDIDATE_CACHE_MAX = 256;
const FOOD_ITEM_CACHE_MAX = 1024;

function tryOpenNodeSqlite(dbPath: string): {
  sqliteDb: NodeSqliteDatabase | null;
  ftsLiteStmt: NodeSqliteStatement | null;
  rowByRowidStmt: NodeSqliteStatement | null;
} {
  let sqliteDb: NodeSqliteDatabase | null = null;
  let ftsLiteStmt: NodeSqliteStatement | null = null;
  let rowByRowidStmt: NodeSqliteStatement | null = null;

  try {
    const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
    const sqliteMod =
      typeof getBuiltin === 'function'
        ? (getBuiltin('node:sqlite') as {
            DatabaseSync?: new (p: string, opts?: { readOnly?: boolean }) => NodeSqliteDatabase;
          } | undefined)
        : undefined;
    if (sqliteMod?.DatabaseSync) {
      sqliteDb = new sqliteMod.DatabaseSync(dbPath, { readOnly: true });
      sqliteDb.exec('PRAGMA query_only = ON; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -8000;');
      try {
        sqliteDb.exec('PRAGMA mmap_size = 33554432;');
      } catch {
        // Ignore mmap unsupported environments
      }
      ftsLiteStmt = sqliteDb.prepare(FTS_CANDIDATE_LITE_SQL);
      rowByRowidStmt = sqliteDb.prepare('SELECT rowid, * FROM foods WHERE rowid = ? LIMIT 1');
    }
  } catch {
    try {
      sqliteDb?.close();
    } catch {
      // ignore
    }
    sqliteDb = null;
    ftsLiteStmt = null;
    rowByRowidStmt = null;
  }

  return { sqliteDb, ftsLiteStmt, rowByRowidStmt };
}

function toLiteCandidateRow(r: Record<string, unknown>): CandidateRow {
  return {
    bm25: Number(r.fts_bm25 ?? 0),
    row: {
      rowid: Number(r.rowid ?? 0),
      id: String(r.id ?? ''),
      barcode: null,
      source: 'catalog',
      accuracy_tier: Number(r.accuracy_tier ?? 4),
      region: String(r.region ?? 'GLOBAL'),
      category: '',
      name: String(r.name ?? ''),
      brand: String(r.brand ?? ''),
      aliases: String(r.aliases ?? ''),
      basis: 'per100g',
      serving_size: 100,
      serving_unit: 'g',
      serving_weight_grams: null,
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      fiber: 0,
      micronutrients_json: '{}',
      serving_options_json: '[]',
      search_rank: Number(r.search_rank ?? 0),
    },
  };
}

function cacheRowidItem(conn: CatalogConnection, rowid: number, item: FoodItem): void {
  if (conn.foodItemByRowid.size >= FOOD_ITEM_CACHE_MAX) {
    const oldest = conn.foodItemByRowid.keys().next().value;
    if (oldest !== undefined) conn.foodItemByRowid.delete(oldest);
  }
  conn.foodItemByRowid.set(rowid, item);
}

async function computeFileSha256(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(filePath);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

async function ensureDecompressedDbPath(
  gzipPath: string,
  manifest: CatalogManifest | null
): Promise<string> {
  const sha256 =
    manifest?.sha256 && /^[a-f0-9]{16,64}$/i.test(manifest.sha256)
      ? manifest.sha256.toLowerCase()
      : await computeFileSha256(gzipPath);

  const targetPath = path.join(os.tmpdir(), `opencalory-food-catalog-${sha256}.db`);
  if (await fileExistsNonEmpty(targetPath)) {
    return targetPath;
  }

  const tmpPath = path.join(
    os.tmpdir(),
    `opencalory-food-catalog-${sha256}.${process.pid}.${Date.now()}.tmp`
  );

  try {
    await pipeline(
      fs.createReadStream(gzipPath),
      zlib.createGunzip(),
      fs.createWriteStream(tmpPath)
    );
    await fsp.rename(tmpPath, targetPath);
    return targetPath;
  } catch (err) {
    await fsp.unlink(tmpPath).catch(() => undefined);
    if (await fileExistsNonEmpty(targetPath)) {
      return targetPath;
    }
    throw err;
  }
}

export function resetServerCatalogCache(): void {
  if (cachedConn?.sqliteDb) {
    try {
      cachedConn.sqliteDb.close();
    } catch {
      // Ignore close errors during reset
    }
  }
  if (cachedConn?.client) {
    try {
      cachedConn.client.close();
    } catch {
      // Ignore close errors during reset
    }
  }
  cachedConn = null;
  cachedEnvCatalogDir = undefined;
  initConnPromise = null;
  searchResultCache.clear();
}

/**
 * Opens a single read-only SQLite connection to the decompressed food catalog.
 * Prefers Node's built-in `node:sqlite` DatabaseSync and only falls back to
 * `@libsql/client` when `node:sqlite` is unavailable, preventing dual handles
 * on the ~87 MB catalog file.
 */
async function getCatalogConnection(): Promise<CatalogConnection | null> {
  const currentEnvDir = process.env.FOOD_CATALOG_DIR?.trim();
  if (cachedConn && cachedEnvCatalogDir === currentEnvDir) {
    return cachedConn;
  }
  if (cachedConn && cachedEnvCatalogDir !== currentEnvDir) {
    resetServerCatalogCache();
  }
  if (initConnPromise) {
    return initConnPromise;
  }

  initConnPromise = (async () => {
    const active = await getActiveCatalogGzipPath();
    if (!active) {
      return null;
    }
    const dbPath = await ensureDecompressedDbPath(active.path, active.manifest);
    const { sqliteDb, ftsLiteStmt, rowByRowidStmt } = tryOpenNodeSqlite(dbPath);

    let client: Client | null = null;
    if (!sqliteDb) {
      const normalizedPath = dbPath.replace(/\\/g, '/');
      client = createClient({ url: `file:${normalizedPath}` });
      await client.execute('PRAGMA query_only = ON');
      await client.execute('PRAGMA temp_store = MEMORY');
      await client.execute('PRAGMA cache_size = -8000');
      await client.execute('PRAGMA mmap_size = 33554432').catch(() => undefined);
    }

    // Warm the Rust-WASM FTS5 candidate ranker in the background/before first search;
    // falls back transparently to TypeScript if the .wasm binary is unavailable.
    if (!isFtsRankerWasmReady()) {
      const wasmPath = path.resolve(process.cwd(), 'public', 'wasm', 'fts-ranker.wasm');
      await fsp
        .readFile(wasmPath)
        .then((buf) => initFtsRankerWasmFromBytes(buf))
        .catch(() => false);
    }

    cachedConn = {
      dbPath,
      sqliteDb,
      ftsLiteStmt,
      rowByRowidStmt,
      client,
      candidateCache: new Map<string, CandidateRow[]>(),
      foodItemByRowid: new Map<number, FoodItem>(),
    };
    cachedEnvCatalogDir = currentEnvDir;
    return cachedConn;
  })();

  try {
    return await initConnPromise;
  } finally {
    initConnPromise = null;
  }
}

function toCatalogFoodRow(row: Row): CatalogFoodRow {
  return rowRecordToCatalogFoodRow(row as unknown as Record<string, unknown>);
}

async function runFtsMatchQuery(
  client: Client,
  matchExpr: string,
  fetchLimit: number
): Promise<CandidateRow[]> {
  if (!matchExpr) return [];
  try {
    const res = await client.execute({
      sql: FTS_CANDIDATE_QUERY_SQL,
      args: [matchExpr, ftsInnerCandidateLimit(fetchLimit), fetchLimit],
    });
    return res.rows.map((r) => ({
      row: toCatalogFoodRow(r),
      bm25: Number(r.fts_bm25 ?? 0),
    }));
  } catch {
    return [];
  }
}

export async function searchServerCatalog(
  query: string,
  options?: { limit?: number; region?: string }
): Promise<FoodItem[]> {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return [];

  const limit = Math.max(1, Math.min(100, Math.round(options?.limit ?? 20)));
  const regionKey = options?.region ? options.region.trim().toUpperCase() : '';
  const tokensKey = tokens.join(' ');
  const cacheKey = `${tokensKey}|${limit}|${regionKey}`;

  const currentEnvDir = process.env.FOOD_CATALOG_DIR?.trim();
  if (cachedConn && cachedEnvCatalogDir === currentEnvDir) {
    const cached = searchResultCache.get(cacheKey);
    if (cached) {
      // Refresh LRU recency
      searchResultCache.delete(cacheKey);
      searchResultCache.set(cacheKey, cached);
      return cached.slice();
    }
  }

  const conn = await getCatalogConnection();
  if (!conn) return [];

  const fetchLimit = Math.max(limit * 5, 80);
  const candCacheKey = `${tokensKey}|${fetchLimit}`;
  let candidateList = conn.candidateCache.get(candCacheKey);

  if (candidateList) {
    conn.candidateCache.delete(candCacheKey);
    conn.candidateCache.set(candCacheKey, candidateList);
  } else {
    const candidates = new Map<string, CandidateRow>();
    const matchPlan = buildFtsMatchPlan(tokens);
    const innerLimit = ftsInnerCandidateLimit(fetchLimit);

    for (let i = 0; i < matchPlan.length; i++) {
      if (i > 0 && candidates.size >= 5) break;
      const expr = matchPlan[i];
      if (!expr) continue;

      if (conn.ftsLiteStmt) {
        try {
          const rows = conn.ftsLiteStmt.all(expr, innerLimit, fetchLimit);
          for (const row of rows) {
            const item = toLiteCandidateRow(row);
            const existing = candidates.get(item.row.id);
            if (!existing || item.bm25 < existing.bm25) {
              candidates.set(item.row.id, item);
            }
          }
        } catch {
          // Ignore malformed FTS expressions
        }
      } else if (conn.client) {
        const rows = await runFtsMatchQuery(conn.client, expr, fetchLimit);
        for (const item of rows) {
          const existing = candidates.get(item.row.id);
          if (!existing || item.bm25 < existing.bm25) {
            candidates.set(item.row.id, item);
          }
        }
      }
    }

    candidateList = Array.from(candidates.values());
    if (conn.candidateCache.size >= CANDIDATE_CACHE_MAX) {
      const oldest = conn.candidateCache.keys().next().value;
      if (oldest !== undefined) conn.candidateCache.delete(oldest);
    }
    conn.candidateCache.set(candCacheKey, candidateList);
  }

  if (candidateList.length === 0) return [];

  const ranked = rankCandidates(candidateList, tokens, {
    limit,
    region: options?.region,
  });

  let result: FoodItem[];
  if (conn.rowByRowidStmt) {
    result = new Array<FoodItem>(ranked.length);
    let writeIdx = 0;
    for (const rankedRow of ranked) {
      const rowid = rankedRow.rowid;
      let item = conn.foodItemByRowid.get(rowid);
      if (!item) {
        const fullRow = conn.rowByRowidStmt.get(rowid);
        if (fullRow) {
          item = catalogRowToFoodItem(rowRecordToCatalogFoodRow(fullRow));
          cacheRowidItem(conn, rowid, item);
        }
      }
      if (item) result[writeIdx++] = item;
    }
    result.length = writeIdx;
  } else {
    result = ranked.map((row) => catalogRowToFoodItem(row));
  }

  if (searchResultCache.size >= SEARCH_CACHE_MAX) {
    const oldest = searchResultCache.keys().next().value;
    if (oldest !== undefined) searchResultCache.delete(oldest);
  }
  searchResultCache.set(cacheKey, result);
  return result.slice();
}

export async function lookupServerCatalogBarcode(barcode: string): Promise<FoodItem | null> {
  if (!barcode || typeof barcode !== 'string') return null;
  const normalized = normalizeBarcode(barcode);
  const rawDigits = barcode.replace(/\D+/g, '');
  if (!normalized && rawDigits.length < 8) return null;

  const conn = await getCatalogConnection();
  if (!conn) return null;

  const candidates = Array.from(
    new Set([normalized, rawDigits].filter((v): v is string => Boolean(v && v.length >= 8)))
  );
  if (candidates.length === 0) return null;

  const primaryCandidate = normalized ?? candidates[0] ?? '';
  const placeholders = candidates.map(() => '?').join(', ');
  const directSql = `SELECT rowid, *
          FROM foods
          WHERE barcode IN (${placeholders})
          ORDER BY CASE WHEN barcode = ? THEN 0 ELSE 1 END,
                   accuracy_tier ASC,
                   search_rank DESC
          LIMIT 1`;
  const aliasSql = `SELECT f.rowid, f.*
            FROM food_barcode_aliases b
            JOIN foods f ON f.id = b.canonical_id
            WHERE b.barcode IN (${placeholders})
            ORDER BY CASE WHEN b.barcode = ? THEN 0 ELSE 1 END,
                     f.accuracy_tier ASC,
                     f.search_rank DESC
            LIMIT 1`;

  if (conn.sqliteDb) {
    const firstRow = conn.sqliteDb.prepare(directSql).get(...candidates, primaryCandidate);
    if (firstRow) {
      return catalogRowToFoodItem(rowRecordToCatalogFoodRow(firstRow));
    }
    try {
      const firstAliasRow = conn.sqliteDb.prepare(aliasSql).get(...candidates, primaryCandidate);
      if (!firstAliasRow) return null;
      return catalogRowToFoodItem(rowRecordToCatalogFoodRow(firstAliasRow));
    } catch {
      return null;
    }
  }

  if (!conn.client) return null;
  const res = await conn.client.execute({
    sql: directSql,
    args: [...candidates, primaryCandidate],
  });

  const firstRow = res.rows[0];
  if (firstRow) {
    return catalogRowToFoodItem(toCatalogFoodRow(firstRow));
  }

  try {
    const aliasRes = await conn.client.execute({
      sql: aliasSql,
      args: [...candidates, primaryCandidate],
    });
    const firstAliasRow = aliasRes.rows[0];
    if (!firstAliasRow) return null;
    return catalogRowToFoodItem(toCatalogFoodRow(firstAliasRow));
  } catch {
    return null;
  }
}

export async function resolveServerLegacyIds(
  legacyIds: string[]
): Promise<Map<string, FoodItem>> {
  const result = new Map<string, FoodItem>();
  if (!Array.isArray(legacyIds) || legacyIds.length === 0) return result;

  const uniqueIds = Array.from(
    new Set(legacyIds.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean))
  );
  if (uniqueIds.length === 0) return result;

  const conn = await getCatalogConnection();
  if (!conn) return result;

  const CHUNK_SIZE = 500;
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(', ');
    const sql = `SELECT a.legacy_id, f.rowid, f.*
            FROM food_id_aliases a
            JOIN foods f ON f.id = a.canonical_id
            WHERE a.legacy_id IN (${placeholders})`;

    if (conn.sqliteDb) {
      const rows = conn.sqliteDb.prepare(sql).all(...chunk);
      for (const row of rows) {
        const legacyId = String(row.legacy_id ?? '');
        if (legacyId) {
          result.set(legacyId, catalogRowToFoodItem(rowRecordToCatalogFoodRow(row)));
        }
      }
      continue;
    }

    if (!conn.client) continue;
    const res = await conn.client.execute({ sql, args: chunk });

    for (const row of res.rows) {
      const legacyId = String(row.legacy_id ?? '');
      if (legacyId) {
        result.set(legacyId, catalogRowToFoodItem(toCatalogFoodRow(row)));
      }
    }
  }

  return result;
}
