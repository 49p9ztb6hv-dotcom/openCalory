import { NextResponse } from 'next/server';
import {
  getServerAiConfig,
  callVisionChatCompletionWithMeta,
  sanitizeError,
  AiServiceError,
} from '@/lib/ai/openai-compat';
import { NO_STORE_HEADERS, requireSyncAuth } from '@/lib/auth/sync-auth';
import { requireRateLimit } from '@/lib/security/rate-limit';
import { requireNotServerLocalOnly } from '@/lib/config/server-local-only';
import {
  outcomeFromHttpStatus,
  runDiagnosedRoute,
  type DiagnosticFailure,
} from '@/lib/server-diagnostics';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const AI_HEALTH_CACHE_TTL_MS = 60_000;
let cachedProbe: {
  key: string;
  expiresAt: number;
  payload: { configured: boolean; model: string; reachable: boolean; error?: string };
} | null = null;

export async function GET(request?: Request) {
  let probeFailure: DiagnosticFailure | undefined;

  return runDiagnosedRoute(
    'ai_health',
    async () => {
      const localOnlyError = requireNotServerLocalOnly();
      if (localOnlyError) return localOnlyError;

      const authError = requireSyncAuth(request);
      if (authError) return authError;

      const rateLimitError = await requireRateLimit(request, 'aiHealth');
      if (rateLimitError) return rateLimitError;

      const config = getServerAiConfig();

      const headers = NO_STORE_HEADERS;

      let mode: string | null = null;
      let force = false;
      if (request) {
        try {
          const params = new URL(request.url).searchParams;
          mode = params.get('mode');
          force = params.get('force') === '1' || params.get('force') === 'true';
        } catch {
          // ignore invalid URL
        }
      }

      if (!config.isConfigured) {
        return NextResponse.json(
          {
            configured: false,
            model: '',
            reachable: false,
          },
          { status: 200, headers }
        );
      }

      if (mode === 'config') {
        return NextResponse.json(
          {
            configured: true,
            model: config.model,
            reachable: null,
            mode: 'config',
          },
          { status: 200, headers }
        );
      }

      const cacheKey = `${config.baseUrl}|${config.model}`;
      if (!force && cachedProbe && cachedProbe.key === cacheKey && cachedProbe.expiresAt > Date.now()) {
        return NextResponse.json(
          { ...cachedProbe.payload, cached: true },
          { status: 200, headers }
        );
      }

      try {
        // Perform a lightweight probe (with parallel ping across fallback candidates if configured)
        const result = await callVisionChatCompletionWithMeta(
          [{ role: 'user', content: 'Respond with OK' }],
          { timeoutMs: 20_000, responseFormat: false, noRetry: true }
        );

        const payload = {
          configured: true,
          model: result.model,
          reachable: true,
        };
        cachedProbe = {
          key: cacheKey,
          expiresAt: Date.now() + AI_HEALTH_CACHE_TTL_MS,
          payload,
        };

        return NextResponse.json(payload, { status: 200, headers });
      } catch (err: unknown) {
        const mapped =
          err instanceof AiServiceError
            ? outcomeFromHttpStatus(err.status, request?.signal?.aborted)
            : request?.signal?.aborted
              ? 'cancelled'
              : 'upstream_error';
        probeFailure = mapped === 'ok' ? 'upstream_error' : mapped;
        const rawMsg = err instanceof Error ? err.message : String(err);
        const safeError = sanitizeError(rawMsg, config.apiKeys, config.customHeaders);

        const payload = {
          configured: true,
          model: config.model,
          reachable: false,
          error: safeError,
        };
        cachedProbe = {
          key: cacheKey,
          expiresAt: Date.now() + Math.min(15_000, AI_HEALTH_CACHE_TTL_MS),
          payload,
        };

        return NextResponse.json(payload, { status: 200, headers });
      }
    },
    {
      signal: request?.signal,
      classifyOutcome: (res) =>
        probeFailure ?? outcomeFromHttpStatus(res.status, request?.signal?.aborted),
    }
  );
}
