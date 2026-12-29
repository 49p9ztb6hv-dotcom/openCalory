'use client';

import React from 'react';
import { ChevronDown, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { DEFAULT_RDA_MICROS } from '@/lib/nutrition/goals';
import {
  DEFAULT_EXTENDED_TARGETS,
  EXTENDED_NUTRIENT_METADATA,
  RDA_MICRONUTRIENT_METADATA,
} from '@/lib/nutrition/daily-summary';
import { EXTENDED_BOUND_KEYS } from './calculator-constants';

export interface MicronutrientTargetsPanelProps {
  expanded: boolean;
  onToggleExpanded: () => void;
  onResetDefaults: () => void;
  renderMicroInput: (key: string, label: string, unit: string, fallback: number) => React.ReactNode;
}

export function MicronutrientTargetsPanel({
  expanded,
  onToggleExpanded,
  onResetDefaults,
  renderMicroInput,
}: MicronutrientTargetsPanelProps) {
  return (
    <div className="rounded-xl border border-border/50 bg-surface-sub/40 overflow-hidden">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggleExpanded}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-3 text-left hover:bg-surface-sub/70 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <SlidersHorizontal className="w-4 h-4 text-[var(--macro-fiber)] shrink-0" aria-hidden="true" />
          <div>
            <span className="text-xs font-semibold text-foreground">Custom Micronutrient Targets</span>
            <span className="block text-[11px] text-muted-foreground">
              12 Adult RDAs + 4 extended reference bounds
            </span>
          </div>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-muted-foreground transition-transform duration-150 ${expanded ? 'rotate-180 text-foreground' : ''}`}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-2.5 border-t border-border/40 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Core Vitamins &amp; Minerals (12 RDAs)
            </span>
            <button
              type="button"
              onClick={onResetDefaults}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-card border border-border hover:bg-surface-elevated text-[11px] font-medium text-foreground"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset to Adult RDA Defaults</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {Object.values(RDA_MICRONUTRIENT_METADATA).map((meta) =>
              renderMicroInput(meta.key, meta.name, meta.unit, DEFAULT_RDA_MICROS[meta.key] ?? 0)
            )}
          </div>

          <div className="pt-2 border-t border-border/40 space-y-2">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Extended Nutrient Reference Bounds
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {EXTENDED_BOUND_KEYS.map((key) => {
                const meta = EXTENDED_NUTRIENT_METADATA[key];
                if (!meta) return null;
                return renderMicroInput(key, meta.name, meta.unit, DEFAULT_EXTENDED_TARGETS[key] ?? 0);
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
