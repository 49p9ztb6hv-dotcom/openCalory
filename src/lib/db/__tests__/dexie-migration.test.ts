import { describe, it, expect, afterEach } from 'vitest';
import Dexie from 'dexie';
import { OpenCaloryDB } from '../opencalory-db';

describe('Dexie v1 -> v4 schema migration', () => {
  const createdNames: string[] = [];

  afterEach(async () => {
    for (const name of createdNames.splice(0)) {
      await Dexie.delete(name).catch(() => undefined);
    }
  });

  it('preserves v1 foodLogs, foodsCache, customRecipes, and userGoals while backfilling updatedAt in v4', async () => {
    const dbName = `openCaloryMigrationTest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    createdNames.push(dbName);

    // 1. Seed a genuine v1 database using the original v1 store definitions
    const legacyV1 = new Dexie(dbName);
    legacyV1.version(1).stores({
      foodLogs: 'id, date, mealSlot, foodId, createdAt',
      foodsCache: 'id, barcode, source, name, updatedAt',
      customRecipes: 'id, name, createdAt',
      userGoals: 'id, updatedAt',
    });
    await legacyV1.open();

    const createdLogTs = 1_700_000_000_000;
    const createdRecipeTs = 1_700_000_100_000;

    await legacyV1.table('foodLogs').put({
      id: 'log-v1-1',
      date: '2026-01-15',
      mealSlot: 'breakfast',
      foodId: 'staple:oats',
      name: 'Rolled Oats',
      source: 'staple',
      amount: 80,
      unit: 'g',
      nutritionSnapshot: { calories: 304, protein: 10.4, carbs: 54.4, fat: 5.2, fiber: 8.4, micros: {} },
      createdAt: createdLogTs,
    });

    await legacyV1.table('customRecipes').put({
      id: 'recipe-v1-1',
      name: 'Overnight Oats',
      servings: 2,
      basis: 'perServing',
      ingredients: [],
      nutritionPerServing: { calories: 420, protein: 28, carbs: 52, fat: 10, fiber: 9 },
      createdAt: createdRecipeTs,
    });

    await legacyV1.table('foodsCache').put({
      id: 'custom_food:v1-1',
      source: 'custom_food',
      name: 'House Granola',
      basis: 'per100g',
      servingSize: 100,
      servingUnit: 'g',
      nutrientsPerBasis: { calories: 450, protein: 12, carbs: 60, fat: 18, fiber: 8 },
      updatedAt: 1_700_000_200_000,
    });

    await legacyV1.table('userGoals').put({
      id: 'active',
      dailyCalories: 2250,
      proteinG: 165,
      carbsG: 230,
      fatG: 72,
      fiberG: 32,
      micronutrientTargets: {},
      mealSlots: [],
      updatedAt: 1_700_000_300_000,
    });

    legacyV1.close();

    // 2. Reopen using current OpenCaloryDB (v4) to execute v1 -> v2 -> v3 -> v4 upgrade
    const upgraded = new OpenCaloryDB(dbName);
    await upgraded.open();
    try {
      expect(upgraded.verno).toBe(4);

      const migratedLog = await upgraded.foodLogs.get('log-v1-1');
      expect(migratedLog).toBeDefined();
      expect(migratedLog?.name).toBe('Rolled Oats');
      expect(migratedLog?.updatedAt).toBe(createdLogTs);

      const migratedRecipe = await upgraded.customRecipes.get('recipe-v1-1');
      expect(migratedRecipe).toBeDefined();
      expect(migratedRecipe?.name).toBe('Overnight Oats');
      expect(migratedRecipe?.updatedAt).toBe(createdRecipeTs);

      const migratedFood = await upgraded.foodsCache.get('custom_food:v1-1');
      expect(migratedFood?.name).toBe('House Granola');

      const migratedGoals = await upgraded.userGoals.get('active');
      expect(migratedGoals?.dailyCalories).toBe(2250);

      // Verify v4 indexed queries and v2/v3 tables operate cleanly after migration
      const queriedByUpdatedAt = await upgraded.foodLogs.where('updatedAt').aboveOrEqual(createdLogTs).toArray();
      expect(queriedByUpdatedAt.map((r) => r.id)).toEqual(['log-v1-1']);

      await upgraded.trainingDays.put({
        id: '2026-01-15',
        date: '2026-01-15',
        sessionCount: 1,
        durationSec: 2700,
        workingSets: 14,
        volumeKg: 6500,
        primaryMuscles: ['chest', 'triceps'],
        sessionNames: ['Upper A'],
        updatedAt: Date.now(),
      });
      expect((await upgraded.trainingDays.get('2026-01-15'))?.sessionCount).toBe(1);
    } finally {
      upgraded.close();
    }
  });
});
