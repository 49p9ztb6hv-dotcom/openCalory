import { z } from 'zod';
import { db } from './opencalory-db';
import { isCloudSyncEnabled, syncWithCentralDb } from './cloud-sync';
import type { CustomRecipe, FoodItem, FoodLogEntry, PinnedFood, UserGoals, WeightLogEntry } from '@/types/nutrition';

export const MAX_BACKUP_BYTES = 26_214_400; // 25 MB
const LAST_BACKUP_STORAGE_KEY = 'opencalory_last_backup_at';
const BACKUP_REMINDER_INTERVAL_MS = 30 * 86_400_000; // 30 days

const nonNegativeFinite = z.number().finite().min(0);

export const MacroNutrientsSchema = z.object({
  calories: nonNegativeFinite,
  protein: nonNegativeFinite,
  carbs: nonNegativeFinite,
  fat: nonNegativeFinite,
  fiber: nonNegativeFinite,
});
export const MicronutrientsSchema = z.record(z.string(), nonNegativeFinite.optional()).default({});

const FOOD_ITEM_SOURCES = ['staple', 'usda', 'off', 'catalog', 'fatsecret', 'edamam', 'nutritionix', 'custom_barcode', 'custom_food'] as const;
export const FoodSourceSchema = z.enum([...FOOD_ITEM_SOURCES, 'ai_scan', 'quick_add', 'recipe']);

export const FoodLogEntrySchema = z.object({
  id: z.string(), date: z.string(), mealSlot: z.string().optional(), foodId: z.string(),
  name: z.string(), source: FoodSourceSchema, amount: z.number(), unit: z.string(),
  nutritionSnapshot: MacroNutrientsSchema.extend({ micros: MicronutrientsSchema }),
  note: z.string().optional(), createdAt: z.number(), updatedAt: z.number().optional(),
});

export const FoodServingOptionSchema = z.object({
  id: z.string(), label: z.string(), unit: z.string(), grams: z.number(), defaultAmount: z.number().optional(),
});

export const FoodItemSchema = z.object({
  id: z.string(), barcode: z.string().nullable().optional(), source: z.enum(FOOD_ITEM_SOURCES),
  accuracyTier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
  category: z.string().optional(), aliases: z.array(z.string()).optional(),
  name: z.string(), brand: z.string().optional(), region: z.string().optional(),
  basis: z.enum(['per100g', 'per100ml', 'perServing']), servingSize: z.number(), servingUnit: z.string(),
  servingWeightGrams: z.number().optional(), servingOptions: z.array(FoodServingOptionSchema).optional(),
  nutrientsPerBasis: MacroNutrientsSchema, micronutrientsPerBasis: MicronutrientsSchema, updatedAt: z.number(),
});

export const CustomRecipeIngredientSchema = z.object({
  foodId: z.string(), name: z.string(), amount: z.number(), unit: z.string(),
  nutritionSnapshot: MacroNutrientsSchema.extend({ micros: MicronutrientsSchema }),
  gramWeight: z.number().optional(), gramsPerUnit: z.number().optional(), servingSize: z.number().optional(),
  baseBasis: z.enum(['per100g', 'per100ml', 'perServing']).optional(),
  baseNutrients: MacroNutrientsSchema.optional(), baseMicros: MicronutrientsSchema.optional(),
});

export const CustomRecipeSchema = z.object({
  id: z.string(), name: z.string(), ingredients: z.array(CustomRecipeIngredientSchema),
  basis: z.enum(['per100g', 'perServing']), totalGrams: z.number(),
  cookedWeightGrams: z.number().nullable().optional(),
  nutrientsPerBasis: MacroNutrientsSchema, micronutrientsPerBasis: MicronutrientsSchema,
  defaultServings: z.number(), createdAt: z.number(), updatedAt: z.number().optional(),
});

