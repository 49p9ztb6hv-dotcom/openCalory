export interface SecurityHeaderEntry {
  key: string;
  value: string;
}

function parseOriginSafe(rawUrl: string | undefined): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

function isBoolTrue(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

export function buildContentSecurityPolicy(
  env: Record<string, string | undefined> = process.env
): string {
  const vercelAnalyticsEnabled = isBoolTrue(env.NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS);
  const catalogOrigin = parseOriginSafe(env.NEXT_PUBLIC_CATALOG_URL);
  const sentryOrigin = parseOriginSafe(env.NEXT_PUBLIC_SENTRY_DSN);

  const scriptSrc = ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'"];
  const connectSrc = [
    "'self'",
    'https://world.openfoodfacts.org',
    'https://api.nal.usda.gov',
  ];

  if (vercelAnalyticsEnabled) {
    scriptSrc.push('https://va.vercel-scripts.com');
    connectSrc.push('https://vitals.vercel-insights.com', 'https://va.vercel-scripts.com');
  }
  if (catalogOrigin && !connectSrc.includes(catalogOrigin)) {
    connectSrc.push(catalogOrigin);
  }
  if (sentryOrigin && !connectSrc.includes(sentryOrigin)) {
    connectSrc.push(sentryOrigin);
  }

  return [
    "default-src 'self'",
    `script-src ${scriptSrc.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    `connect-src ${connectSrc.join(' ')}`,
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; ');
}

export function buildGlobalSecurityHeaders(
  env: Record<string, string | undefined> = process.env
): SecurityHeaderEntry[] {
  const headers: SecurityHeaderEntry[] = [
    {
      key: 'X-Content-Type-Options',
      value: 'nosniff',
    },
    {
      key: 'Referrer-Policy',
      value: 'strict-origin-when-cross-origin',
    },
    {
      key: 'X-Frame-Options',
      value: 'DENY',
    },
    {
      key: 'Permissions-Policy',
      value: 'camera=(self), geolocation=(), microphone=(), payment=(), usb=()',
    },
    {
      key: 'Strict-Transport-Security',
      value: 'max-age=63072000; includeSubDomains',
    },
    {
      key: 'Content-Security-Policy',
      value: buildContentSecurityPolicy(env),
    },
  ];

  if (env.VERCEL_ENV === 'preview' || isBoolTrue(env.NOINDEX)) {
    headers.push({
      key: 'X-Robots-Tag',
      value: 'noindex, nofollow',
    });
  }

  return headers;
}
