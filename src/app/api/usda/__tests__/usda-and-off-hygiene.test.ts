import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as usdaGet } from '@/app/api/usda/[...path]/route';
import { GET as offBarcodeGet } from '@/app/api/off/[barcode]/route';
import { GET as offSearchGet } from '@/app/api/off/search/route';

describe('Task 9: USDA & OFF upstream hygiene and error sanitization', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('clamps USDA pageSize to 50 and strips unknown query params', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ foods: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const req = new NextRequest(
      'http://localhost/api/usda/foods/search?query=chicken&pageSize=9999&evilParam=inject&api_key=spoof'
    );
    const res = await usdaGet(req, { params: { path: ['foods', 'search'] } });
    expect(res.status).toBe(200);
    expect(res.headers.get('vary')).toContain('Accept-Encoding');

    const calledUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(calledUrl.searchParams.get('pageSize')).toBe('50');
    expect(calledUrl.searchParams.get('evilParam')).toBeNull();
    expect(calledUrl.searchParams.get('api_key')).not.toBe('spoof');
  });

  it('sanitizes upstream 500 error bodies on USDA and OFF without leaking raw details', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<html>Internal secret stack trace: DB_PASSWORD=123</html>', { status: 500 })
      )
    );

    const usdaRes = await usdaGet(
      new NextRequest('http://localhost/api/usda/foods/search?query=apple'),
      { params: { path: ['foods', 'search'] } }
    );
    expect(usdaRes.status).toBe(502);
    const usdaBody = await usdaRes.json();
    expect(JSON.stringify(usdaBody)).not.toContain('DB_PASSWORD');
    expect(usdaBody.details).toBeUndefined();

    const offRes = await offBarcodeGet(
      new NextRequest('http://localhost/api/off/4800016644801'),
      { params: { barcode: '4800016644801' } }
    );
    expect(offRes.status).toBe(502);
    const offBody = await offRes.json();
    expect(JSON.stringify(offBody)).not.toContain('DB_PASSWORD');
    expect(offBody.details).toBeUndefined();
  });

  it('sends valid GitHub openCalory User-Agent (not opencalory.local) to OFF search and barcode', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ products: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await offSearchGet(new NextRequest('http://localhost/api/off/search?q=oats'));
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers['User-Agent']).toContain('openCalory/');
    expect(headers['User-Agent']).not.toContain('opencalory.local');
    expect(headers['User-Agent']).toContain('github.com/NathanP278/openCalory');
  });
});
