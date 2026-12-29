import type {
  CustomRecipeIngredient,
  FoodItem,
  MacroNutrients,
  Micronutrients,
  NutritionBasis,
} from '@/types/nutrition';

export const RECIPE_DRAFT_KEY = 'macro_recipe_draft_v1';
export const MANUAL_EMPTY = { name: '', grams: '', calories: '', protein: '', carbs: '', fat: '', fiber: '' };
export type ManualIngredientDraft = typeof MANUAL_EMPTY;

export const MANUAL_MACRO_INPUTS = [
  { key: 'calories', placeholder: 'Calories' },
  { key: 'protein', placeholder: 'Protein' },
  { key: 'carbs', placeholder: 'Carbs' },
  { key: 'fat', placeholder: 'Fat' },
  { key: 'fiber', placeholder: 'Fiber (g)', ariaLabel: 'Fiber (g)', cls: 'col-span-2 sm:col-span-1' },
] as const;

export const PREVIEW_MACROS = [
  { key: 'protein', label: 'Pro', cls: 'text-[var(--macro-protein)]' },
  { key: 'carbs', label: 'Carb', cls: 'text-[var(--macro-carbs)]' },
  { key: 'fat', label: 'Fat', cls: 'text-[var(--macro-fat)]' },
  { key: 'fiber', label: 'Fib', cls: 'text-[var(--macro-fiber)]' },
] as const;

export const SUB_INPUT_CLS =
  'bg-surface-sub rounded-xl px-2.5 py-2 text-base sm:text-xs text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring tabular-nums';

export interface ModalIngredientRow extends CustomRecipeIngredient {
  amountStr?: string;
  baseNutrients: MacroNutrients;
  baseMicros: Micronutrients;
  baseBasis: NutritionBasis;
  servingSize?: number;
  gramsPerUnit: number;
  gramWeight: number;
}

export interface RecipeDraftPayload {
  name: string;
  basis?: 'perServing' | 'per100g';
  servings: number;
  ingredients: ModalIngredientRow[];
  overrideCookedWeight?: boolean;
  cookedWeightInput?: string;
}

export function readRecipeDraft(): Partial<RecipeDraftPayload> | null {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(RECIPE_DRAFT_KEY) : null;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RecipeDraftPayload>;
    return parsed && (typeof parsed.name === 'string' || (Array.isArray(parsed.ingredients) && parsed.ingredients.length > 0))
      ? parsed
      : null;
  } catch {
    return null;
  }
}

export function mapIngredientRows(items: CustomRecipeIngredient[]): ModalIngredientRow[] {
  return (items || []).map((ing) => {
    const unitLower = (ing.unit || '').trim().toLowerCase();
    const isGram = unitLower === 'g' || unitLower === 'ml';
    const gramsPerUnit =
      ing.gramsPerUnit ||
      (isGram ? 1 : ing.servingSize || (typeof ing.gramWeight === 'number' && ing.amount > 0 ? ing.gramWeight / ing.amount : 1));
    const gramWeight = ing.gramWeight ?? gramsPerUnit * ing.amount;
    const baseBasis: NutritionBasis = ing.baseBasis || (isGram ? (unitLower === 'ml' ? 'per100ml' : 'per100g') : 'perServing');
    const baseFactor =
      ing.amount > 0 ? (baseBasis === 'per100g' || baseBasis === 'per100ml' ? 100 / ing.amount : 1 / ing.amount) : 1;

    const baseNutrients: MacroNutrients = ing.baseNutrients
      ? { ...ing.baseNutrients }
      : {
          calories: (ing.nutritionSnapshot.calories || 0) * baseFactor,
          protein: (ing.nutritionSnapshot.protein || 0) * baseFactor,
          carbs: (ing.nutritionSnapshot.carbs || 0) * baseFactor,
          fat: (ing.nutritionSnapshot.fat || 0) * baseFactor,
          fiber: (ing.nutritionSnapshot.fiber || 0) * baseFactor,
        };
    const baseMicros: Micronutrients = ing.baseMicros ? { ...ing.baseMicros } : {};
    if (!ing.baseMicros && ing.nutritionSnapshot.micros) {
      for (const [k, v] of Object.entries(ing.nutritionSnapshot.micros)) {
        if (typeof v === 'number') baseMicros[k] = v * baseFactor;
      }
    }

    return {
      ...ing,
      nutritionSnapshot: { ...ing.nutritionSnapshot, micros: { ...(ing.nutritionSnapshot.micros ?? {}) } },
      amountStr: String(ing.amount),
      baseNutrients,
      baseMicros,
      baseBasis,
      servingSize: ing.servingSize,
      gramsPerUnit,
      gramWeight,
    };
  });
}

export function mergeUniqueFoods(lists: FoodItem[][], limit = 20): FoodItem[] {
  const seenIds = new Set<string>();
  const seenNameBrand = new Set<string>();
  const out: FoodItem[] = [];
  for (const list of lists) {
    for (const item of list) {
      if (!item || seenIds.has(item.id)) continue;
      const nbKey = `${(item.name || '').trim().toLowerCase()}|${(item.brand || '').trim().toLowerCase()}`;
      if (nbKey !== '|' && seenNameBrand.has(nbKey) && item.source !== 'custom_food' && item.source !== 'custom_barcode') {
        continue;
      }
      seenIds.add(item.id);
      if (nbKey !== '|') seenNameBrand.add(nbKey);
      out.push(item);
      if (out.length >= limit) return out;
    }
  }
  return out;
}
