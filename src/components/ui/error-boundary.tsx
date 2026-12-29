'use client';

import React from 'react';
import { AlertTriangle, Download, RefreshCw } from 'lucide-react';
import { exportBackupJson } from '@/lib/db/backup';

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    console.error('[ErrorBoundary] Unhandled UI error:', error.name, error.message);
  }

  private handleExportBackup = async () => {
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
      // Ignore secondary export errors
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="bg-card border border-border rounded-xl p-5 space-y-3 text-sm"
      >
        <div className="flex items-center gap-2 text-foreground font-semibold">
          <AlertTriangle className="w-4 h-4 text-[var(--neutral-over)] shrink-0" aria-hidden="true" />
          <span>{this.props.fallbackTitle ?? 'Something went wrong in this section'}</span>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Your local logs in IndexedDB are safe. Try reloading this section or export a JSON backup.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-foreground text-background"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
          <button
            type="button"
            onClick={() => void this.handleExportBackup()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold border border-border text-foreground"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export Backup</span>
          </button>
        </div>
      </div>
    );
  }
}
