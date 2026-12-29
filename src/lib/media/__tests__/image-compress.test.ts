import { afterEach, describe, expect, it, vi } from 'vitest';
import { compressImageToJpeg } from '@/lib/media/image-compress';

describe('compressImageToJpeg resilience & byte cap', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('falls back to HTMLImageElement when createImageBitmap fails and iteratively lowers quality to meet maxBytes', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('Unsupported format')));

    const createObjUrl = vi.fn().mockReturnValue('blob:mock-image');
    const revokeObjUrl = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createObjUrl,
      revokeObjectURL: revokeObjUrl,
    });

    class MockImage {
      naturalWidth = 1600;
      naturalHeight = 1200;
      onload: (() => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', MockImage);

    const drawImage = vi.fn();
    const toDataURL = vi.fn().mockImplementation((_mime: string, q: number) => {
      // Simulate large output at high quality, small output once quality <= 0.65
      const len = q > 0.7 ? 2_500_000 : 120_000;
      return `data:image/jpeg;base64,${'A'.repeat(len)}`;
    });

    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage }),
          toDataURL,
        } as unknown as HTMLCanvasElement;
      }
      return document.createElementNS('http://www.w3.org/1999/xhtml', tag);
    });

    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
    const result = await compressImageToJpeg(blob, 1024, 0.85, 1_500_000);

    expect(result.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(toDataURL.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(drawImage).toHaveBeenCalled();
    expect(revokeObjUrl).toHaveBeenCalledWith('blob:mock-image');
  });
});
