import { NextResponse } from 'next/server';
import {
  NO_STORE_HEADERS,
  SYNC_SESSION_COOKIE,
  SYNC_SESSION_MAX_AGE_SECONDS,
  createSyncSessionToken,
  isSyncAuthConfigured,
  isSyncRequestAuthenticated,
  isSyncServerLockedUnconfigured,
  verifyPassphrase,
} from '@/lib/auth/sync-auth';
import { shouldUseSecureCookie } from '@/lib/auth/request-origin';
import { requireJsonMutationGuards } from '@/lib/auth/request-guards';
import { isServerLocalOnlyEnv } from '@/lib/config/server-local-only';
import { requireRateLimit } from '@/lib/security/rate-limit';
import { recordSecurityAuditEvent, runDiagnosedRoute } from '@/lib/server-diagnostics';

export const dynamic = 'force-dynamic';

export async function GET(request?: Request) {
  return runDiagnosedRoute('auth_session', () => handleGet(request), {
    signal: request?.signal,
  });
}

async function handleGet(request?: Request) {
  if (isServerLocalOnlyEnv()) {
    return NextResponse.json(
      {
        authRequired: false,
        authenticated: false,
        unconfiguredLock: false,
        localOnly: true,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const unconfiguredLock = isSyncServerLockedUnconfigured();
  const authRequired = isSyncAuthConfigured() || unconfiguredLock;
  const authenticated = isSyncRequestAuthenticated(request);

  return NextResponse.json(
    { authRequired, authenticated, unconfiguredLock },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export async function POST(request: Request) {
  return runDiagnosedRoute('auth_session', () => handlePost(request), {
    signal: request.signal,
  });
}

async function handlePost(request: Request) {
  const rateLimitError = await requireRateLimit(request, 'auth');
  if (rateLimitError) return rateLimitError;

  const guardError = requireJsonMutationGuards(request, { requireJsonBody: true });
  if (guardError) return guardError;

  if (isSyncServerLockedUnconfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: 'SYNC_ACCESS_KEY is not configured on this server',
        code: 'SYNC_KEY_REQUIRED',
        authRequired: true,
        authenticated: false,
        unconfiguredLock: true,
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!isSyncAuthConfigured()) {
    return NextResponse.json(
      { ok: true, authRequired: false, authenticated: true, unconfiguredLock: false },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json(
      { ok: false, error: 'Request body must be a JSON object' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { passphrase } = body as { passphrase?: unknown };
  if (typeof passphrase !== 'string' || !verifyPassphrase(passphrase)) {
    recordSecurityAuditEvent('auth_failure', { status: 401, outcome: 'credentials' });
    return NextResponse.json(
      {
        ok: false,
        error: 'Invalid passphrase',
        authRequired: true,
        authenticated: false,
      },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  recordSecurityAuditEvent('auth_success', { status: 200, outcome: 'ok' });
  const token = createSyncSessionToken();
  const response = NextResponse.json(
    { ok: true, authRequired: true, authenticated: true },
    { status: 200, headers: NO_STORE_HEADERS }
  );
  response.cookies.set(SYNC_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SYNC_SESSION_MAX_AGE_SECONDS,
    secure: shouldUseSecureCookie(request),
  });
  return response;
}

export async function DELETE(request?: Request) {
  return runDiagnosedRoute('auth_session', () => handleDelete(request), {
    signal: request?.signal,
  });
}

async function handleDelete(request?: Request) {
  const guardError = requireJsonMutationGuards(request, { requireJsonBody: false });
  if (guardError) return guardError;

  const unconfiguredLock = isSyncServerLockedUnconfigured();
  const authRequired = isSyncAuthConfigured() || unconfiguredLock;
  const response = NextResponse.json(
    { ok: true, authRequired, authenticated: !authRequired, unconfiguredLock },
    { status: 200, headers: NO_STORE_HEADERS }
  );
  response.cookies.set(SYNC_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
    secure: shouldUseSecureCookie(request),
  });
  return response;
}
