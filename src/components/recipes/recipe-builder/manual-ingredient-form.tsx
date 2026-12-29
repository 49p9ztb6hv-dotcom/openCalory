'use client';

import React from 'react';
import { Plus } from 'lucide-react';
import {
  MANUAL_MACRO_INPUTS,
  SUB_INPUT_CLS,
  type ManualIngredientDraft,
} from './recipe-modal-helpers';

export interface ManualIngredientFormProps {
  manual: ManualIngredientDraft;
  onChange: (updater: (prev: ManualIngredientDraft) => ManualIngredientDraft) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function ManualIngredientForm({ manual, onChange, onSubmit }: ManualIngredientFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-2 pt-2 border-t border-border/60">
      <span className="font-semibold text-foreground">Or Add Manual Ingredient</span>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input
          type="text"
          placeholder="Ingredient name (e.g. Olive Oil)"
          value={manual.name}
          onChange={(e) => onChange((m) => ({ ...m, name: e.target.value }))}
          className="sm:col-span-2 bg-surface-sub rounded-xl px-2.5 py-2 text-base sm:text-xs text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
        />
        <input
          type="number"
          inputMode="decimal"
          placeholder="Weight (g)"
          value={manual.grams}
          onChange={(e) => onChange((m) => ({ ...m, grams: e.target.value }))}
          className={SUB_INPUT_CLS}
        />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {MANUAL_MACRO_INPUTS.map((f) => (
          <input
            key={f.key}
            type="number"
            inputMode="decimal"
            aria-label={'ariaLabel' in f ? f.ariaLabel : undefined}
            placeholder={f.placeholder}
            value={manual[f.key]}
            onChange={(e) => onChange((m) => ({ ...m, [f.key]: e.target.value }))}
            className={`${'cls' in f ? `${f.cls} ` : ''}${SUB_INPUT_CLS}`}
          />
        ))}
      </div>
      <button
        type="submit"
        className="tactile-press w-full flex items-center justify-center gap-1.5 py-2 rounded-full bg-surface-sub hover:bg-surface-elevated text-foreground font-semibold"
      >
        <Plus className="w-3.5 h-3.5 text-[var(--macro-calories)]" aria-hidden="true" />
        <span>Add Ingredient</span>
      </button>
    </form>
  );
}