export const MealSlotConfigSchema = z.object({ id: z.string(), name: z.string(), weightPct: z.number() });
export const DailyMacroTargetsSchema = z.object({
  calories: z.number(), proteinG: z.number(), carbsG: z.number(), fatG: z.number(), fiberG: z.number(),
});
export const WeeklyScheduleSchema = z.object({
  mon: DailyMacroTargetsSchema, tue: DailyMacroTargetsSchema, wed: DailyMacroTargetsSchema,
  thu: DailyMacroTargetsSchema, fri: DailyMacroTargetsSchema, sat: DailyMacroTargetsSchema, sun: DailyMacroTargetsSchema,
});
export const UserProfileSchema = z.object({
  sex: z.enum(['male', 'female']), age: z.number(), weightKg: z.number(), heightCm: z.number(),
  activityMultiplier: z.number(), goalDeltaKcal: z.number(), proteinPerKg: z.number(),
  dietaryPreferences: z.array(z.string()).optional(), allergies: z.array(z.string()).optional(), dietaryNote: z.string().optional(),
});
export const UserGoalsSchema = z.object({
  id: z.string(), dailyCalories: z.number(), proteinG: z.number(), carbsG: z.number(), fatG: z.number(), fiberG: z.number(),
  micronutrientTargets: z.record(z.string(), z.number().optional()).default({}),
  mealSlots: z.array(MealSlotConfigSchema).optional(), targetMode: z.enum(['calculator', 'custom']).optional(),
  goalDeltaKcal: z.number().optional(), weeklyCyclingEnabled: z.boolean().optional(),
  weeklySchedule: WeeklyScheduleSchema.optional(),
  trainingDayCyclingEnabled: z.boolean().optional(),
  trainingDayTargets: DailyMacroTargetsSchema.optional(),
  weightUnit: z.enum(['kg', 'lb']).optional(),
  unitSystem: z.enum(['metric', 'imperial']).optional(),
  energyUnit: z.enum(['kcal', 'kJ']).optional(), onboardingCompletedAt: z.number().optional(),
  onboardingDismissedAt: z.number().optional(), lastCheckInAt: z.number().optional(),
  lastCheckInDismissedAt: z.number().optional(), profile: UserProfileSchema.optional(), updatedAt: z.number(),
});
export const WeightLogEntrySchema = z.object({
  id: z.string(), date: z.string(), weightKg: z.number().finite().positive(), note: z.string().optional(),
  source: z.enum(['manual', 'apple_health', 'openlyft']), recordedAt: z.string(), createdAt: z.number(), updatedAt: z.number(),
});
export const TrainingDaySummarySchema = z.object({
  id: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sessionCount: z.number().int().min(0),
  durationSec: z.number().int().min(0),
  workingSets: z.number().int().min(0),
  volumeKg: z.number().min(0),
  primaryMuscles: z.array(z.string()).default([]),
  sessionNames: z.array(z.string()).default([]),
  updatedAt: z.number().int().nonnegative(),
});
export const PinnedFoodSchema = z.object({
  id: z.string(), kind: z.enum(['food', 'recipe']), refId: z.string(), pinnedAt: z.number(),
});
export const SyncTableNameSchema = z.enum(['foodLogs', 'foodsCache', 'customRecipes', 'userGoals', 'weightLogs', 'pinnedFoods']);
export const SyncTombstoneSchema = z.object({
  id: z.string(), tableName: SyncTableNameSchema, recordId: z.string(), deletedAt: z.number(),
});

const V1_TABLES = {
  foodLogs: z.array(FoodLogEntrySchema).default([]),
  foodsCache: z.array(FoodItemSchema).default([]),
  customRecipes: z.array(CustomRecipeSchema).default([]),
  userGoals: z.array(UserGoalsSchema).default([]),
};
const V2_TABLES = {
  ...V1_TABLES,
  weightLogs: z.array(WeightLogEntrySchema).default([]),
  pinnedFoods: z.array(PinnedFoodSchema).default([]),
};

export const CentralTablesSyncSchema = z.object({
  ...V2_TABLES,
  tombstones: z.array(SyncTombstoneSchema).default([]),
  trainingDays: z.array(TrainingDaySummarySchema).optional(),
});
export const OpenCaloryBackupV1Schema = z.object({ version: z.literal(1), exportedAt: z.number(), tables: z.object(V1_TABLES) });
export const OpenCaloryBackupV2Schema = z.object({ version: z.literal(2), exportedAt: z.number(), tables: z.object(V2_TABLES) });
export const OpenCaloryBackupSchema = z.discriminatedUnion('version', [OpenCaloryBackupV1Schema, OpenCaloryBackupV2Schema]);

export type OpenCaloryBackup = z.infer<typeof OpenCaloryBackupSchema>;
export type OpenCaloryBackupV2 = z.infer<typeof OpenCaloryBackupV2Schema>;

export interface ImportBackupResult {
  importedCounts: {
    foodLogs: number; foodsCache: number; customRecipes: number;
    userGoals: number; weightLogs: number; pinnedFoods: number; [key: string]: number;
  };
  syncPending?: boolean;
}

