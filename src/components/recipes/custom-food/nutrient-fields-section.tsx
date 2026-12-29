'use client';

import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  CORE_MICRO_FIELDS,
  EXTENDED_MICRO_FIELDS,
  INPUT_CLS,
  MICRO_INPUT_CLS,
  PRIMARY_MACRO_FIELDS,
  SECONDARY_MACRO_FIELDS,
  type FieldDef,
  type MacroKey,
  type MicroKey,
} from './custom-food-helpers';

export interface NutrientFieldsSectionProps {
  basis: 'perServing' | 'per100g';
  servingSize: string;
  servingUnit: string;
  effectiveMetricUnit: 'g' | 'ml';
  countablePreview: string | null;
  macros: Record<MacroKey, string>;
  micros: Record<MicroKey, string>;
  showExtended: boolean;
  onMacroChange: (key: MacroKey, value: string) => void;
  onMicroChange: (key: MicroKey, value: string) => void;
  onToggleExtended: () => void;
}

export function NutrientFieldsSection({
  basis,
  servingSize,
  servingUnit,
  effectiveMetricUnit,
  countablePreview,
  macros,
  micros,
  showExtended,
  onMacroChange,
  onMicroChange,
  onToggleExtended,
}: NutrientFieldsSectionProps) {
  const renderMacroFields = (fields: FieldDef<MacroKey>[]) =>
    fields.map((f) => (
      <div key={f.key} className="space-y-1">
        <label htmlFor={f.id} className="text-xs font-semibold text-foreground">
          {f.label}
        </label>
        <input
          id={f.id}
          aria-label={f.ariaLabel}
          type="number"
          inputMode="decimal"
          step="any"
          min="0"
          required={f.required}
          value={macros[f.key]}
          onChange={(e) => onMacroChange(f.key, e.target.value)}
          placeholder="0"
          className={`${INPUT_CLS} tabular-nums`}
        />
      </div>
    ));

  const renderMicroFields = (fields: FieldDef<MicroKey>[]) =>
    fields.map((f) => (
      <div key={f.key} className="space-y-1">
        <label htmlFor={f.id} className="text-[11px] font-medium text-foreground">
          {f.label}
        </label>
        <input
          id={f.id}
          aria-label={f.ariaLabel}
          type="number"
          inputMode="decimal"
          step="any"
          min="0"
          value={micros[f.key]}
          onChange={(e) => onMicroChange(f.key, e.target.value)}
          placeholder="0"
          className={MICRO_INPUT_CLS}
        />
      </div>
    ));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-xs font-semibold text-foreground">
          {basis === 'perServing'
            ? `Nutrition Values (per ${servingSize || '1'} ${servingUnit.trim() || 'serving'})`
            : `Nutrition Values (per 100${effectiveMetricUnit})`}
        </span>
        {countablePreview && <span className="text-[11px] text-muted-foreground tabular-nums">{countablePreview}</span>}
      </div>

      <div className="grid grid-cols-2 gap-2">{renderMacroFields(PRIMARY_MACRO_FIELDS)}</div>
      <div className="grid grid-cols-3 gap-2">{renderMacroFields(SECONDARY_MACRO_FIELDS)}</div>

      <div className="pt-1 space-y-2">
        <span className="text-[11px] font-semibold text-muted-foreground block">Core Micronutrients (optional)</span>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{renderMicroFields(CORE_MICRO_FIELDS)}</div>
      </div>

      <div className="pt-1 border-t border-border/60">
        <button
          type="button"
          aria-expanded={showExtended}
          onClick={onToggleExtended}
          className="tactile-press w-full py-1.5 flex items-center justify-between text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <span>Extended Nutrients (Sugar, Sat Fat, Caffeine, Alcohol)</span>
          {showExtended ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
        </button>
        {showExtended && <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2">{renderMicroFields(EXTENDED_MICRO_FIELDS)}</div>}
      </div>
    </>
  );
}
