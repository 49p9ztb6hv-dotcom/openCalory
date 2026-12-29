'use client';

import React, { useState, useSyncExternalStore } from 'react';
import { Check, Copy, Terminal } from 'lucide-react';
import {
  clearClientErrorBuffer,
  getClientErrorBuffer,
  subscribeClientErrors,
} from '@/lib/telemetry/client-errors';
import pkg from '../../../package.json';

const EMPTY_ERRORS: ReturnType<typeof getClientErrorBuffer> = [];

export function DiagnosticsFooter() {
  const errors = useSyncExternalStore(
    subscribeClientErrors,
    getClientErrorBuffer,
    () => EMPTY_ERRORS
  );
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const payload = {
      app: 'openCalory',
      version: pkg.version,
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      recentClientErrors: errors,
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <footer className="rounded-xl bg-surface-sub border border-border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
      <div className="flex items-center gap-2">
        <Terminal className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
        <span className="font-mono text-foreground">openCalory v{pkg.version}</span>
        <span>·</span>
        <span>
          {errors.length === 0
            ? '0 client errors this session'
            : `${errors.length} client error${errors.length === 1 ? '' : 's'} logged`}
        </span>
      </div>
      <div className="flex items-center gap-2">
        {errors.length > 0 && (
          <button
            type="button"
            onClick={clearClientErrorBuffer}
            className="text-[11px] text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
          >
            Clear
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-border text-[11px] font-medium text-foreground hover:bg-card cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-[var(--macro-carbs)]" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
          <span>{copied ? 'Copied' : 'Copy Diagnostics'}</span>
        </button>
      </div>
    </footer>
  );
}
