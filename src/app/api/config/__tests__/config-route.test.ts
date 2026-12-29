import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as configGet } from '@/app/api/config/route';
import { GET as syncSessionGet } from '@/app/api/auth/sync-session/route';
import { GET as catalogGet } from '@/app/api/foods/catalog/route';
import { NextRequest } from 'next/server';

describe('Task 8: GET /api/config & /api/foods/catalog bundled redirect', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.SYNC_ACCESS_KEY;
    delete process.env.ALLOW_UNAUTHENTICATED_SELFHOST;
    delete process.env.LOCAL_ONLY;
    delete process.env.NEXT_PUBLIC_LOCAL_ONLY;
    delete process.env.NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS;
    delete process.env.NEXT_PUBLIC_CATALOG_URL;
    delete process.env.FOOD_CATALOG_DIR;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('returns runtime config with Cache-Control: no-store and analyticsEnabled=false by default', async () => {
    const res = await configGet(new Request('http://localhost/api/config'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(await res.json()).toEqual({
      serverLocalOnly: false,
      syncKeyConfigured: false,
      allowUnauthenticatedSelfhost: false,
      analyticsEnabled: false,
      authRequired: true,
      authenticated: false,
      unconfiguredLock: true,
    });
  });

  it('enables analyticsEnabled only when NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS=true and not LOCAL_ONLY', async () => {
    process.env.NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS = 'true';
    const res1 = await configGet(new Request('http://localhost/api/config'));
    expect((await res1.json()).analyticsEnabled).toBe(true);

    process.env.LOCAL_ONLY = 'true';
    const res2 = await configGet(new Request('http://localhost/api/config'));
    const body2 = await res2.json();
    expect(body2.serverLocalOnly).toBe(true);
    expect(body2.analyticsEnabled).toBe(false);
  });

  it('GET /api/auth/sync-session returns authRequired=false when LOCAL_ONLY=true even if SYNC_ACCESS_KEY is set', async () => {
    process.env.LOCAL_ONLY = 'true';
    process.env.SYNC_ACCESS_KEY = 'super-secret-passphrase';
    const res = await syncSessionGet(new Request('http://localhost/api/auth/sync-session'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      authRequired: false,
      authenticated: false,
      unconfiguredLock: false,
      localOnly: true,
    });
  });

  it('/api/foods/catalog 307-redirects to /data/food-catalog.db.gz when bundled public file is active', async () => {
    const res = await catalogGet(new NextRequest('http://localhost/api/foods/catalog'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('/data/food-catalog.db.gz');
  });
});
