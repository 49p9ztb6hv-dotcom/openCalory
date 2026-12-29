import { NextRequest, NextResponse } from 'next/server';
import { requireRateLimit } from '@/lib/security/rate-limit';
import { runDiagnosedRoute } from '@/lib/server-diagnostics';

const OFF_BASE_URL = 'https://world.openfoodfacts.org/api/v2/product';
const OFF_FIELDS =
  'product_name,product_name_en,generic_name,brands,brand_owner,nutriments,product_quantity_unit,serving_quantity_unit,serving_quantity,serving_size';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ barcode: string }> | { barcode: string } }
): Promise<NextResponse> {
  return runDiagnosedRoute('food_lookup', () => handleGet(request, context), {
    signal: request.signal,
  });
}

async function handleGet(
  request: NextRequest,
  context: { params: Promise<{ barcode: string }> | { barcode: string } }
): Promise<NextResponse> {
  const rateLimitError = await requireRateLimit(request, 'foodProxy');
  if (rateLimitError) return rateLimitError;

  const resolvedParams =
    context.params instanceof Promise ? await context.params : context.params;
  const rawBarcode = resolvedParams?.barcode || '';
  const barcode = rawBarcode.trim();

  // Validate barcode: 4 to 18 numeric digits
  if (!/^\d{4,18}$/.test(barcode)) {
    return NextResponse.json(
      { error: 'Invalid barcode format. Expected 4 to 18 numeric digits.' },
      {
        status: 400,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }

  const targetUrl = `${OFF_BASE_URL}/${encodeURIComponent(barcode)}.json?fields=${OFF_FIELDS}`;

  const offUserAgent =
    process.env.OPENFOODFACTS_USER_AGENT?.trim() ||
    'openCalory/0.6.0 (https://github.com/NathanP278/openCalory)';

  try {
    const upstreamRes = await fetch(targetUrl, {
      headers: {
        'User-Agent': offUserAgent,
      },
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(8000),
    });

    if (!upstreamRes.ok) {
      const mappedStatus = upstreamRes.status >= 500 ? 502 : upstreamRes.status;
      return NextResponse.json(
        {
          ok: false,
          error: 'Open Food Facts upstream request failed.',
          code: 'OFF_UPSTREAM_ERROR',
        },
        {
          status: mappedStatus,
          headers: { 'Cache-Control': 'no-store' },
        }
      );
    }

    const data = await upstreamRes.json();

    if (data && typeof data === 'object' && (data as { status?: number }).status === 1) {
      return NextResponse.json(data, {
        status: 200,
        headers: {
          'Cache-Control': 'public, max-age=86400',
          Vary: 'Accept-Encoding',
        },
      });
    }

    // Status === 0 (product not found) or missing status
    return NextResponse.json(data, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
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
          ? 'Upstream Open Food Facts request timed out'
          : 'Failed to communicate with Open Food Facts API',
        code: isTimeout ? 'OFF_TIMEOUT' : 'OFF_NETWORK_ERROR',
      },
      {
        status: isTimeout ? 504 : 502,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }
}
