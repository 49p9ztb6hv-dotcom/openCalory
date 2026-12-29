import { z } from 'zod';
import { assertServerOnly } from './assert-server-only';

assertServerOnly('src/lib/config/env.ts');

function optionalUrl(label: string, allowedProtocols: string[] = ['http:', 'https:']) {
  return z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .superRefine((val, ctx) => {
      if (!val) return;
      try {
        const parsed = new URL(val);
        if (!allowedProtocols.includes(parsed.protocol)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${label} uses unsupported protocol "${parsed.protocol}" (expected ${allowedProtocols.join(', ')})`,
          });
        }
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} is not a valid URL`,
        });
      }
    });
}

function optionalTimeoutMs(label: string) {
  return z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .superRefine((val, ctx) => {
      if (!val) return;
      const n = Number(val);
      if (!Number.isFinite(n) || n < 5_000 || n > 3_600_000) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} must be a number between 5000 and 3600000`,
        });
      }
    });
}

const ServerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).optional(),
  LOCAL_ONLY: z.string().optional(),
  SYNC_ACCESS_KEY: z.string().optional(),
  ALLOW_UNAUTHENTICATED_SELFHOST: z.string().optional(),
  TURSO_DATABASE_URL: optionalUrl('TURSO_DATABASE_URL', ['libsql:', 'https:', 'http:', 'file:', 'wss:', 'ws:']),
  TURSO_AUTH_TOKEN: z.string().optional(),
  AI_BASE_URL: optionalUrl('AI_BASE_URL', ['http:', 'https:']),
  AI_API_KEY: z.string().optional(),
  AI_MODEL: z.string().optional(),
  AI_OVERALL_TIMEOUT_MS: optionalTimeoutMs('AI_OVERALL_TIMEOUT_MS'),
  AI_INACTIVITY_TIMEOUT_MS: optionalTimeoutMs('AI_INACTIVITY_TIMEOUT_MS'),
  AI_TIMEOUT_MS: optionalTimeoutMs('AI_TIMEOUT_MS'),
  UPSTASH_REDIS_REST_URL: optionalUrl('UPSTASH_REDIS_REST_URL', ['https:', 'http:']),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  OPENLYFT_BASE_URL: optionalUrl('OPENLYFT_BASE_URL', ['http:', 'https:']),
  OPENCALORY_PUBLIC_ORIGIN: optionalUrl('OPENCALORY_PUBLIC_ORIGIN', ['http:', 'https:']),
  OPENCALORY_PUBLIC_URL: optionalUrl('OPENCALORY_PUBLIC_URL', ['http:', 'https:']),
  USDA_API_KEY: z.string().optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).optional(),
});

export interface ServerEnvValidationResult {
  ok: boolean;
  warnings: string[];
  hasUpstashRedis: boolean;
  hasSyncAccessKey: boolean;
  hasTursoCloud: boolean;
}

export function validateServerEnv(
  env: Record<string, string | undefined> = process.env
): ServerEnvValidationResult {
  const warnings: string[] = [];
  const parsed = ServerEnvSchema.safeParse(env);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      warnings.push(`${issue.path.join('.') || 'env'}: ${issue.message}`);
    }
  }

  const hasUpstashUrl = Boolean(env.UPSTASH_REDIS_REST_URL?.trim());
  const hasUpstashToken = Boolean(env.UPSTASH_REDIS_REST_TOKEN?.trim());
  if (hasUpstashUrl !== hasUpstashToken) {
    warnings.push('UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must both be set to enable Redis rate limiting');
  }

  const hasTursoUrl = Boolean(env.TURSO_DATABASE_URL?.trim());
  const isRemoteTurso = hasTursoUrl && !env.TURSO_DATABASE_URL!.trim().startsWith('file:');
  if (isRemoteTurso && !env.TURSO_AUTH_TOKEN?.trim()) {
    warnings.push('TURSO_DATABASE_URL points to a remote database without TURSO_AUTH_TOKEN');
  }

  return {
    ok: warnings.length === 0,
    warnings,
    hasUpstashRedis: hasUpstashUrl && hasUpstashToken,
    hasSyncAccessKey: Boolean(env.SYNC_ACCESS_KEY?.trim()),
    hasTursoCloud: isRemoteTurso && Boolean(env.TURSO_AUTH_TOKEN?.trim()),
  };
}
