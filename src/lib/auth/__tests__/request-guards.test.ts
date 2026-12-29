import { describe, expect, it } from 'vitest';
import { requireJsonMutationGuards } from '@/lib/auth/request-guards';

describe('requireJsonMutationGuards', () => {
  it('rejects cross-origin POST with 403', async () => {
    const req = new Request('https://app.example/api/db/sync', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        'content-type': 'application/json',
      },
    });
    const res = requireJsonMutationGuards(req);
    expect(res?.status).toBe(403);
    expect(await res?.json()).toMatchObject({ ok: false, error: 'Invalid origin' });
  });

  it('rejects non-JSON Content-Type with 415', async () => {
    const req = new Request('https://app.example/api/db/sync', {
      method: 'POST',
      headers: {
        origin: 'https://app.example',
        'content-type': 'text/plain',
      },
    });
    const res = requireJsonMutationGuards(req);
    expect(res?.status).toBe(415);
    expect(await res?.json()).toMatchObject({
      ok: false,
      error: 'Content-Type must be application/json',
    });
  });

  it('accepts same-origin application/json; charset=utf-8 POST', () => {
    const req = new Request('https://app.example/api/db/sync', {
      method: 'POST',
      headers: {
        origin: 'https://app.example',
        'content-type': 'application/json; charset=utf-8',
      },
    });
    expect(requireJsonMutationGuards(req)).toBeNull();
  });

  it('allows Bearer-authenticated non-browser JSON POST without Origin when enabled', () => {
    const req = new Request('https://app.example/api/db/sync', {
      method: 'POST',
      headers: {
        authorization: 'Bearer my-passphrase',
        'content-type': 'application/json',
      },
    });
    expect(requireJsonMutationGuards(req, { allowBearerWithoutOrigin: true })).toBeNull();
  });

  it('allows DELETE without Content-Type when requireJsonBody is false', () => {
    const req = new Request('https://app.example/api/auth/sync-session', {
      method: 'DELETE',
      headers: {
        origin: 'https://app.example',
      },
    });
    expect(requireJsonMutationGuards(req, { requireJsonBody: false })).toBeNull();
  });
});
