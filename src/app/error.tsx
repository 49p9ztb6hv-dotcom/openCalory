'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, Download, Home, RefreshCw } from 'lucide-react';
import { exportBackupJson } from '@/lib/db/backup';

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[RouteError]', error.name, error.message, error.digest ?? '');
  }, [error]);

  const handleExportBackup = async () => {
    try {
      const json = await exportBackupJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `opencalory-recovery-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore backup failure during crash recovery
    }
  };

  return (
    <main className="min-h-[70dvh] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-card border border-border rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[var(--neutral-over)]/15 flex items-center justify-center text-[var(--neutral-over)]">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-foreground">Something went wrong</h1>
            <p className="text-xs text-muted-foreground">Your locally stored nutrition logs remain intact.</p>
          </div>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          An unexpected error interrupted this screen. You can retry, return home, or export a local JSON backup right away.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold bg-foreground text-background"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Try Again</span>
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold border border-border text-foreground"
          >
            <Home className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Dashboard</span>
          </Link>
          <button
            type="button"
            onClick={() => void handleExportBackup()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold border border-border text-foreground"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export Backup</span>
          </button>
        </div>
      </div>
    </main>
  );
}
