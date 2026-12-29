'use client';

import React from 'react';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-dvh bg-[#09090b] text-[#f4f4f5] flex items-center justify-center p-6 font-sans">
        <main className="max-w-md w-full rounded-2xl border border-[#27272a] bg-[#121316] p-6 space-y-4">
          <h1 className="text-base font-semibold">openCalory encountered an unexpected error</h1>
          <p className="text-xs text-[#a1a1aa] leading-relaxed">
            Your local browser database is untouched. Reload the app to recover cleanly.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => reset()}
              className="h-9 px-4 rounded-lg bg-[#f4f4f5] text-[#09090b] text-xs font-semibold"
            >
              Reload App
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.assign('/?reset-sw=1');
              }}
              className="inline-flex items-center h-9 px-4 rounded-lg border border-[#27272a] text-xs font-semibold text-[#f4f4f5]"
            >
              Reset Offline Cache
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
