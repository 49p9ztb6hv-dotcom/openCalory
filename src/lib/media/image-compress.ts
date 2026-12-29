const DEFAULT_MAX_COMPRESSED_BYTES = 1_500_000;

interface DecodedImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  dispose: () => void;
}

async function decodeImageFallback(file: Blob): Promise<DecodedImageSource> {
  const objectUrl = URL.createObjectURL(file);
  return new Promise<DecodedImageSource>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width || 1,
        height: img.naturalHeight || img.height || 1,
        dispose: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to decode image for compression'));
    };
    img.src = objectUrl;
  });
}

async function decodeImage(file: Blob): Promise<DecodedImageSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap as CanvasImageSource,
        width: bitmap.width,
        height: bitmap.height,
        dispose: () => bitmap.close?.(),
      };
    } catch {
      // Fall through to HTMLImageElement fallback (e.g. older Safari/WebKit formats)
    }
  }
  return decodeImageFallback(file);
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const b64Len = dataUrl.length - commaIdx - 1;
  return Math.floor((b64Len * 3) / 4);
}

/**
 * Compresses an image blob into a JPEG Data URL (re-encoding through canvas to strip
 * EXIF metadata), resizing if width/height exceeds maxWidth and iteratively lowering
 * quality/dimensions until the result fits within maxBytes.
 */
export async function compressImageToJpeg(
  file: Blob,
  maxWidth = 1024,
  quality = 0.8,
  maxBytes = DEFAULT_MAX_COMPRESSED_BYTES
): Promise<string> {
  const decoded = await decodeImage(file);
  try {
    let width = decoded.width;
    let height = decoded.height;
    const maxDim = Math.max(width, height);
    if (maxDim > maxWidth) {
      const scale = maxWidth / maxDim;
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement('canvas');
    const qualitySteps = Array.from(
      new Set([quality, 0.72, 0.6, 0.5, 0.4].filter((q) => q > 0 && q <= quality))
    );

    let lastDataUrl = '';
    for (let scaleAttempt = 0; scaleAttempt < 3; scaleAttempt++) {
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas 2D context is not available');
      }
      ctx.drawImage(decoded.source, 0, 0, width, height);

      for (const q of qualitySteps) {
        const dataUrl = canvas.toDataURL('image/jpeg', q);
        lastDataUrl = dataUrl;
        if (estimateDataUrlBytes(dataUrl) <= maxBytes) {
          return dataUrl;
        }
      }

      width = Math.max(320, Math.round(width * 0.75));
      height = Math.max(320, Math.round(height * 0.75));
    }

    return lastDataUrl;
  } finally {
    decoded.dispose();
  }
}
