import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS } from '@/lib/auth/sync-auth';
import { isServerLocalOnlyEnv } from '@/lib/config/local-only';
import { validateServerEnv } from '@/lib/config/env';
import { getLibsqlClient, getServerDbStatus } from '@/lib/db/server-db';
import pkg from '../../../../package.json';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const PROCESS_STARTED_AT = Date.now();
let envCheckedOnce = false;

export async function GET() {
  if (!envCheckedOnce) {
    envCheckedOnce = true;
    const envCheck = validateServerEnv();
    if (!envCheck.ok) {
      console.warn(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'warn',
          event: 'server_env_validation_warning',
          warnings: envCheck.warnings,
        })
      );
    }
  }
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
