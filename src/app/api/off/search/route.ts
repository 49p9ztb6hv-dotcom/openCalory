import { NextRequest, NextResponse } from 'next/server';
import { OffSearchHttpError, searchOffIndexProducts } from '@/lib/foods/live-providers';
import { requireRateLimit } from '@/lib/security/rate-limit';
import { runDiagnosedRoute } from '@/lib/server-diagnostics';

const OFF_SEARCH_FIELDS = [
  'code',
  'product_name',
  'product_name_en',
  'generic_name',
  'brands',
  'brand_owner',
  'countries_tags',
  'nutriments',
  'product_quantity_unit',
  'serving_quantity_unit',
  'serving_quantity',
  'serving_size',
].join(',');

const REQUEST_TIMEOUT_MS = 8000;

export async function GET(request: NextRequest) {
  return runDiagnosedRoute('food_lookup', () => handleGet(request), {
    signal: request.signal,
  });
}

async function handleGet(request: NextRequest) {
  const rateLimitError = await requireRateLimit(request, 'foodProxy');
  if (rateLimitError) return rateLimitError;

  const { searchParams } = new URL(request.url);
  const query = (searchParams.get('query') ?? searchParams.get('q') ?? '').trim();

  if (!query) {
    return NextResponse.json(
      { error: 'Missing required search query parameter.' },
      { status: 400 }
    );
  }

  const countryParam = (searchParams.get('country') ?? 'world').toLowerCase();
  const country = countryParam === 'ph' ? 'ph' : 'world';
  const rawPageSize = Number(searchParams.get('page_size') ?? searchParams.get('pageSize') ?? '12');
  const pageSize = Number.isFinite(rawPageSize)
    ? Math.max(1, Math.min(50, Math.round(rawPageSize)))
    : 12;

  const host = country === 'ph' ? 'ph.openfoodfacts.org' : 'world.openfoodfacts.org';
  const targetUrl = new URL(`https://${host}/cgi/search.pl`);
  targetUrl.searchParams.set('search_terms', query);
  targetUrl.searchParams.set('search_simple', '1');
  targetUrl.searchParams.set('action', 'process');
  targetUrl.searchParams.set('json', '1');
  targetUrl.searchParams.set('page_size', String(pageSize));
  targetUrl.searchParams.set('fields', OFF_SEARCH_FIELDS);

  const controller = new AbortController();
  const onRequestAbort = () => controller.abort(request.signal.reason);
  if (request.signal.aborted) {
    controller.abort(request.signal.reason);
  } else {
    request.signal.addEventListener('abort', onRequestAbort, { once: true });
  }
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const offUserAgent =
    process.env.OPENFOODFACTS_USER_AGENT?.trim() ||
    'openCalory/0.5.1 (https://github.com/NathanP278/openCalory)';

  try {
    const upstreamRes = await fetch(targetUrl.toString(), {
      method: 'GET',
      headers: {
        'User-Agent': offUserAgent,
        Accept: 'application/json',
      },
      signal: controller.signal,
      next: { revalidate: 3600 },
    });

    if (!upstreamRes.ok) {
      if (upstreamRes.status >= 500 && !request.signal.aborted && !controller.signal.aborted) {
        const products = await searchOffIndexProducts(
          query,
          controller.signal,
          country === 'ph' ? 'ph' : undefined,
          Math.min(pageSize, 6)
        );
        return NextResponse.json(
          { products },
          {
            status: 200,
            headers: {
              'Cache-Control': 'public, max-age=3600, stale-while-revalidate=600',
              Vary: 'Accept-Encoding',
            },
          }
        );
      }

      return NextResponse.json(
        { ok: false, error: 'Open Food Facts upstream error.', code: 'OFF_UPSTREAM_ERROR' },
        { status: upstreamRes.status === 429 ? 429 : 502, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const data = await upstreamRes.json();
    return NextResponse.json(data, {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=600',
        Vary: 'Accept-Encoding',
      },
    });
  } catch (err) {
    if (err instanceof OffSearchHttpError) {
      return NextResponse.json(
        { error: `Open Food Facts upstream error: ${err.status}` },
        { status: err.status === 429 ? 429 : 502 }
      );
    }
    const isAbort = (err instanceof Error && err.name === 'AbortError') || controller.signal.aborted;
    return NextResponse.json(
      { error: isAbort ? 'Open Food Facts request timed out.' : 'Failed to fetch from Open Food Facts.' },
      { status: isAbort ? 504 : 502 }
    );
  } finally {
    clearTimeout(timeoutId);
    request.signal.removeEventListener('abort', onRequestAbort);
  }
}
