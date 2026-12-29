import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS } from '@/lib/auth/sync-auth';
import { assertServerOnly } from '@/lib/config/assert-server-only';

assertServerOnly('src/lib/security/rate-limit.ts');

export interface RateLimitPolicy {
  limit: number;
  windowMs: number;
}

export const RATE_LIMIT_POLICIES = {
  auth: { limit: 10, windowMs: 15 * 60_000 },
  ai: { limit: 20, windowMs: 10 * 60_000 },
  aiHealth: { limit: 10, windowMs: 60_000 },
  foodProxy: { limit: 120, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitPolicyKey = keyof typeof RATE_LIMIT_POLICIES;

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSec: number;
}

const MAX_MEMORY_KEYS = 10_000;
const memoryBuckets = new Map<string, number[]>();

export function clearRateLimitStoreForTests(): void {
  memoryBuckets.clear();
}

export function extractClientIp(request?: Request): string {
  if (!request) return 'local';
  const candidates = [
    request.headers.get('x-vercel-forwarded-for'),
    request.headers.get('cf-connecting-ip'),
    request.headers.get('x-real-ip'),
    request.headers.get('x-forwarded-for'),
  ];
  for (const header of candidates) {
    if (!header) continue;
    const first = header.split(',')[0]?.trim();
    if (first && first.length <= 64) {
      return first;
    }
  }
  return 'local';
}

function checkMemoryRateLimit(
  bucketKey: string,
  policy: RateLimitPolicy,
  nowMs: number
): RateLimitResult {
  const cutoff = nowMs - policy.windowMs;
  const existing = memoryBuckets.get(bucketKey);
  const recent = existing ? existing.filter((ts) => ts > cutoff) : [];

  if (recent.length >= policy.limit) {
    const oldest = recent[0] ?? nowMs;
    const resetAtMs = oldest + policy.windowMs;
    memoryBuckets.set(bucketKey, recent);
    return {
      allowed: false,
      limit: policy.limit,
      remaining: 0,
      resetAtMs,
      retryAfterSec: Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000)),
    };
  }

  recent.push(nowMs);
  if (memoryBuckets.size >= MAX_MEMORY_KEYS && !memoryBuckets.has(bucketKey)) {
    const firstKey = memoryBuckets.keys().next().value;
    if (firstKey !== undefined) {
      memoryBuckets.delete(firstKey);
    }
  }
  memoryBuckets.set(bucketKey, recent);

  const oldest = recent[0] ?? nowMs;
  const resetAtMs = oldest + policy.windowMs;
  return {
    allowed: true,
    limit: policy.limit,
    remaining: Math.max(0, policy.limit - recent.length),
    resetAtMs,
    retryAfterSec: 0,
  };
}

async function checkUpstashRateLimit(
  bucketKey: string,
  policy: RateLimitPolicy,
  nowMs: number
): Promise<RateLimitResult | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;

  const windowBucket = Math.floor(nowMs / policy.windowMs);
  const redisKey = `opencalory:rl:${bucketKey}:${windowBucket}`;
  const resetAtMs = (windowBucket + 1) * policy.windowMs;
  const ttlMs = Math.max(1000, resetAtMs - nowMs);

  try {
    const res = await fetch(`${url.replace(/\/+$/, '')}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', redisKey],
        ['PEXPIRE', redisKey, ttlMs, 'NX'],
      ]),
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{ result?: unknown }>;
    const count = Number(data?.[0]?.result);
    if (!Number.isFinite(count)) return null;
    const allowed = count <= policy.limit;
    return {
      allowed,
      limit: policy.limit,
      remaining: Math.max(0, policy.limit - count),
      resetAtMs,
      retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000)),
    };
  } catch {
    return null;
  }
}

export async function checkRateLimit(
  request: Request | undefined,
  policyKey: RateLimitPolicyKey
): Promise<RateLimitResult> {
  const policy = RATE_LIMIT_POLICIES[policyKey];
  const nowMs = Date.now();
  const ip = extractClientIp(request);
  const bucketKey = `${policyKey}:${ip}`;

  const upstash = await checkUpstashRateLimit(bucketKey, policy, nowMs);
  if (upstash) return upstash;
  return checkMemoryRateLimit(bucketKey, policy, nowMs);
}

export async function requireRateLimit(
  request: Request | undefined,
  policyKey: RateLimitPolicyKey
): Promise<NextResponse | null> {
  const result = await checkRateLimit(request, policyKey);
  if (result.allowed) return null;

  return NextResponse.json(
    {
      ok: false,
      error: 'Too many requests. Please wait before retrying.',
      code: 'RATE_LIMITED',
    },
    {
      status: 429,
      headers: {
        ...NO_STORE_HEADERS,
        'Retry-After': String(result.retryAfterSec),
        'X-RateLimit-Limit': String(result.limit),
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(Math.ceil(result.resetAtMs / 1000)),
      },
    }
  );
}
