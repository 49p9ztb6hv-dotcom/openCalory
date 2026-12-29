import { describe, expect, it } from 'vitest';
import {
  buildContentSecurityPolicy,
  buildGlobalSecurityHeaders,
} from '@/lib/security/headers';

describe('buildGlobalSecurityHeaders', () => {
  it('emits baseline security headers and WASM/camera-compatible CSP', () => {
    const headers = Object.fromEntries(
      buildGlobalSecurityHeaders({}).map((h) => [h.key, h.value])
    );
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Permissions-Policy']).toContain('camera=(self)');
    expect(headers['Permissions-Policy']).toContain('geolocation=()');
    expect(headers['Permissions-Policy']).toContain('microphone=()');
    expect(headers['Strict-Transport-Security']).toContain('max-age=63072000');
    expect(headers['Content-Security-Policy']).toContain("'wasm-unsafe-eval'");
    expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(headers['Content-Security-Policy']).toContain("object-src 'none'");
    expect(headers['Content-Security-Policy']).toContain("base-uri 'self'");
    expect(headers['Content-Security-Policy']).not.toContain('va.vercel-scripts.com');
    expect(headers['X-Robots-Tag']).toBeUndefined();
  });

  it('adds X-Robots-Tag: noindex on Vercel preview or NOINDEX=true', () => {
    const preview = Object.fromEntries(
      buildGlobalSecurityHeaders({ VERCEL_ENV: 'preview' }).map((h) => [h.key, h.value])
    );
    expect(preview['X-Robots-Tag']).toBe('noindex, nofollow');

    const explicit = Object.fromEntries(
      buildGlobalSecurityHeaders({ NOINDEX: 'true' }).map((h) => [h.key, h.value])
    );
    expect(explicit['X-Robots-Tag']).toBe('noindex, nofollow');
  });

  it('includes optional catalog origin, Sentry origin, and Vercel Analytics only when configured', () => {
    const csp = buildContentSecurityPolicy({
      NEXT_PUBLIC_CATALOG_URL: 'https://cdn.example.org/food-catalog.db.gz',
      NEXT_PUBLIC_SENTRY_DSN: 'https://public@o12345.ingest.sentry.io/42',
      NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS: 'true',
    });
    expect(csp).toContain('https://cdn.example.org');
    expect(csp).toContain('https://o12345.ingest.sentry.io');
    expect(csp).toContain('https://va.vercel-scripts.com');
  });
});
