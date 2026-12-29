'use client';

import React from 'react';
import { formatProgressPhaseLabel, type AiProgressPhase } from '@/lib/ai/meal-scan-progress';

export function MealScanProgressPill({
  phase,
  chunks,
  onCancel,
}: {
  phase: AiProgressPhase | null;
  chunks: number;
  onCancel: () => void;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="meal-scan-progress"
      className="rounded-2xl bg-surface-sub border border-border px-3.5 py-2.5 flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="w-2 h-2 rounded-full bg-[var(--macro-calories)] shrink-0 motion-safe:animate-pulse" aria-hidden="true" />
        <span className="text-xs font-medium text-foreground tabular-nums truncate">
          {formatProgressPhaseLabel(phase ?? 'connecting', chunks, 'meal-scan')}
        </span>
      </div>
      <button
        type="button"
        onClick={onCancel}
        className="tactile-press shrink-0 px-2.5 py-1 rounded-full bg-card border border-border text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
      >
        Cancel
      </button>
    </div>
  );
}
