import { NextRequest, NextResponse } from 'next/server';
import { getActiveCatalogManifest } from '@/lib/foods/catalog-paths';
import { requireRateLimit } from '@/lib/security/rate-limit';

export const runtime = 'nodejs';

export async function GET(request?: NextRequest) {
  if (request) {
    const rateLimitError = await requireRateLimit(request, 'foodProxy');
    if (rateLimitError) return rateLimitError;
  }

  const manifest = await getActiveCatalogManifest();
  if (!manifest) {
    return NextResponse.json(
      { error: 'Food catalog manifest not found.' },
      { status: 404 }
    );
  }

  return NextResponse.json(manifest, {
    status: 200,
    headers: {
      'Cache-Control': 'public, max-age=300',
    },
  });
}
