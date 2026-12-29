import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createSyncSessionToken,
  isSyncAuthConfigured,
  isSyncRequestAuthenticated,
  isSyncServerLockedUnconfigured,
  isUnauthenticatedSelfhostAllowed,
  requireSyncAuth,
  SYNC_SESSION_COOKIE,
} from '@/lib/auth/sync-auth';
import { GET as syncSessionGet, POST as syncSessionPost } from '@/app/api/auth/sync-session/route';
import { GET as suiteStatusGet } from '@/app/api/suite/status/route';
import { GET as weightStatusGet } from '@/app/api/weight/status/route';

describe('sync-auth fail-closed behavior', () => {
  const originalSyncKey = process.env.SYNC_ACCESS_KEY;
  const originalAllowUnauth = process.env.ALLOW_UNAUTHENTICATED_SELFHOST;
  const originalLocalOnly = process.env.LOCAL_ONLY;

  beforeEach(() => {
    delete process.env.SYNC_ACCESS_KEY;
    delete process.env.ALLOW_UNAUTHENTICATED_SELFHOST;
    delete process.env.LOCAL_ONLY;
  });

  afterEach(() => {
    if (originalSyncKey === undefined) delete process.env.SYNC_ACCESS_KEY;
    else process.env.SYNC_ACCESS_KEY = originalSyncKey;

    if (originalAllowUnauth === undefined) delete process.env.ALLOW_UNAUTHENTICATED_SELFHOST;
    else process.env.ALLOW_UNAUTHENTICATED_SELFHOST = originalAllowUnauth;

    if (originalLocalOnly === undefined) delete process.env.LOCAL_ONLY;
    else process.env.LOCAL_ONLY = originalLocalOnly;
  });

  it('fails closed with 403 SYNC_KEY_REQUIRED when SYNC_ACCESS_KEY and ALLOW_UNAUTHENTICATED_SELFHOST are unset', async () => {
    expect(isSyncAuthConfigured()).toBe(false);
    expect(isUnauthenticatedSelfhostAllowed()).toBe(false);
    expect(isSyncServerLockedUnconfigured()).toBe(true);
    expect(isSyncRequestAuthenticated(new Request('http://localhost/api/db/sync'))).toBe(false);

    const res = requireSyncAuth(new Request('http://localhost/api/db/sync'));
    expect(res?.status).toBe(403);
    expect(await res?.json()).toMatchObject({
      ok: false,
      code: 'SYNC_KEY_REQUIRED',
      authRequired: true,
    });
  });

  it('allows unauthenticated requests only when ALLOW_UNAUTHENTICATED_SELFHOST=true', () => {
    process.env.ALLOW_UNAUTHENTICATED_SELFHOST = 'true';
    expect(isUnauthenticatedSelfhostAllowed()).toBe(true);
    expect(isSyncServerLockedUnconfigured()).toBe(false);
    expect(requireSyncAuth(new Request('http://localhost/api/db/sync'))).toBeNull();
  });

  it('enforces 401 when SYNC_ACCESS_KEY is configured and accepts valid Bearer or session cookie', async () => {
    process.env.SYNC_ACCESS_KEY = 'super-secret-passphrase';
    expect(isSyncServerLockedUnconfigured()).toBe(false);

    const unauth = requireSyncAuth(new Request('http://localhost/api/db/sync'));
    expect(unauth?.status).toBe(401);

    const bearerReq = new Request('http://localhost/api/db/sync', {
      headers: { authorization: 'Bearer super-secret-passphrase' },
    });
    expect(requireSyncAuth(bearerReq)).toBeNull();

    const token = createSyncSessionToken();
    const cookieReq = new Request('http://localhost/api/db/sync', {
      headers: { cookie: `${SYNC_SESSION_COOKIE}=${token}` },
    });
    expect(requireSyncAuth(cookieReq)).toBeNull();
  });

  it('protects GET /api/suite/status and GET /api/weight/status with requireSyncAuth', async () => {
    const suiteRes = await suiteStatusGet(new Request('http://localhost/api/suite/status'));
    expect(suiteRes.status).toBe(403);
    expect(await suiteRes.json()).toMatchObject({ ok: false, code: 'SYNC_KEY_REQUIRED' });

    const weightRes = await weightStatusGet(new Request('http://localhost/api/weight/status'));
    expect(weightRes.status).toBe(403);
    expect(await weightRes.json()).toMatchObject({ ok: false, code: 'SYNC_KEY_REQUIRED' });
  });

  it('GET and POST /api/auth/sync-session expose unconfiguredLock=true when unset', async () => {
    const getRes = await syncSessionGet(new Request('http://localhost/api/auth/sync-session'));
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({
      authRequired: true,
      authenticated: false,
      unconfiguredLock: true,
    });

    const postRes = await syncSessionPost(
      new Request('http://localhost/api/auth/sync-session', {
        method: 'POST',
        headers: {
          origin: 'http://localhost',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ passphrase: 'anything' }),
      })
    );
    expect(postRes.status).toBe(403);
    expect(await postRes.json()).toMatchObject({
      ok: false,
      code: 'SYNC_KEY_REQUIRED',
      unconfiguredLock: true,
    });
  });
});
