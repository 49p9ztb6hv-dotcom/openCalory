import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS } from '@/lib/auth/sync-auth';
import { isServerLocalOnlyEnv } from '@/lib/config/local-only';
import { getLibsqlClient, getServerDbStatus } from '@/lib/db/server-db';
import pkg from '../../../../package.json';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const PROCESS_STARTED_AT = Date.now();

export async function GET() {
  const serverLocalOnly = isServerLocalOnlyEnv();
  const dbStatus = getServerDbStatus();
  let dbOk = true;

  if (!serverLocalOnly && dbStatus.configured) {
    try {
      await getLibsqlClient().execute('SELECT 1');
    } catch {
      dbOk = false;
    }
  }

  const ok = serverLocalOnly || !dbStatus.configured || dbOk;
  return NextResponse.json(
    {
      ok,
      version: pkg.version,
      uptimeSec: Math.max(0, Math.floor((Date.now() - PROCESS_STARTED_AT) / 1000)),
      serverLocalOnly,
      db: {
        configured: dbStatus.configured,
        mode: dbStatus.mode,
        ok: dbOk,
      },
    },
    { status: ok ? 200 : 503, headers: NO_STORE_HEADERS }
  );
}
