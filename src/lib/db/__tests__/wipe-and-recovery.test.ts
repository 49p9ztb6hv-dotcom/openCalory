import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, classifyStorageError } from '@/lib/db/opencalory-db';
import {
  exportBackupJson,
  getLastBackupTimestamp,
  importBackupJson,
  isBackupReminderDue,
  MAX_BACKUP_BYTES,
  previewBackupImport,
} from '@/lib/db/backup';
import { escapeCsvCell } from '@/lib/db/csv-export';
import { wipeAllDeviceData } from '@/lib/db/wipe-data';
import {
  flushPendingMutationsForTests,
  setCloudSyncEnabledForTests,
} from '@/lib/db/cloud-sync';
import type { FoodLogEntry } from '@/types/nutrition';

function makeLog(overrides: Partial<FoodLogEntry> & { id: string }): FoodLogEntry {
  return {
    date: '2026-12-29',
    mealSlot: 'lunch',
    foodId: 'food-1',
    name: 'Oatmeal',
    source: 'staple',
    amount: 100,
    unit: 'g',
    nutritionSnapshot: { calories: 350, protein: 12, carbs: 60, fat: 6, fiber: 8, micros: {} },
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe('Task 10: Dexie recovery, backup LWW preview, CSV whitespace injection, and DSR wipe', () => {
  beforeEach(async () => {
    setCloudSyncEnabledForTests(false);
    await db.delete();
    await db.open();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('rejects negative macros/calories and backups exceeding MAX_BACKUP_BYTES', async () => {
    const badMacroBackup = JSON.stringify({
      version: 2,
      exportedAt: Date.now(),
      tables: {
        foodLogs: [
          makeLog({
            id: 'neg-1',
            nutritionSnapshot: { calories: -500, protein: 10, carbs: 10, fat: 5, fiber: 0, micros: {} },
          }),
        ],
        foodsCache: [],
        customRecipes: [],
        userGoals: [],
        weightLogs: [],
        pinnedFoods: [],
      },
    });
    await expect(importBackupJson(badMacroBackup, 'merge')).rejects.toThrow();

    const oversized = ' '.repeat(MAX_BACKUP_BYTES + 1024);
    await expect(importBackupJson(oversized, 'merge')).rejects.toThrow(/size|large|MB/i);
  });

  it('merge mode compares updatedAt and skips older backup records while reporting accurate preview counts', async () => {
    await db.foodLogs.put(
      makeLog({
        id: 'log-1',
        name: 'Newer Local Meal',
        createdAt: 1000,
        updatedAt: 5000,
        nutritionSnapshot: { calories: 600, protein: 40, carbs: 50, fat: 20, fiber: 5, micros: {} },
      })
    );

    const backup = JSON.stringify({
      version: 2,
      exportedAt: 2000,
      tables: {
        foodLogs: [
          makeLog({
            id: 'log-1',
            name: 'Older Backup Meal',
            createdAt: 1000,
            updatedAt: 2000,
            nutritionSnapshot: { calories: 300, protein: 20, carbs: 20, fat: 10, fiber: 2, micros: {} },
          }),
          makeLog({ id: 'log-2', name: 'Brand New From Backup', createdAt: 2000, updatedAt: 2000 }),
        ],
        foodsCache: [],
        customRecipes: [],
        userGoals: [],
        weightLogs: [],
        pinnedFoods: [],
      },
    });

    const preview = await previewBackupImport(backup, 'merge');
    expect(preview.foodLogs).toMatchObject({ added: 1, updated: 0, skippedOlder: 1 });

    await importBackupJson(backup, 'merge');
    const kept = await db.foodLogs.get('log-1');
    const added = await db.foodLogs.get('log-2');
    expect(kept?.name).toBe('Newer Local Meal');
    expect(kept?.nutritionSnapshot.calories).toBe(600);
    expect(added?.name).toBe('Brand New From Backup');
  });

  it('tracks lastBackupTimestamp on export and triggers 30-day backup reminder', async () => {
    expect(getLastBackupTimestamp()).toBeNull();
    await exportBackupJson();
    const ts = getLastBackupTimestamp();
    expect(typeof ts).toBe('number');
    expect(isBackupReminderDue((ts ?? 0) + 10 * 86_400_000)).toBe(false);
    expect(isBackupReminderDue((ts ?? 0) + 31 * 86_400_000)).toBe(true);
  });

  it('neutralizes CSV formula characters preceded by whitespace ("  =SUM(A1)")', () => {
    expect(escapeCsvCell('  =SUM(A1)')).toBe('"\'  =SUM(A1)"');
    expect(escapeCsvCell('\t+CMD()')).toBe('"\'\t+CMD()"');
    expect(escapeCsvCell(' -1+1')).toBe('"\' -1+1"');
  });

  it('classifies VersionError and QuotaExceededError cleanly', () => {
    const quota = Object.assign(new Error('Storage full'), { name: 'QuotaExceededError' });
    expect(classifyStorageError(quota)).toBe('quota');
    const version = Object.assign(new Error('Lower version'), { name: 'VersionError' });
    expect(classifyStorageError(version)).toBe('version');
  });

  it('wipeAllDeviceData clears all 8 Dexie tables and opencalory_* localStorage keys', async () => {
    await db.foodLogs.put(makeLog({ id: 'wipe-1' }));
    localStorage.setItem('opencalory_dirty_sync', '1');
    localStorage.setItem('opencalory_last_backup_at', '12345');
    localStorage.setItem('unrelated_key', 'keep');

    const result = await wipeAllDeviceData({ includeServer: false });
    expect(result.localCleared).toBe(true);
    expect(await db.foodLogs.count()).toBe(0);
    expect(localStorage.getItem('opencalory_dirty_sync')).toBeNull();
    expect(localStorage.getItem('opencalory_last_backup_at')).toBeNull();
    expect(localStorage.getItem('unrelated_key')).toBe('keep');
  });

  it('does NOT send central DB clear mutations when includeServer is false, even with cloud sync enabled', async () => {
    await db.foodLogs.put(makeLog({ id: 'keep-on-server-1' }));
    setCloudSyncEnabledForTests(true);

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, configured: true, mode: 'sqlite', label: 'SQLite', counts: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const localOnlyResult = await wipeAllDeviceData({ includeServer: false });
    await flushPendingMutationsForTests();

    expect(localOnlyResult.localCleared).toBe(true);
    expect(localOnlyResult.serverCleared).toBe(false);
    expect(await db.foodLogs.count()).toBe(0);

    const syncCalls = fetchMock.mock.calls.filter(
      ([url]) => typeof url === 'string' && url.includes('/api/db/sync')
    );
    expect(syncCalls).toHaveLength(0);

    // When includeServer is explicitly true, send a replace sync
    fetchMock.mockClear();
    const withServerResult = await wipeAllDeviceData({ includeServer: true });
    await flushPendingMutationsForTests();

    expect(withServerResult.serverCleared).toBe(true);
    const replaceCalls = fetchMock.mock.calls.filter(
      ([url]) => typeof url === 'string' && url.includes('/api/db/sync')
    );
    expect(replaceCalls).toHaveLength(1);
    const init = replaceCalls[0]?.[1] as { body?: string } | undefined;
    expect(JSON.parse(init?.body ?? '{}')).toMatchObject({
      action: 'sync',
      mode: 'replace',
    });
  });
});
