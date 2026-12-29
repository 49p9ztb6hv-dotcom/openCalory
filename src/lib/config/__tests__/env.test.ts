import { describe, it, expect } from 'vitest';
import { validateServerEnv } from '../env';

describe('validateServerEnv', () => {
  it('succeeds with zero env vars for local-only / offline-first mode', () => {
    const result = validateServerEnv({});
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(result.hasSyncAccessKey).toBe(false);
    expect(result.hasUpstashRedis).toBe(false);
  });

  it('flags malformed URLs and out-of-range AI timeout keys without throwing', () => {
    const result = validateServerEnv({
      AI_BASE_URL: 'not-a-url',
      AI_OVERALL_TIMEOUT_MS: '100',
      AI_INACTIVITY_TIMEOUT_MS: '50',
      OPENCALORY_PUBLIC_ORIGIN: 'ftp://bad.example.com',
      UPSTASH_REDIS_REST_URL: 'https://redis.example.com',
    });
    expect(result.ok).toBe(false);
    expect(result.warnings.some((w) => w.includes('AI_BASE_URL'))).toBe(true);
    expect(result.warnings.some((w) => w.includes('AI_OVERALL_TIMEOUT_MS'))).toBe(true);
    expect(result.warnings.some((w) => w.includes('AI_INACTIVITY_TIMEOUT_MS'))).toBe(true);
    expect(result.warnings.some((w) => w.includes('OPENCALORY_PUBLIC_ORIGIN'))).toBe(true);
    expect(result.warnings.some((w) => w.includes('UPSTASH_REDIS_REST_TOKEN'))).toBe(true);
  });

  it('accepts valid self-hosted configuration cleanly', () => {
    const result = validateServerEnv({
      NODE_ENV: 'production',
      SYNC_ACCESS_KEY: 'a-very-strong-passphrase',
      TURSO_DATABASE_URL: 'file:./data/opencalory.db',
      AI_BASE_URL: 'https://api.openai.com/v1',
      AI_OVERALL_TIMEOUT_MS: '120000',
      AI_INACTIVITY_TIMEOUT_MS: '45000',
      OPENCALORY_PUBLIC_ORIGIN: 'https://calory.example.com',
      LOG_LEVEL: 'info',
    });
    expect(result.ok).toBe(true);
    expect(result.hasSyncAccessKey).toBe(true);
  });
});
