import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db/opencalory-db';
import {
  applySyncChunk,
  getAllCentralTables,
  getCentralTablesSince,
  resetServerDbForTests,
  syncCentralTables,
} from '@/lib/db/server-db';
import {
  partitionTablesIntoChunks,
  setCloudSyncEnabledForTests,
  syncWithCentralDb,
} from '@/lib/db/cloud-sync';
import type { FoodLogEntry, CustomRecipe } from '@/types/nutrition';

function makeFoodLog(overrides: Partial<FoodLogEntry> & { id: string }): FoodLogEntry {
  return {
    date: '2026-12-29',
    mealSlot: 'lunch',
    foodId: 'food-1',
    name: 'Chicken Bowl',
    source: 'staple',
    amount: 150,
    unit: 'g',
    nutritionSnapshot: {
      calories: 250,
      protein: 35,
      carbs: 15,
      fat: 5,
      fiber: 2,
      micros: {},
    },
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeRecipe(overrides: Partial<CustomRecipe> & { id: string }): CustomRecipe {
  return {
    name: 'Protein Oats',
    ingredients: [],
    basis: 'perServing',
    totalGrams: 300,
    nutrientsPerBasis: { calories: 400, protein: 30, carbs: 50, fat: 8, fiber: 7 },
    micronutrientsPerBasis: {},
    defaultServings: 1,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe('Task 4: sync durability, transactional LWW, chunked delta, and ACID replace staging', () => {
  beforeEach(async () => {
    resetServerDbForTests();
    await db.delete();
    await db.open();
    localStorage.clear();
    setCloudSyncEnabledForTests(true);
  });

  afterEach(() => {
    setCloudSyncEnabledForTests(false);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('enforces updatedAt LWW on foodLogs and customRecipes during transactional merge', async () => {
    await syncCentralTables(
      {
        foodLogs: [makeFoodLog({ id: 'log-1', name: 'Newer Server Meal', createdAt: 1000, updatedAt: 2000 })],
        customRecipes: [makeRecipe({ id: 'rec-1', name: 'Newer Server Recipe', createdAt: 1000, updatedAt: 2000 })],
      },
      'merge'
    );

    // Older incoming edit must NOT overwrite newer server record
    const afterStale = await syncCentralTables(
      {
        foodLogs: [makeFoodLog({ id: 'log-1', name: 'Stale Client Meal', createdAt: 1000, updatedAt: 1500 })],
        customRecipes: [makeRecipe({ id: 'rec-1', name: 'Stale Client Recipe', createdAt: 1000, updatedAt: 1500 })],
      },
      'merge'
    );
    expect(afterStale.tables.foodLogs[0]?.name).toBe('Newer Server Meal');
    expect(afterStale.tables.customRecipes[0]?.name).toBe('Newer Server Recipe');

    // Newer incoming edit MUST win
    const afterNewer = await syncCentralTables(
      {
        foodLogs: [makeFoodLog({ id: 'log-1', name: 'Newest Client Meal', createdAt: 1000, updatedAt: 3000 })],
        customRecipes: [makeRecipe({ id: 'rec-1', name: 'Newest Client Recipe', createdAt: 1000, updatedAt: 3000 })],
      },
      'merge'
    );
    expect(afterNewer.tables.foodLogs[0]?.name).toBe('Newest Client Meal');
    expect(afterNewer.tables.customRecipes[0]?.name).toBe('Newest Client Recipe');
  });

  it('keeps live tables completely untouched if multi-chunk replace drops mid-flight, then swaps atomically on final chunk', async () => {
    await syncCentralTables(
      {
        foodLogs: [
          makeFoodLog({ id: 'live-1', name: 'Original 1', createdAt: 1000, updatedAt: 1000 }),
          makeFoodLog({ id: 'live-2', name: 'Original 2', createdAt: 1000, updatedAt: 1000 }),
        ],
      },
      'replace'
    );

    // Chunk 0 of 2 arrives and client disconnects before chunk 1
    const part1 = await applySyncChunk({
      mode: 'replace',
      replaceSessionId: 'session-atomic-1',
      chunkIndex: 0,
      totalChunks: 2,
      tables: {
        foodLogs: [makeFoodLog({ id: 'new-1', name: 'Restored 1', createdAt: 2000, updatedAt: 2000 })],
      },
    });
    expect(part1.committed).toBe(false);

    // Live DB must STILL have the original 2 rows intact!
    const liveMidFlight = await getAllCentralTables();
    expect(liveMidFlight.tables.foodLogs.map((r) => r.id).sort()).toEqual(['live-1', 'live-2']);

    // Final chunk arrives -> atomic swap commits both staged chunks
    const part2 = await applySyncChunk({
      mode: 'replace',
      replaceSessionId: 'session-atomic-1',
      chunkIndex: 1,
      totalChunks: 2,
      tables: {
        foodLogs: [makeFoodLog({ id: 'new-2', name: 'Restored 2', createdAt: 2100, updatedAt: 2100 })],
      },
    });
    expect(part2.committed).toBe(true);
    expect(part2.tables.foodLogs.map((r) => r.id).sort()).toEqual(['new-1', 'new-2']);
  });

  it('client pull hydration merges without wiping newer concurrent local edits', async () => {
    // Seed local Dexie with a newer local edit and mark already migrated so sync uses GET pull
    await db.foodLogs.put(
      makeFoodLog({ id: 'log-concurrent', name: 'Fresh Local Edit', createdAt: 1000, updatedAt: 5000 })
    );
    localStorage.setItem('opencalory_central_migrated_v1', '1');
    localStorage.removeItem('opencalory_dirty_sync');

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          configured: true,
          mode: 'local-sqlite',
          label: 'Local SQLite',
          serverTime: 6000,
          incremental: false,
          tables: {
            foodLogs: [
              makeFoodLog({ id: 'log-concurrent', name: 'Stale Server Copy', createdAt: 1000, updatedAt: 1000 }),
              makeFoodLog({ id: 'log-remote', name: 'From Other Device', createdAt: 4000, updatedAt: 4000 }),
            ],
            foodsCache: [],
            customRecipes: [],
            userGoals: [],
            weightLogs: [],
            pinnedFoods: [],
            tombstones: [],
          },
          counts: { foodLogs: 2, foodsCache: 0, customRecipes: 0, userGoals: 0, weightLogs: 0, pinnedFoods: 0, tombstones: 0 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await syncWithCentralDb(db);

    const localConcurrent = await db.foodLogs.get('log-concurrent');
    const localRemote = await db.foodLogs.get('log-remote');
    expect(localConcurrent?.name).toBe('Fresh Local Edit');
    expect(localConcurrent?.updatedAt).toBe(5000);
    expect(localRemote?.name).toBe('From Other Device');
  });

  it('partitionTablesIntoChunks keeps every chunk within byte and row budgets', () => {
    const logs = Array.from({ length: 850 }, (_, idx) =>
      makeFoodLog({ id: `log-${idx}`, name: `Meal Entry Number ${idx}`, createdAt: 1000 + idx, updatedAt: 1000 + idx })
    );
    const chunks = partitionTablesIntoChunks({ foodLogs: logs }, 40_000, 300);
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    let totalCount = 0;
    for (const chunk of chunks) {
      const rows = Object.values(chunk).reduce((acc, arr) => acc + arr.length, 0);
      expect(rows).toBeLessThanOrEqual(300);
      expect(Buffer.byteLength(JSON.stringify(chunk), 'utf8')).toBeLessThanOrEqual(40_000);
      totalCount += rows;
    }
    expect(totalCount).toBe(850);
  });

  it('getCentralTablesSince returns only rows updated at or after sinceMs', async () => {
    await syncCentralTables(
      {
        foodLogs: [
          makeFoodLog({ id: 'old-log', createdAt: 1000, updatedAt: 1000 }),
          makeFoodLog({ id: 'new-log', createdAt: 1000, updatedAt: 5000 }),
        ],
      },
      'replace'
    );

    const delta = await getCentralTablesSince(4000);
    expect(delta.incremental).toBe(true);
    expect(delta.tables.foodLogs.map((r) => r.id)).toEqual(['new-log']);
  });
});
