import { NextRequest, NextResponse } from 'next/server';
import { requireRateLimit } from '@/lib/security/rate-limit';
import { runDiagnosedRoute } from '@/lib/server-diagnostics';

const USDA_BASE_URL = 'https://api.nal.usda.gov/fdc/v1';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> | { path: string[] } }
): Promise<NextResponse> {
  return runDiagnosedRoute('food_lookup', () => handleGet(request, context), {
    signal: request.signal,
  });
}

async function handleGet(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> | { path: string[] } }
): Promise<NextResponse> {
  const rateLimitError = await requireRateLimit(request, 'foodProxy');
  if (rateLimitError) return rateLimitError;

  const resolvedParams =
    context.params instanceof Promise ? await context.params : context.params;
  const pathSegments = resolvedParams?.path || [];

  // Validation: Allow ONLY 'foods/search' and 'food/<numericId>'
  const isSearchPath =
    pathSegments.length === 2 &&
    pathSegments[0] === 'foods' &&
    pathSegments[1] === 'search';

  const isFoodDetailPath =
    pathSegments.length === 2 &&
    pathSegments[0] === 'food' &&
    typeof pathSegments[1] === 'string' &&
    /^\d+$/.test(pathSegments[1]);

  if (!isSearchPath && !isFoodDetailPath) {
    return NextResponse.json(
      { error: 'Invalid USDA API path. Allowed paths: foods/search, food/<numericId>' },
      { status: 400 }
    );
  }

  const apiKey = process.env.USDA_API_KEY || 'DEMO_KEY';

  let targetUrl: string;

  if (isSearchPath) {
    const url = new URL(request.url);
    const ALLOWED_QUERY_KEYS = new Set([
      'query',
      'dataType',
      'pageSize',
      'pageNumber',
      'sortBy',
      'sortOrder',
      'brandOwner',
      'format',
      'nutrients',
    ]);
    const searchParams = new URLSearchParams();
    url.searchParams.forEach((value, key) => {
      if (ALLOWED_QUERY_KEYS.has(key)) {
        searchParams.set(key, value.slice(0, 200));
      }
    });

    const rawPageSize = Number(searchParams.get('pageSize') ?? '25');
    const clampedPageSize = Number.isFinite(rawPageSize)
      ? Math.max(1, Math.min(50, Math.round(rawPageSize)))
      : 25;
    searchParams.set('pageSize', String(clampedPageSize));

    const rawPageNumber = Number(searchParams.get('pageNumber') ?? '1');
    if (searchParams.has('pageNumber')) {
      const clampedPage = Number.isFinite(rawPageNumber)
        ? Math.max(1, Math.min(100, Math.round(rawPageNumber)))
        : 1;
      searchParams.set('pageNumber', String(clampedPage));
    }

    // Preserve allowed dataType filter if requested, else default to Foundation,SR Legacy
    const ALLOWED_DATA_TYPES = new Set([
      'Foundation',
      'SR Legacy',
      'Survey (FNDDS)',
      'Branded',
    ]);
    const requestedTypes = (searchParams.get('dataType') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => ALLOWED_DATA_TYPES.has(s));
    searchParams.set(
      'dataType',
      requestedTypes.length > 0 ? requestedTypes.join(',') : 'Foundation,SR Legacy'
    );
    searchParams.set('api_key', apiKey);

    targetUrl = `${USDA_BASE_URL}/foods/search?${searchParams.toString()}`;
  } else {
    const fdcId = pathSegments[1];
    targetUrl = `${USDA_BASE_URL}/food/${fdcId}?api_key=${encodeURIComponent(apiKey)}`;
  }

  try {
    const upstreamRes = await fetch(targetUrl, {
      signal: AbortSignal.timeout(8000),
    });
    if (!upstreamRes.ok) {
      const mappedStatus = upstreamRes.status >= 500 ? 502 : upstreamRes.status;
      return NextResponse.json(
        {
          ok: false,
          error: 'Upstream USDA API request failed.',
          code: 'USDA_UPSTREAM_ERROR',
        },
        {
          status: mappedStatus,
          headers: { 'Cache-Control': 'no-store' },
        }
      );
    }

    const data = await upstreamRes.json();
    return NextResponse.json(data, {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=86400',
        Vary: 'Accept-Encoding',
      },
    });
  } catch (err: unknown) {
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError');
    return NextResponse.json(
      {
        ok: false,
        error: isTimeout
          ? 'Upstream USDA request timed out.'
          : 'Failed to communicate with USDA API.',
        code: isTimeout ? 'USDA_TIMEOUT' : 'USDA_NETWORK_ERROR',
      },
      {
        status: isTimeout ? 504 : 502,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }
}
