import React from 'react';
import { Droplets, Dumbbell, Leaf, Wheat } from 'lucide-react';
import { DEFAULT_RDA_MICROS } from '@/lib/nutrition/goals';
import { DEFAULT_EXTENDED_TARGETS } from '@/lib/nutrition/daily-summary';
import { kgToLb, type UnitSystem } from '@/lib/nutrition/unit-conversion';
import type { DailyMacroTargets, WeekdayKey } from '@/types/nutrition';

export const GOAL_RATE_PRESETS = [
  { value: -500, label: '-500' },
  { value: -250, label: '-250' },
  { value: 0, label: '0' },
  { value: 250, label: '+250' },
  { value: 500, label: '+500' },
];

export const UNIT_SYSTEM_OPTIONS = [
  {
    value: 'metric' as const,
    label: (
      <span className="inline-flex items-baseline gap-1">
        <span>Metric</span>
        <span className="text-[10px] opacity-70 font-normal">kg/cm</span>
      </span>
    ),
  },
  {
    value: 'imperial' as const,
    label: (
      <span className="inline-flex items-baseline gap-1">
        <span>Imperial</span>
        <span className="text-[10px] opacity-70 font-normal">lb/ft</span>
      </span>
    ),
  },
] as const;

export const WEEKDAY_LABELS: Record<WeekdayKey, string> = {
  mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun',
};

export const EXTENDED_BOUND_KEYS = ['saturatedFatG', 'addedSugarG', 'cholesterolMg', 'caffeineMg'] as const;

export const SUMMARY_MACRO_CARDS: Array<{
  key: keyof DailyMacroTargets;
  label: string;
  colorCls: string;
  Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}> = [
  { key: 'proteinG', label: 'Protein', colorCls: 'text-[var(--macro-protein)]', Icon: Dumbbell },
  { key: 'fatG', label: 'Fat', colorCls: 'text-[var(--macro-fat)]', Icon: Droplets },
  { key: 'carbsG', label: 'Carbs', colorCls: 'text-[var(--macro-carbs)]', Icon: Wheat },
  { key: 'fiberG', label: 'Fiber', colorCls: 'text-[var(--macro-fiber)]', Icon: Leaf },
];

export const CUSTOM_TARGET_FIELDS: Array<{
  field: keyof DailyMacroTargets;
  id: string;
  label: string;
  min: number;
  max: number;
  labelCls: string;
  wrapCls?: string;
}> = [
  { field: 'calories', id: 'custom-calories', label: 'Daily Calories (kcal)', min: 500, max: 10000, labelCls: 'text-muted-foreground', wrapCls: 'col-span-2 sm:col-span-1' },
  { field: 'proteinG', id: 'custom-protein', label: 'Protein (g)', min: 0, max: 600, labelCls: 'text-[var(--macro-protein)]' },
  { field: 'carbsG', id: 'custom-carbs', label: 'Carbs (g)', min: 0, max: 1200, labelCls: 'text-[var(--macro-carbs)]' },
  { field: 'fatG', id: 'custom-fat', label: 'Fat (g)', min: 0, max: 400, labelCls: 'text-[var(--macro-fat)]' },
  { field: 'fiberG', id: 'custom-fiber', label: 'Fiber (g)', min: 0, max: 150, labelCls: 'text-[var(--macro-fiber)]' },
];

export const CYCLING_PRESETS = [
  { id: 'even' as const, label: 'Even' },
  { id: 'weekend_plus_250' as const, label: 'Higher Weekend (+250 Fri/Sat)' },
  { id: 'training_split' as const, label: 'Training Split' },
];

export const CYCLING_COLUMNS: Array<{ field: keyof DailyMacroTargets; suffix: string; header: string }> = [
  { field: 'calories', suffix: 'calories', header: 'kcal' },
  { field: 'proteinG', suffix: 'protein', header: 'P (g)' },
  { field: 'carbsG', suffix: 'carbs', header: 'C (g)' },
  { field: 'fatG', suffix: 'fat', header: 'F (g)' },
  { field: 'fiberG', suffix: 'fiber', header: 'Fib (g)' },
];

export const FIELD_INPUT_CLS =
  'w-full h-10 px-3 text-base sm:text-sm tabular-nums rounded-lg bg-surface-sub border border-border text-foreground transition-colors';
export const SELECT_CLS =
  'w-full h-10 px-3 text-base sm:text-sm rounded-lg bg-surface-sub border border-border text-foreground transition-colors';
export const MICRO_INPUT_CLS =
  'w-full h-9 px-2.5 text-xs tabular-nums rounded-lg bg-surface-sub border border-border text-foreground';
export const DAY_INPUT_CLS =
  'w-full h-8 px-2 text-xs tabular-nums rounded-md bg-surface-sub border border-border text-foreground';

export const formatWeightInput = (weightKg: number, unitSystem: UnitSystem): string =>
  Number.isFinite(weightKg) && weightKg > 0
    ? String(Number((unitSystem === 'imperial' ? kgToLb(weightKg) : weightKg).toFixed(1)))
    : '';

export const formatHeightCmInput = (heightCm: number): string =>
  Number.isFinite(heightCm) && heightCm > 0 ? String(Number(heightCm.toFixed(1))) : '';

export const buildDefaultMicroTargets = (): Record<string, number> => ({
  ...DEFAULT_RDA_MICROS,
  saturatedFatG: DEFAULT_EXTENDED_TARGETS.saturatedFatG ?? 20,
  addedSugarG: DEFAULT_EXTENDED_TARGETS.addedSugarG ?? 25,
  cholesterolMg: DEFAULT_EXTENDED_TARGETS.cholesterolMg ?? 300,
  caffeineMg: DEFAULT_EXTENDED_TARGETS.caffeineMg ?? 400,
});

export const toDailyMacroTargets = (t: {
  dailyCalories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
}): DailyMacroTargets => ({
  calories: t.dailyCalories,
  proteinG: t.proteinG,
  carbsG: t.carbsG,
  fatG: t.fatG,
  fiberG: t.fiberG,
});
