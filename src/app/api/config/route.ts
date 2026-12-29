import { NextResponse } from 'next/server';
import {
  NO_STORE_HEADERS,
  isSyncAuthConfigured,
  isSyncRequestAuthenticated,
  isSyncServerLockedUnconfigured,
  isUnauthenticatedSelfhostAllowed,
} from '@/lib/auth/sync-auth';
import { isServerLocalOnlyEnv } from '@/lib/config/local-only';

export const dynamic = 'force-dynamic';

function isAnalyticsOptedIn(): boolean {
  const raw = process.env.NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS?.trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

export async function GET(request?: Request) {
  const serverLocalOnly = isServerLocalOnlyEnv();
  const syncKeyConfigured = isSyncAuthConfigured();
  const allowUnauthenticatedSelfhost = isUnauthenticatedSelfhostAllowed();
  const unconfiguredLock = isSyncServerLockedUnconfigured();
  const authRequired = syncKeyConfigured || unconfiguredLock;
  const authenticated = isSyncRequestAuthenticated(request);
  const analyticsEnabled = !serverLocalOnly && isAnalyticsOptedIn();

  return NextResponse.json(
    {
      serverLocalOnly,
      syncKeyConfigured,
      allowUnauthenticatedSelfhost,
      analyticsEnabled,
      authRequired,
      authenticated,
      unconfiguredLock,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
