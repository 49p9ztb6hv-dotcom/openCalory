'use client';

import React from 'react';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { useLocalOnlyConfig } from '@/lib/config/local-only';

function isAnalyticsEnvEnabled(): boolean {
  const raw = process.env.NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS?.trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

/**
 * Privacy-first telemetry wrapper: disabled by default on all self-hosted deployments.
 * Mounts Vercel Analytics & Speed Insights ONLY when explicitly opted in via
 * NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS=true AND Local-Only Mode is inactive.
 */
export function OptionalVercelAnalytics() {
  const { isLocalOnly } = useLocalOnlyConfig();
  if (!isAnalyticsEnvEnabled() || isLocalOnly) {
    return null;
  }
  return (
    <>
      <Analytics />
      <SpeedInsights />
    </>
  );
}
