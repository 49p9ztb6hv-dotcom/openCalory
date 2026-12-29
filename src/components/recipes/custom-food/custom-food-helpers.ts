import type { FoodServingOption, NutritionBasis } from '@/types/nutrition';

export type MacroKey = 'calories' | 'protein' | 'carbs' | 'fat' | 'fiber';
export type MicroKey =
  | 'sodiumMg'
  | 'potassiumMg'
  | 'calciumMg'
  | 'ironMg'
  | 'vitaminCMg'
  | 'sugarG'
  | 'addedSugarG'
  | 'saturatedFatG'
  | 'cholesterolMg'
  | 'caffeineMg'
  | 'alcoholG';

export interface FieldDef<K extends string> {
  key: K;
  id: string;
  label: string;
  ariaLabel: string;
  required?: boolean;
}

export const PRIMARY_MACRO_FIELDS: FieldDef<MacroKey>[] = [
  { key: 'calories', id: 'custom-food-calories', label: 'Calories (kcal) *', ariaLabel: 'Calories', required: true },
  { key: 'protein', id: 'custom-food-protein', label: 'Protein (g) *', ariaLabel: 'Protein', required: true },
];
export const SECONDARY_MACRO_FIELDS: FieldDef<MacroKey>[] = [
  { key: 'carbs', id: 'custom-food-carbs', label: 'Carbs (g)', ariaLabel: 'Carbs' },
  { key: 'fat', id: 'custom-food-fat', label: 'Fat (g)', ariaLabel: 'Fat' },
  { key: 'fiber', id: 'custom-food-fiber', label: 'Fiber (g)', ariaLabel: 'Fiber' },
];
export const CORE_MICRO_FIELDS: FieldDef<MicroKey>[] = [
  { key: 'sodiumMg', id: 'custom-food-sodium', label: 'Sodium (mg)', ariaLabel: 'Sodium' },
  { key: 'potassiumMg', id: 'custom-food-potassium', label: 'Potassium (mg)', ariaLabel: 'Potassium' },
  { key: 'calciumMg', id: 'custom-food-calcium', label: 'Calcium (mg)', ariaLabel: 'Calcium' },
  { key: 'ironMg', id: 'custom-food-iron', label: 'Iron (mg)', ariaLabel: 'Iron' },
  { key: 'vitaminCMg', id: 'custom-food-vitamin-c', label: 'Vitamin C (mg)', ariaLabel: 'Vitamin C' },
];
export const EXTENDED_MICRO_FIELDS: FieldDef<MicroKey>[] = [
  { key: 'sugarG', id: 'custom-food-sugar', label: 'Sugar (g)', ariaLabel: 'Sugar' },
  { key: 'addedSugarG', id: 'custom-food-added-sugar', label: 'Added Sugar (g)', ariaLabel: 'Added Sugar' },
  { key: 'saturatedFatG', id: 'custom-food-saturated-fat', label: 'Saturated Fat (g)', ariaLabel: 'Saturated Fat' },
  { key: 'cholesterolMg', id: 'custom-food-cholesterol', label: 'Cholesterol (mg)', ariaLabel: 'Cholesterol' },
  { key: 'caffeineMg', id: 'custom-food-caffeine', label: 'Caffeine (mg)', ariaLabel: 'Caffeine' },
  { key: 'alcoholG', id: 'custom-food-alcohol', label: 'Alcohol (g)', ariaLabel: 'Alcohol' },
];

export const ALL_MACRO_KEYS: MacroKey[] = ['calories', 'protein', 'carbs', 'fat', 'fiber'];
export const ALL_MICRO_KEYS: MicroKey[] = [...CORE_MICRO_FIELDS, ...EXTENDED_MICRO_FIELDS].map((f) => f.key);
export const UNIT_OPTIONS = ['serving', 'pack', 'scoop', 'piece', 'pc', 'slice', 'cup', 'bar', 'bottle', 'can', 'sachet', 'g', 'ml'];

export const EMPTY_MACROS: Record<MacroKey, string> = { calories: '', protein: '', carbs: '', fat: '', fiber: '' };
export const EMPTY_MICROS: Record<MicroKey, string> = Object.fromEntries(ALL_MICRO_KEYS.map((k) => [k, ''])) as Record<MicroKey, string>;

export const INPUT_CLS =
  'w-full px-3 py-2 text-base sm:text-xs rounded-xl bg-surface-sub border border-border focus:border-border-focus text-foreground';
export const MICRO_INPUT_CLS =
  'w-full px-2.5 py-1.5 text-base sm:text-xs rounded-xl bg-surface-sub border border-border focus:border-border-focus text-foreground tabular-nums';

export const round2 = (val: number): number => Math.round((val + Number.EPSILON) * 100) / 100;
export const numToStr = (val: number | undefined): string =>
  typeof val === 'number' && Number.isFinite(val) ? String(val) : '';

export function buildServingOptions(params: {
  basis: NutritionBasis;
  servingSize: number;
  servingUnit: string;
  servingWeightGrams?: number;
}): FoodServingOption[] | undefined {
  const unit =
    (params.servingUnit || '').trim() ||
    (params.basis === 'per100ml' ? 'ml' : params.basis === 'per100g' ? 'g' : 'serving');
  const unitLower = unit.toLowerCase();
  const metricUnit = params.basis === 'per100ml' || unitLower === 'ml' ? 'ml' : 'g';
  const weight =
    typeof params.servingWeightGrams === 'number' &&
    Number.isFinite(params.servingWeightGrams) &&
    params.servingWeightGrams > 0
      ? round2(params.servingWeightGrams)
      : undefined;
  const count =
    typeof params.servingSize === 'number' && Number.isFinite(params.servingSize) && params.servingSize > 0
      ? params.servingSize
      : 1;

  if (unitLower !== 'g' && unitLower !== 'ml') {
    if (!weight) return undefined;
    const perUnitGrams = round2(weight / count);
    if (perUnitGrams <= 0) return undefined;
    return [
      { id: unit, label: `${unit} (${perUnitGrams}${metricUnit})`, unit, grams: perUnitGrams, defaultAmount: count },
      { id: metricUnit, label: metricUnit, unit: metricUnit, grams: 1, defaultAmount: 100 },
    ];
  }

  if (weight && weight !== 100) {
    return [
      { id: 'serving', label: `serving (${weight}${metricUnit})`, unit: 'serving', grams: weight, defaultAmount: 1 },
      { id: metricUnit, label: metricUnit, unit: metricUnit, grams: 1, defaultAmount: 100 },
    ];
  }
  return undefined;
}
