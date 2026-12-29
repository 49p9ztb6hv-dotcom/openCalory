import React from 'react';
import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="min-h-[70dvh] flex items-center justify-center p-6">
      <div className="max-w-sm w-full bg-card border border-border rounded-2xl p-6 text-center space-y-4">
        <p className="text-xs font-mono text-muted-foreground">404</p>
        <h1 className="text-lg font-semibold text-foreground tracking-tight">Page not found</h1>
        <p className="text-xs text-muted-foreground leading-relaxed">
          The page you requested does not exist in this openCalory workspace.
        </p>
        <div className="flex justify-center gap-2">
          <Link
            href="/"
            className="inline-flex items-center justify-center h-9 px-4 rounded-lg text-xs font-semibold bg-foreground text-background"
          >
            Back to Dashboard
          </Link>
          <Link
            href="/log"
            className="inline-flex items-center justify-center h-9 px-4 rounded-lg text-xs font-semibold border border-border text-foreground"
          >
            Open Food Log
          </Link>
        </div>
      </div>
    </main>
  );
}
