import { NextResponse } from 'next/server';
import { hasValidRequestOrigin } from './request-origin';
import { NO_STORE_HEADERS } from './sync-auth';

export interface MutationGuardOptions {
  /** Allow non-browser Bearer-authenticated calls without an Origin header. */
  allowBearerWithoutOrigin?: boolean;
  /** Require Content-Type: application/json (default: true). */
  requireJsonBody?: boolean;
}

function hasBearerAuthHeader(request: Request): boolean {
  const auth = request.headers.get('authorization');
  return Boolean(auth && /^Bearer\s+\S+/i.test(auth.trim()));
}

function isJsonContentType(request: Request): boolean {
  const ct = request.headers.get('content-type');
  if (!ct) return false;
  const mediaType = ct.split(';')[0]?.trim().toLowerCase();
  return mediaType === 'application/json' || mediaType?.endsWith('+json') === true;
}

/**
 * Enforces CSRF same-origin validation and strict JSON Content-Type on
 * state-changing API routes.
 */
export function requireJsonMutationGuards(
  request?: Request,
  options?: MutationGuardOptions
): NextResponse | null {
  if (!request) {
    return null;
  }

  const skipOriginForBearer =
    Boolean(options?.allowBearerWithoutOrigin) &&
    hasBearerAuthHeader(request) &&
    request.headers.get('origin') === null;

  if (!skipOriginForBearer && !hasValidRequestOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid origin' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (options?.requireJsonBody !== false && !isJsonContentType(request)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Content-Type must be application/json',
        code: 'UNSUPPORTED_MEDIA_TYPE',
      },
      { status: 415, headers: NO_STORE_HEADERS }
    );
  }

  return null;
}