export interface TableImportPreview {
  incoming: number;
  added: number;
  updated: number;
  skippedOlder: number;
}

export interface BackupImportPreview {
  version: 1 | 2;
  exportedAt: number;
  mode: 'merge' | 'replace';
  foodLogs: TableImportPreview;
  foodsCache: TableImportPreview;
  customRecipes: TableImportPreview;
  userGoals: TableImportPreview;
  weightLogs: TableImportPreview;
  pinnedFoods: TableImportPreview;
}

function getBackupRowTimestamp(row: {
  updatedAt?: number;
  createdAt?: number;
  pinnedAt?: number;
}): number {
  return Math.max(row.updatedAt ?? 0, row.createdAt ?? 0, row.pinnedAt ?? 0);
}

function measureStringBytes(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length * 2;
}

function parseAndValidateBackup(rawJson: string): OpenCaloryBackup {
  if (typeof rawJson === 'string' && measureStringBytes(rawJson) > MAX_BACKUP_BYTES) {
    throw new Error('Backup file exceeds the 25 MB maximum size limit.');
  }
  let parsed: unknown;
  try {
    parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
  } catch (err) {
    throw new Error(`Failed to parse backup JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  return OpenCaloryBackupSchema.parse(parsed);
}

export function recordBackupExportTimestamp(nowMs = Date.now()): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LAST_BACKUP_STORAGE_KEY, String(nowMs));
    }
  } catch {
    // ignore storage errors
  }
}

export function getLastBackupTimestamp(): number | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LAST_BACKUP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function isBackupReminderDue(nowMs = Date.now()): boolean {
  const last = getLastBackupTimestamp();
  if (last === null) return false;
  return nowMs - last >= BACKUP_REMINDER_INTERVAL_MS;
}

export async function exportBackupJson(): Promise<string> {
  const [foodLogs, foodsCache, customRecipes, userGoals, weightLogs, pinnedFoods] = await Promise.all([
    db.foodLogs.toArray(), db.foodsCache.toArray(), db.customRecipes.toArray(),
    db.userGoals.toArray(), db.weightLogs.toArray(), db.pinnedFoods.toArray(),
  ]);
  const exportedAt = Date.now();
  recordBackupExportTimestamp(exportedAt);
  return JSON.stringify({
    version: 2, exportedAt,
    tables: { foodLogs, foodsCache, customRecipes, userGoals, weightLogs, pinnedFoods },
  } satisfies OpenCaloryBackupV2, null, 2);
}

async function computeTableMergePreview<
  T extends { id: string; updatedAt?: number; createdAt?: number; pinnedAt?: number },
>(
  incoming: T[],
  existingList: T[],
  mode: 'merge' | 'replace',
  strictGreater = false
): Promise<TableImportPreview> {
  if (mode === 'replace') {
    return { incoming: incoming.length, added: incoming.length, updated: 0, skippedOlder: 0 };
  }
  const byId = new Map(existingList.map((r) => [r.id, r]));
  let added = 0;
  let updated = 0;
  let skippedOlder = 0;
  for (const row of incoming) {
    const existing = byId.get(row.id);
    if (!existing) {
      added += 1;
      continue;
    }
    const incTs = getBackupRowTimestamp(row);
    const curTs = getBackupRowTimestamp(existing);
    const shouldWrite = strictGreater ? incTs > curTs : incTs >= curTs;
    if (shouldWrite) updated += 1;
    else skippedOlder += 1;
  }
  return { incoming: incoming.length, added, updated, skippedOlder };
}

export async function previewBackupImport(
  rawJson: string,
  mode: 'replace' | 'merge'
): Promise<BackupImportPreview> {
  const validated = parseAndValidateBackup(rawJson);
  const { foodLogs, foodsCache, customRecipes, userGoals } = validated.tables;
  const weightLogs = validated.version === 2 ? validated.tables.weightLogs : [];
  const pinnedFoods = validated.version === 2 ? validated.tables.pinnedFoods : [];

  const [exLogs, exFoods, exRecipes, exGoals, exWeights, exPins] = await Promise.all([
    db.foodLogs.toArray(),
    db.foodsCache.toArray(),
    db.customRecipes.toArray(),
    db.userGoals.toArray(),
    db.weightLogs.toArray(),
    db.pinnedFoods.toArray(),
  ]);

  return {
    version: validated.version,
    exportedAt: validated.exportedAt,
    mode,
    foodLogs: await computeTableMergePreview(foodLogs, exLogs, mode),
    foodsCache: await computeTableMergePreview(foodsCache, exFoods, mode),
    customRecipes: await computeTableMergePreview(customRecipes, exRecipes, mode),
    userGoals: await computeTableMergePreview(userGoals, exGoals, mode, true),
    weightLogs: await computeTableMergePreview(weightLogs, exWeights, mode, true),
    pinnedFoods: await computeTableMergePreview(pinnedFoods, exPins, mode),
  };
}

export async function importBackupJson(rawJson: string, mode: 'replace' | 'merge'): Promise<ImportBackupResult> {
  const validated = parseAndValidateBackup(rawJson);
  const { foodLogs, foodsCache, customRecipes, userGoals } = validated.tables;
  const weightLogs = validated.version === 2 ? validated.tables.weightLogs : [];
  const pinnedFoods = validated.version === 2 ? validated.tables.pinnedFoods : [];
  const importedCounts = { foodLogs: 0, foodsCache: 0, customRecipes: 0, userGoals: 0, weightLogs: 0, pinnedFoods: 0 };

  const allTables = [db.foodLogs, db.foodsCache, db.customRecipes, db.userGoals, db.weightLogs, db.pinnedFoods, db.tombstones];
  await db.transaction('rw', allTables, async () => {
    if (mode === 'replace') {
      await Promise.all(allTables.map((t) => t.clear()));
      if (foodLogs.length) await db.foodLogs.bulkPut(foodLogs as FoodLogEntry[]);
      if (foodsCache.length) await db.foodsCache.bulkPut(foodsCache as FoodItem[]);
      if (customRecipes.length) await db.customRecipes.bulkPut(customRecipes as CustomRecipe[]);
      if (userGoals.length) await db.userGoals.bulkPut(userGoals as UserGoals[]);
      if (weightLogs.length) await db.weightLogs.bulkPut(weightLogs as WeightLogEntry[]);
      if (pinnedFoods.length) await db.pinnedFoods.bulkPut(pinnedFoods as PinnedFood[]);
      importedCounts.foodLogs = foodLogs.length;
      importedCounts.foodsCache = foodsCache.length;
      importedCounts.customRecipes = customRecipes.length;
      importedCounts.userGoals = userGoals.length;
      importedCounts.weightLogs = weightLogs.length;
      importedCounts.pinnedFoods = pinnedFoods.length;
    } else {
      for (const row of foodLogs) {
        const existing = await db.foodLogs.get(row.id);
        if (!existing || getBackupRowTimestamp(row) >= getBackupRowTimestamp(existing)) {
          await db.foodLogs.put(row as FoodLogEntry);
          importedCounts.foodLogs++;
        }
      }
      for (const row of foodsCache) {
        const existing = await db.foodsCache.get(row.id);
        if (!existing || getBackupRowTimestamp(row) >= getBackupRowTimestamp(existing)) {
          await db.foodsCache.put(row as FoodItem);
          importedCounts.foodsCache++;
        }
      }
      for (const row of customRecipes) {
        const existing = await db.customRecipes.get(row.id);
        if (!existing || getBackupRowTimestamp(row) >= getBackupRowTimestamp(existing)) {
          await db.customRecipes.put(row as CustomRecipe);
          importedCounts.customRecipes++;
        }
      }
      for (const row of pinnedFoods) {
        const existing = await db.pinnedFoods.get(row.id);
        if (!existing || getBackupRowTimestamp(row) >= getBackupRowTimestamp(existing)) {
          await db.pinnedFoods.put(row as PinnedFood);
          importedCounts.pinnedFoods++;
        }
      }
      for (const g of userGoals) {
        const existing = await db.userGoals.get(g.id);
        if (!existing || g.updatedAt > existing.updatedAt) { await db.userGoals.put(g as UserGoals); importedCounts.userGoals++; }
      }
      for (const w of weightLogs) {
        const existing = await db.weightLogs.get(w.id);
        if (!existing || w.updatedAt > existing.updatedAt) { await db.weightLogs.put(w as WeightLogEntry); importedCounts.weightLogs++; }
      }
    }
  });

  let syncPending = false;
  if (isCloudSyncEnabled()) {
    try { await syncWithCentralDb(db, { forcePushMode: mode }); }
    catch { syncPending = true; }
  }
  return syncPending ? { importedCounts, syncPending } : { importedCounts };
}
