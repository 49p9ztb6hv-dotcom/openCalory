import Dexie, { type Table } from 'dexie';
import type {
  FoodItem,
  FoodLogEntry,
  CustomRecipe,
  UserGoals,
  WeightLogEntry,
  PinnedFood,
  SyncTombstone,
  TrainingDaySummary,
} from '@/types/nutrition';
import { createCentralSyncMiddleware, isHydratingCentralDb } from './cloud-sync';

export type StorageHealthIssueKind = 'blocked' | 'version' | 'quota' | 'closed' | 'unknown';

export interface StorageHealthIssue {
  kind: StorageHealthIssueKind;
  message: string;
  timestamp: number;
}

const storageIssueListeners = new Set<() => void>();
let currentStorageIssue: StorageHealthIssue | null = null;

export function classifyStorageError(err: unknown): StorageHealthIssueKind {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name ?? '')
      : '';
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : '';
  if (/QuotaExceededError|quota|disk full/i.test(`${name} ${msg}`)) return 'quota';
  if (/VersionError|version/i.test(`${name} ${msg}`)) return 'version';
  if (/DatabaseClosedError|InvalidStateError|closed/i.test(`${name} ${msg}`)) return 'closed';
  if (/blocked/i.test(`${name} ${msg}`)) return 'blocked';
  return 'unknown';
}

export function reportStorageHealthIssue(kind: StorageHealthIssueKind, message: string): void {
  currentStorageIssue = { kind, message, timestamp: Date.now() };
  for (const listener of storageIssueListeners) listener();
}

export function clearStorageHealthIssue(): void {
  if (!currentStorageIssue) return;
  currentStorageIssue = null;
  for (const listener of storageIssueListeners) listener();
}

export function getStorageHealthIssue(): StorageHealthIssue | null {
  return currentStorageIssue;
}

export function subscribeStorageHealth(listener: () => void): () => void {
  storageIssueListeners.add(listener);
  return () => {
    storageIssueListeners.delete(listener);
  };
}

export class OpenCaloryDB extends Dexie {
  foodLogs!: Table<FoodLogEntry, string>;
  foodsCache!: Table<FoodItem, string>;
  customRecipes!: Table<CustomRecipe, string>;
  userGoals!: Table<UserGoals, string>;
  weightLogs!: Table<WeightLogEntry, string>;
  pinnedFoods!: Table<PinnedFood, string>;
  tombstones!: Table<SyncTombstone, string>;
  trainingDays!: Table<TrainingDaySummary, string>;

  constructor(dbName = 'openCaloryDB') {
    super(dbName);
    this.version(1).stores({
      foodLogs: 'id, date, mealSlot, foodId, createdAt',
      foodsCache: 'id, barcode, source, name, updatedAt',
      customRecipes: 'id, name, createdAt',
      userGoals: 'id, updatedAt',
    });
    this.version(2).stores({
      weightLogs: 'id, date, createdAt, updatedAt',
      pinnedFoods: 'id, kind, pinnedAt',
      tombstones: 'id, tableName, deletedAt',
    });
    this.version(3).stores({
      trainingDays: 'id, date, updatedAt',
    });
    this.version(4)
      .stores({
        foodLogs: 'id, date, mealSlot, foodId, createdAt, updatedAt',
        customRecipes: 'id, name, createdAt, updatedAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('foodLogs')
          .toCollection()
          .modify((row: { createdAt?: number; updatedAt?: number }) => {
            if (typeof row.updatedAt !== 'number') {
              row.updatedAt = typeof row.createdAt === 'number' ? row.createdAt : Date.now();
            }
          });
        await tx
          .table('customRecipes')
          .toCollection()
          .modify((row: { createdAt?: number; updatedAt?: number }) => {
            if (typeof row.updatedAt !== 'number') {
              row.updatedAt = typeof row.createdAt === 'number' ? row.createdAt : Date.now();
            }
          });
      });

    this.foodLogs.hook('creating', (_primKey, obj) => {
      if (!isHydratingCentralDb() && typeof obj.updatedAt !== 'number') {
        obj.updatedAt = typeof obj.createdAt === 'number' ? obj.createdAt : Date.now();
      }
    });
    this.foodLogs.hook('updating', (mods) => {
      if (!isHydratingCentralDb() && !('updatedAt' in mods)) {
        return { updatedAt: Date.now() };
      }
      return undefined;
    });
    this.customRecipes.hook('creating', (_primKey, obj) => {
      if (!isHydratingCentralDb() && typeof obj.updatedAt !== 'number') {
        obj.updatedAt = typeof obj.createdAt === 'number' ? obj.createdAt : Date.now();
      }
    });
    this.customRecipes.hook('updating', (mods) => {
      if (!isHydratingCentralDb() && !('updatedAt' in mods)) {
        return { updatedAt: Date.now() };
      }
      return undefined;
    });

    this.use(createCentralSyncMiddleware(() => this));

    this.on('blocked', () => {
      reportStorageHealthIssue(
        'blocked',
        'Another openCalory tab is upgrading the local database. Close other tabs or reload.'
      );
    });
    this.on('versionchange', () => {
      this.close();
      reportStorageHealthIssue(
        'version',
        'Local database schema updated in another tab. Reload to continue safely.'
      );
    });
  }
}

export const generateId = (): string => crypto.randomUUID();

export const db = new OpenCaloryDB();
