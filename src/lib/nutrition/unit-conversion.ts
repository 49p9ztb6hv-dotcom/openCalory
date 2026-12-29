import type { EnergyUnit, UnitSystem, UserGoals } from '@/types/nutrition';

export type { EnergyUnit, UnitSystem };

export const KG_TO_LB = 2.2046226218;
export const CM_PER_INCH = 2.54;
export const KCAL_TO_KJ = 4.184;
export const OZ_TO_GRAMS = 28.349523125;
export const FL_OZ_TO_ML = 29.5735295625;

export function kcalToKj(kcal: number): number {
  if (!Number.isFinite(kcal)) return 0;
  return kcal * KCAL_TO_KJ;
}

export function kjToKcal(kj: number): number {
  if (!Number.isFinite(kj)) return 0;
  return kj / KCAL_TO_KJ;
}

export function convertEnergyValue(kcal: number, unit: EnergyUnit = 'kcal'): number {
  if (!Number.isFinite(kcal)) return 0;
  return unit === 'kJ' ? kcalToKj(kcal) : kcal;
}

export function getEnergyUnitLabel(unit: EnergyUnit = 'kcal'): EnergyUnit {
  return unit === 'kJ' ? 'kJ' : 'kcal';
}

export function formatEnergy(
  kcal: number,
  unit: EnergyUnit = 'kcal',
  options?: { includeUnit?: boolean; signed?: boolean }
): string {
  const converted = Math.round(convertEnergyValue(kcal, unit));
  const prefix = options?.signed && converted > 0 ? '+' : '';
  const numStr = `${prefix}${converted.toLocaleString('en-US')}`;
  if (options?.includeUnit === false) return numStr;
  return `${numStr} ${getEnergyUnitLabel(unit)}`;
}

export function resolveEnergyUnit(
  goals?: Pick<UserGoals, 'energyUnit'> | null
): EnergyUnit {
  return goals?.energyUnit === 'kJ' ? 'kJ' : 'kcal';
}

export function kgToLb(kg: number): number {
  if (!Number.isFinite(kg)) return 0;
  return kg * KG_TO_LB;
}

export function lbToKg(lb: number): number {
  if (!Number.isFinite(lb)) return 0;
  return lb / KG_TO_LB;
}

export function cmToFeetInches(cm: number): { feet: number; inches: number } {
  if (!Number.isFinite(cm) || cm <= 0) {
    return { feet: 0, inches: 0 };
  }
  const totalInches = Math.max(0, Math.round(cm / CM_PER_INCH));
  return {
    feet: Math.floor(totalInches / 12),
    inches: totalInches % 12,
  };
}

export function feetInchesToCm(feet: number, inches: number): number {
  const safeFeet = Number.isFinite(feet) ? feet : 0;
  const safeInches = Number.isFinite(inches) ? inches : 0;
  return Math.max(0, (safeFeet * 12 + safeInches) * CM_PER_INCH);
}

export function formatWeight(
  weightKg: number,
  unit: 'kg' | 'lb',
  decimals = 1
): string {
  const safeKg = Number.isFinite(weightKg) ? weightKg : 0;
  const value = unit === 'lb' ? kgToLb(safeKg) : safeKg;
  return `${value.toFixed(decimals)} ${unit}`;
}

export function formatHeight(heightCm: number, unitSystem: UnitSystem): string {
  const safeCm = Number.isFinite(heightCm) && heightCm > 0 ? heightCm : 0;
  if (unitSystem === 'imperial') {
    const { feet, inches } = cmToFeetInches(safeCm);
    return `${feet} ft ${inches} in`;
  }
  return `${Math.round(safeCm)} cm`;
}

export function resolveUnitSystem(
  goals?: Pick<UserGoals, 'unitSystem' | 'weightUnit'> | null
): UnitSystem {
  if (goals?.unitSystem === 'imperial' || goals?.unitSystem === 'metric') {
    return goals.unitSystem;
  }
  if (goals?.weightUnit === 'lb') {
    return 'imperial';
  }
  return 'metric';
}
