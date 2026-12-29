'use client';

import React, { useSyncExternalStore } from 'react';
import { AlertTriangle, Download, RefreshCw, X } from 'lucide-react';
import {
  clearStorageHealthIssue,
  getStorageHealthIssue,
  subscribeStorageHealth,
} from '@/lib/db/opencalory-db';
import { exportBackupJson } from '@/lib/db/backup';

export function StorageHealthBanner() {
  const issue = useSyncExternalStore(
    subscribeStorageHealth,
    getStorageHealthIssue,
    () => null
  );

  if (!issue) return null;

  const handleExport = async () => {
    try {
      const json = await exportBackupJson();
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `opencalory-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore export failure when DB is unavailable
    }
  };

  return (
    <div
      role="alert"
      data-testid="storage-health-banner"
      className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+5rem)] lg:bottom-6 inset-x-4 lg:left-[248px] lg:right-6 z-50 max-w-xl mx-auto rounded-xl border border-border bg-card p-3.5 shadow-lg flex items-start gap-3 text-xs"
    >
      <AlertTriangle className="w-4 h-4 text-[var(--neutral-over)] shrink-0 mt-0.5" aria-hidden="true" />
      <div className="flex-1 space-y-2">
        <p className="font-semibold text-foreground">Local Storage Recovery Notice</p>
        <p className="text-muted-foreground leading-relaxed">{issue.message}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-foreground text-background font-semibold text-[11px]"
          >
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            <span>Reload</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-border text-foreground font-semibold text-[11px]"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            <span>Export Backup</span>
          </button>
        </div>
      </div>
      <button
        type="button"
        onClick={clearStorageHealthIssue}
        aria-label="Dismiss storage recovery notice"
        className="p-1 rounded-lg text-muted-foreground hover:text-foreground"
      >
        <X className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
