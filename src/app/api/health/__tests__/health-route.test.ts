import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as healthGet } from '@/app/api/health/route';
import * as serverDb from '@/lib/db/server-db';

describe('Task 13: GET /api/health', () => {
  const originalLocalOnly = process.env.LOCAL_ONLY;

  beforeEach(() => {
    delete process.env.LOCAL_ONLY;
    serverDb.resetServerDbForTests();
  });

  afterEach(() => {
    if (originalLocalOnly === undefined) delete process.env.LOCAL_ONLY;
    else process.env.LOCAL_ONLY = originalLocalOnly;
    vi.restoreAllMocks();
    serverDb.resetServerDbForTests();
  });

  it('returns 200 with version, uptimeSec, serverLocalOnly, db status, and no-store header', async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      serverLocalOnly: false,
      db: { configured: true, ok: true },
    });
    expect(typeof body.version).toBe('string');
    expect(typeof body.uptimeSec).toBe('number');
    expect(JSON.stringify(body)).not.toContain('TOKEN');
    expect(JSON.stringify(body)).not.toContain('SECRET');
  });

  it('returns 503 when configured database fails SELECT 1 check', async () => {
    vi.spyOn(serverDb, 'getLibsqlClient').mockReturnValue({
      execute: vi.fn().mockRejectedValue(new Error('DB offline')),
    } as unknown as ReturnType<typeof serverDb.getLibsqlClient>);

    const res = await healthGet();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.db.ok).toBe(false);
  });
});
