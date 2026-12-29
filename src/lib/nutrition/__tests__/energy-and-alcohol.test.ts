import { describe, expect, it } from 'vitest';
import {
  FL_OZ_TO_ML,
  KCAL_TO_KJ,
  OZ_TO_GRAMS,
  formatEnergy,
  kcalToKj,
  kjToKcal,
  resolveEnergyUnit,
} from '@/lib/nutrition/unit-conversion';
import {
  ALCOHOL_KCAL_PER_GRAM,
  computeMacroCalories,
  reconcileMacroCalories,
} from '@/lib/nutrition/scaling';

describe('Task 14: kcal <-> kJ energy conversion, alcohol 7 kcal/g, and exact imperial constants', () => {
  it('converts and formats kcal <-> kJ accurately using 4.184', () => {
    expect(KCAL_TO_KJ).toBe(4.184);
    expect(Math.round(kcalToKj(2000))).toBe(8368);
    expect(Math.round(kjToKcal(8368))).toBe(2000);
    expect(formatEnergy(2000, 'kcal')).toBe('2,000 kcal');
    expect(formatEnergy(2000, 'kJ')).toBe('8,368 kJ');
    expect(formatEnergy(250, 'kJ', { signed: true })).toBe('+1,046 kJ');
    expect(resolveEnergyUnit({ energyUnit: 'kJ' })).toBe('kJ');
    expect(resolveEnergyUnit(null)).toBe('kcal');
  });

  it('uses exact NIST oz and fl oz constants', () => {
    expect(OZ_TO_GRAMS).toBe(28.349523125);
    expect(FL_OZ_TO_ML).toBe(29.5735295625);
  });

  it('incorporates alcohol at 7 kcal/g in macro calorie calculation and reconciliation', () => {
    expect(ALCOHOL_KCAL_PER_GRAM).toBe(7);
    // Standard light beer: 1g P (4) + 13g C (52) + 0g F + 14g alcohol (98) = 154 kcal
    expect(computeMacroCalories(1, 13, 0, 14)).toBe(154);

    const reconciled = reconcileMacroCalories(
      { calories: 150, protein: 1, carbs: 13, fat: 0 },
      14
    );
    expect(reconciled.estimatedKcal).toBe(154);
    expect(reconciled.withinTolerance).toBe(true);

    const absurd = reconcileMacroCalories(
      { calories: 900, protein: 10, carbs: 10, fat: 5 },
      0
    );
    expect(absurd.withinTolerance).toBe(false);
  });
});
