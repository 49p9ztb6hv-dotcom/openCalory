import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Offline — openCalory',
  description: 'You are currently offline. Cached openCalory screens and your local IndexedDB database remain available.',
};

export default function OfflineFallbackPage() {
  return (
    <main className="min-h-[75dvh] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-card border border-border rounded-2xl p-6 text-center space-y-4">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface-sub border border-border text-xs font-medium text-muted-foreground">
          <span className="w-2 h-2 rounded-full bg-[var(--macro-fat)]" aria-hidden="true" />
          <span>Offline Mode</span>
        </div>
        <h1 className="text-xl font-bold tracking-tight text-foreground">
          This page isn&apos;t cached offline yet
        </h1>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Your nutrition logs, recipes, goals, and offline food database are safely stored on this device.
          Return to a cached screen below or reconnect to load this page.
        </p>
        <div className="flex flex-wrap justify-center gap-2 pt-1">
          <Link
            href="/"
            className="inline-flex items-center justify-center h-9 px-4 rounded-lg text-xs font-semibold bg-foreground text-background"
          >
            Dashboard
          </Link>
          <Link
            href="/log"
            className="inline-flex items-center justify-center h-9 px-4 rounded-lg text-xs font-semibold border border-border text-foreground"
          >
            Food Log
          </Link>
          <Link
            href="/settings"
            className="inline-flex items-center justify-center h-9 px-4 rounded-lg text-xs font-semibold border border-border text-foreground"
          >
            Settings
          </Link>
        </div>
      </div>
    </main>
  );
}
