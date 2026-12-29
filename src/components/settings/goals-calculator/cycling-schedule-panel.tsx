'use client';

import React from 'react';
import { CalendarRange, ChevronDown } from 'lucide-react';
import { WEEKDAY_KEYS } from '@/lib/nutrition/goals';
import type { DailyMacroTargets, WeekdayKey } from '@/types/nutrition';
import {
  CYCLING_COLUMNS,
  CYCLING_PRESETS,
  DAY_INPUT_CLS,
  WEEKDAY_LABELS,
} from './calculator-constants';

export interface CyclingSchedulePanelProps {
  expanded: boolean;
  onToggleExpanded: () => void;
  weeklyCyclingEnabled: boolean;
  onToggleCycling: (enabled: boolean) => void;
  trainingDayCyclingEnabled: boolean;
  onToggleTrainingDayCycling: (enabled: boolean) => void;
  weeklyAverage: DailyMacroTargets;
  resolvedWeeklySchedule: Record<WeekdayKey, DailyMacroTargets>;
  onApplyPreset: (preset: 'even' | 'weekend_plus_250' | 'training_split') => void;
  onUpdateDayField: (day: WeekdayKey, field: keyof DailyMacroTargets, rawValue: string) => void;
}

export function CyclingSchedulePanel({
  expanded,
  onToggleExpanded,
  weeklyCyclingEnabled,
  onToggleCycling,
  trainingDayCyclingEnabled,
  onToggleTrainingDayCycling,
  weeklyAverage,
  resolvedWeeklySchedule,
  onApplyPreset,
  onUpdateDayField,
}: CyclingSchedulePanelProps) {
  return (
    <div className="rounded-xl border border-border/50 bg-surface-sub/40 overflow-hidden">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggleExpanded}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-3 text-left hover:bg-surface-sub/70 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <CalendarRange className="w-4 h-4 text-[var(--macro-calories)] shrink-0" aria-hidden="true" />
          <div>
            <span className="text-xs font-semibold text-foreground">Weekly Calorie Cycling</span>
            <span className="block text-[11px] text-muted-foreground tabular-nums">
              {weeklyCyclingEnabled
                ? `Enabled · 7-day avg ${weeklyAverage.calories.toLocaleString()} kcal`
                : 'Optional Mon–Sun daily target schedule'}
            </span>
          </div>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-muted-foreground transition-transform duration-150 ${expanded ? 'rotate-180 text-foreground' : ''}`}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-2 border-t border-border/40 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                id="goals-weekly-cycling"
                type="checkbox"
                checked={weeklyCyclingEnabled}
                onChange={(e) => onToggleCycling(e.target.checked)}
                className="w-4 h-4 rounded accent-[var(--macro-calories)] cursor-pointer"
              />
              <span>Enable Weekly Calorie Cycling</span>
            </label>

            <div className="flex flex-wrap items-center gap-1.5">
              {CYCLING_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onApplyPreset(p.id)}
                  className="px-2.5 py-1 rounded-md bg-card border border-border hover:bg-surface-elevated text-[11px] font-medium text-foreground"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer pt-1">
            <input
              id="goals-training-day-cycling"
              type="checkbox"
              checked={trainingDayCyclingEnabled}
              onChange={(e) => onToggleTrainingDayCycling(e.target.checked)}
              className="w-4 h-4 mt-0.5 rounded accent-[var(--macro-calories)] cursor-pointer shrink-0"
            />
            <span>
              Automatically use Training-Day targets when <strong className="text-foreground">openLyft</strong> logs a workout on that date
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-card border border-border/40 text-xs tabular-nums">
            <span className="font-medium text-muted-foreground">Weekly Average</span>
            <div className="flex flex-wrap items-center gap-2.5 font-semibold">
              <span className="text-[var(--macro-calories)]">{weeklyAverage.calories.toLocaleString()} kcal</span>
              <span className="text-[var(--macro-protein)]">{weeklyAverage.proteinG}P</span>
              <span className="text-[var(--macro-carbs)]">{weeklyAverage.carbsG}C</span>
              <span className="text-[var(--macro-fat)]">{weeklyAverage.fatG}F</span>
              <span className="text-[var(--macro-fiber)]">{weeklyAverage.fiberG}g fib</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="grid grid-cols-6 gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              <span>Day</span>
              {CYCLING_COLUMNS.map((col) => (
                <span key={col.field}>{col.header}</span>
              ))}
            </div>
            {WEEKDAY_KEYS.map((day) => {
              const row = resolvedWeeklySchedule[day];
              const label = WEEKDAY_LABELS[day];
              return (
                <div key={day} className="grid grid-cols-6 gap-1.5 items-center">
                  <span className="text-xs font-semibold text-foreground px-1">{label}</span>
                  {CYCLING_COLUMNS.map((col) => (
                    <input
                      key={col.field}
                      type="number"
                      aria-label={`${label} ${col.suffix}`}
                      min={0}
                      value={row[col.field]}
                      onChange={(e) => onUpdateDayField(day, col.field, e.target.value)}
                      className={DAY_INPUT_CLS}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
