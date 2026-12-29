import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearRateLimitStoreForTests,
  RATE_LIMIT_POLICIES,
  requireRateLimit,
} from '@/lib/security/rate-limit';

describe('requireRateLimit', () => {
  beforeEach(() => {
    clearRateLimitStoreForTests();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces auth bucket (10 / 15m) and returns 429 with Retry-After and X-RateLimit headers', async () => {
    const makeReq = () =>
      new Request('http://localhost/api/auth/sync-session', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.5' },
      });

    for (let i = 0; i < RATE_LIMIT_POLICIES.auth.limit; i++) {
      expect(await requireRateLimit(makeReq(), 'auth')).toBeNull();
    }

    const blocked = await requireRateLimit(makeReq(), 'auth');
    expect(blocked?.status).toBe(429);
    expect(Number(blocked?.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(blocked?.headers.get('X-RateLimit-Limit')).toBe('10');
    expect(blocked?.headers.get('X-RateLimit-Remaining')).toBe('0');
    expect(blocked?.headers.get('Cache-Control')).toContain('no-store');
    expect(await blocked?.json()).toMatchObject({ ok: false, code: 'RATE_LIMITED' });
  });

  it('isolates separate client IPs and enforces AI bucket (20 / 10m)', async () => {
    const reqA = () =>
      new Request('http://localhost/api/ai/meal-scan', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.1' },
      });
    const reqB = () =>
      new Request('http://localhost/api/ai/meal-scan', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.2' },
      });

    for (let i = 0; i < RATE_LIMIT_POLICIES.ai.limit; i++) {
      expect(await requireRateLimit(reqA(), 'ai')).toBeNull();
    }
    expect((await requireRateLimit(reqA(), 'ai'))?.status).toBe(429);
    expect(await requireRateLimit(reqB(), 'ai')).toBeNull();
  });

  it('uses Upstash Redis REST pipeline when configured', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify([{ result: 11 }, { result: 1 }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const res = await requireRateLimit(
      new Request('http://localhost/api/auth/sync-session', {
        headers: { 'x-forwarded-for': '192.0.2.99' },
      }),
      'auth'
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(res?.status).toBe(429);
  });
});
