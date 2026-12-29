import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms & Non-Medical Disclaimer — openCalory',
  description: 'Terms of use and non-medical nutritional estimate disclaimer for openCalory.',
};

export default function TermsPage() {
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
          Terms of Use &amp; Non-Medical Disclaimer
        </h1>
        <p className="text-xs text-muted-foreground">
          Self-Hosted Open-Source Nutrition Tracking Software
        </p>
      </header>

      <section className="rounded-xl bg-surface-sub border border-border p-4 sm:p-5 space-y-2 text-sm">
        <h2 className="text-base font-semibold text-foreground">
          Important Non-Medical &amp; Nutritional Estimate Disclaimer
        </h2>
        <p className="text-muted-foreground leading-relaxed">
          openCalory is provided strictly for general informational and personal self-tracking purposes.
          It is <strong className="text-foreground">not a medical device</strong> and does not provide medical,
          clinical, diagnostic, or dietetic advice. Calorie targets, adaptive TDEE estimates, macro/micronutrient
          breakdowns, and AI-assisted meal or label estimates are approximations and may contain inaccuracies.
          Always consult a qualified physician or registered dietitian before making medical or therapeutic dietary decisions.
        </p>
      </section>

      <section className="space-y-3 text-sm text-muted-foreground leading-relaxed">
        <h2 className="text-base font-semibold text-foreground">1. AI Estimates &amp; Allergen Safety</h2>
        <p>
          Optional AI meal scans, label OCR, and meal ideas rely on third-party or self-hosted vision/language models
          configured by the instance operator. Always verify portion weights, nutrition labels, and allergen ingredients
          personally before consuming or logging foods—especially if you have severe food allergies or medical conditions.
        </p>
      </section>

      <section className="space-y-3 text-sm text-muted-foreground leading-relaxed">
        <h2 className="text-base font-semibold text-foreground">2. Open-Source License &amp; Warranty</h2>
        <p>
          openCalory source code is distributed under the MIT License &ldquo;as is&rdquo;, without warranty of any kind.
          Bundled open nutrition catalog artifacts are distributed under ODbL-1.0 as documented in the repository&apos;s{' '}
          <code className="font-mono text-xs text-foreground">NOTICE</code> and{' '}
          <code className="font-mono text-xs text-foreground">DATA_LICENSES.md</code> files.
        </p>
      </section>

      <section className="space-y-3 text-sm text-muted-foreground leading-relaxed">
        <h2 className="text-base font-semibold text-foreground">3. Self-Host Operator Responsibility</h2>
        <p>
          Because openCalory is self-hosted, the person deploying an instance is solely responsible for securing
          their server environment, configuring <code className="font-mono text-xs text-foreground">SYNC_ACCESS_KEY</code>,
          maintaining database backups, and complying with applicable local privacy regulations.
        </p>
      </section>

      <footer className="pt-4 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
        <span>openCalory (MIT License)</span>
        <Link href="/privacy" className="text-foreground hover:underline underline-offset-2">
          Privacy Policy →
        </Link>
      </footer>
    </main>
  );
}
