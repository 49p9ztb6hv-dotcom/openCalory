import { NextResponse } from 'next/server';
import { getServerAiConfig, callVisionChatCompletion, AiServiceError } from '@/lib/ai/openai-compat';
import { parseAiJsonResponse, AiLabelOcrResponseSchema } from '@/lib/ai/schemas';
import { validateImageDataUrl } from '@/lib/ai/safety';
import { NO_STORE_HEADERS, requireSyncAuth } from '@/lib/auth/sync-auth';
import { requireJsonMutationGuards } from '@/lib/auth/request-guards';
import { requireRateLimit } from '@/lib/security/rate-limit';
import { requireNotServerLocalOnly } from '@/lib/config/server-local-only';
import { runDiagnosedRoute } from '@/lib/server-diagnostics';

export const maxDuration = 240;

export async function POST(request: Request) {
  return runDiagnosedRoute('ai_label_ocr', () => handlePost(request), {
    signal: request.signal,
  });
}

async function handlePost(request: Request) {
  const localOnlyError = requireNotServerLocalOnly();
  if (localOnlyError) return localOnlyError;

  const authError = requireSyncAuth(request);
  if (authError) return authError;

  const rateLimitError = await requireRateLimit(request, 'ai');
  if (rateLimitError) return rateLimitError;

  const guardError = requireJsonMutationGuards(request, {
    allowBearerWithoutOrigin: true,
  });
  if (guardError) return guardError;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json(
      { error: 'Request body must be a JSON object' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { imageDataUrl } = body as { imageDataUrl?: string };

  const imgCheck = validateImageDataUrl(typeof imageDataUrl === 'string' ? imageDataUrl : '');
  if (!imgCheck.ok) {
    return NextResponse.json(
      { error: imgCheck.error },
      { status: imgCheck.status, headers: NO_STORE_HEADERS }
    );
  }
  const safeImageUrl = imageDataUrl!.trim();

  const config = getServerAiConfig();
  if (!config.isConfigured) {
    return NextResponse.json(
      { error: 'AI service is not configured. Please set server environment variables.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const systemPrompt = [
    'Output JSON immediately without extended thinking.',
    'Extract nutrition facts from the nutrition label image: optional name, optional brand, servingSize (>0), servingUnit ("g"|"ml"|"serving"), calories, protein, carbs, fat, and optional fiber, sodiumMg, potassiumMg, calciumMg, ironMg, vitaminCMg, sugarG, addedSugarG, saturatedFatG, cholesterolMg, caffeineMg, alcoholG per serving.',
    'Omit optional fields if not visible on the label (do not use null). Use "g", "ml", or "serving" for servingUnit.',
    'Return ONLY a compact JSON object (NOT an array):',
    '{"name":"Product Name","brand":"Brand","servingSize":30,"servingUnit":"g","calories":150,"protein":5,"carbs":25,"fat":3,"fiber":2,"sodiumMg":140,"sugarG":8,"addedSugarG":6,"saturatedFatG":1,"cholesterolMg":15}',
  ].join('\n');

  try {
    const rawAiOutput = await callVisionChatCompletion(
      [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Extract the nutrition facts label from this image.' },
            {
              type: 'image_url',
              image_url: {
                url: safeImageUrl,
              },
            },
          ],
        },
      ],
      {
        temperature: 0,
        maxTokens: 1500,
        signal: request.signal,
      }
    );

    const parsed = parseAiJsonResponse(rawAiOutput, AiLabelOcrResponseSchema);
    return NextResponse.json(parsed, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    if (err instanceof AiServiceError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status, headers: NO_STORE_HEADERS }
      );
    }
    const message = err instanceof Error ? err.message : 'Failed to scan nutrition label';
    return NextResponse.json(
      { error: message },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }
}
