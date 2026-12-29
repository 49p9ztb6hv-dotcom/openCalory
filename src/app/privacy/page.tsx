import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy — openCalory',
  description: 'How openCalory handles local-first nutrition storage, optional cloud sync, and optional AI sub-processors.',
};

export default function PrivacyPage() {
  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
      <header className="space-y-2 border-b border-border pb-5">
        <Link
          href="/settings"
          className="inline-flex items-center text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          ← Back to Settings
        </Link>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
          Privacy Policy
        </h1>
        <p className="text-xs text-muted-foreground">
          Self-Hosted Open-Source Edition · Local-First by Default
        </p>
      </header>

      <section className="space-y-3 text-sm text-muted-foreground leading-relaxed">
        <h2 className="text-base font-semibold text-foreground">1. Local-First On-Device Storage</h2>
        <p>
          By default, all food logs, body-weight entries, custom foods, recipes, and macro goals are stored
          exclusively inside your browser&apos;s local IndexedDB database (<code className="font-mono text-xs text-foreground">openCaloryDB</code>)
          alongside the offline OPFS SQLite food catalog. No account registration or remote database is required.
        </p>
      </section>

      <section className="space-y-3 text-sm text-muted-foreground leading-relaxed">
        <h2 className="text-base font-semibold text-foreground">2. Optional Self-Hosted Sync</h2>
        <p>
          If the instance operator configures <code className="font-mono text-xs text-foreground">SYNC_ACCESS_KEY</code> with
          a local SQLite volume or Turso Cloud libSQL database, your nutrition records synchronize with that
          self-hosted database. You can toggle Local-Only Mode in Settings at any time to stop all background
          synchronization from this browser.
        </p>
      </section>

      <section className="space-y-3 text-sm text-muted-foreground leading-relaxed">
        <h2 className="text-base font-semibold text-foreground">3. Optional Third-Party Sub-Processors</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong className="text-foreground">AI Vision &amp; Meal Ideas:</strong> Only invoked when you explicitly
            trigger a meal scan, nutrition label OCR, refinement, or meal-idea request. Meal photos are resized and
            re-encoded through an HTML canvas before upload to strip EXIF GPS metadata, then sent to the
            OpenAI-compatible endpoint configured by your server (<code className="font-mono text-xs text-foreground">AI_BASE_URL</code>).
          </li>
          <li>
            <strong className="text-foreground">Online Food &amp; Barcode Search:</strong> When you search online or scan
            an unknown barcode, queries may be forwarded to Open Food Facts or USDA FoodData Central.
          </li>
          <li>
            <strong className="text-foreground">Telemetry &amp; Analytics:</strong> Third-party analytics are disabled by
            default on all self-hosted deployments and never run in Local-Only Mode.
          </li>
        </ul>
      </section>

      <section className="space-y-3 text-sm text-muted-foreground leading-relaxed">
        <h2 className="text-base font-semibold text-foreground">4. Data Portability &amp; Erasure (DSR)</h2>
        <p>
          You own your data completely. From <Link href="/settings" className="text-foreground underline underline-offset-2">Settings → Data Backup &amp; Restore</Link>,
          you can export all records at any time in JSON or CSV format, or use <strong className="text-foreground">Wipe All Data</strong> to
          permanently erase local browser storage and (optionally) your synced server database.
        </p>
      </section>

      <footer className="pt-4 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
        <span>openCalory (MIT License)</span>
        <Link href="/terms" className="text-foreground hover:underline underline-offset-2">
          Terms &amp; Non-Medical Disclaimer →
        </Link>
      </footer>
    </main>
  );
}
