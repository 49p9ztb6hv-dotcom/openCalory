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

export class OpenCaloryDB extends Dexie {
  foodLogs!: Table<FoodLogEntry, string>;
  foodsCache!: Table<FoodItem, string>;
  customRecipes!: Table<CustomRecipe, string>;
  userGoals!: Table<UserGoals, string>;
  weightLogs!: Table<WeightLogEntry, string>;
  pinnedFoods!: Table<PinnedFood, string>;
  tombstones!: Table<SyncTombstone, string>;
  trainingDays!: Table<TrainingDaySummary, string>;

  constructor() {
    super('openCaloryDB');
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
  }
}

export const generateId = (): string => crypto.randomUUID();

export const db = new OpenCaloryDB();
