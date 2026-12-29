import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(buffer) {
  if (!buffer.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('Invalid PNG signature');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatParts = [];

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatParts));
  const pixels = new Uint8Array(width * height * 4);
  const prevRow = new Uint8Array(stride);
  const curRow = new Uint8Array(stride);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    for (let x = 0; x < stride; x++) {
      const val = raw[rowStart + 1 + x];
      const a = x >= bpp ? curRow[x - bpp] : 0;
      const b = prevRow[x];
      const c = x >= bpp ? prevRow[x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paethPredictor(a, b, c)) & 0xff;
      curRow[x] = recon;
    }
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      const src = x * bpp;
      pixels[dst] = curRow[src];
      pixels[dst + 1] = curRow[src + 1];
      pixels[dst + 2] = curRow[src + 2];
      pixels[dst + 3] = bpp === 4 ? curRow[src + 3] : 255;
    }
    prevRow.set(curRow);
  }

  return { width, height, pixels };
}

function encodeOpaqueRgbPng(width, height, rgbaPixels) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const outRow = y * (stride + 1);
    raw[outRow] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dst = outRow + 1 + x * 3;
      raw[dst] = rgbaPixels[src];
      raw[dst + 1] = rgbaPixels[src + 1];
      raw[dst + 2] = rgbaPixels[src + 2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB opaque
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    PNG_SIG,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function resizeBilinear(src, targetW, targetH) {
  const out = new Uint8Array(targetW * targetH * 4);
  const scaleX = src.width / targetW;
  const scaleY = src.height / targetH;

  for (let y = 0; y < targetH; y++) {
    const sy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(src.height - 1, y0 + 1));
    const fy = Math.max(0, sy - y0);

    for (let x = 0; x < targetW; x++) {
      const sx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(src.width - 1, x0 + 1));
      const fx = Math.max(0, sx - x0);

      const i00 = (y0 * src.width + x0) * 4;
      const i10 = (y0 * src.width + x1) * 4;
      const i01 = (y1 * src.width + x0) * 4;
      const i11 = (y1 * src.width + x1) * 4;
      const dst = (y * targetW + x) * 4;

      for (let c = 0; c < 4; c++) {
        const top = src.pixels[i00 + c] * (1 - fx) + src.pixels[i10 + c] * fx;
        const bot = src.pixels[i01 + c] * (1 - fx) + src.pixels[i11 + c] * fx;
        out[dst + c] = Math.round(top * (1 - fy) + bot * fy);
      }
    }
  }
  return { width: targetW, height: targetH, pixels: out };
}

function compositeCenteredOnBg(innerImg, canvasSize, bgRgb) {
  const out = new Uint8Array(canvasSize * canvasSize * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = bgRgb[0];
    out[i + 1] = bgRgb[1];
    out[i + 2] = bgRgb[2];
    out[i + 3] = 255;
  }
  const offsetX = Math.floor((canvasSize - innerImg.width) / 2);
  const offsetY = Math.floor((canvasSize - innerImg.height) / 2);

  for (let y = 0; y < innerImg.height; y++) {
    for (let x = 0; x < innerImg.width; x++) {
      const srcIdx = (y * innerImg.width + x) * 4;
      const dstIdx = ((y + offsetY) * canvasSize + (x + offsetX)) * 4;
      const alpha = innerImg.pixels[srcIdx + 3] / 255;
      out[dstIdx] = Math.round(innerImg.pixels[srcIdx] * alpha + bgRgb[0] * (1 - alpha));
      out[dstIdx + 1] = Math.round(innerImg.pixels[srcIdx + 1] * alpha + bgRgb[1] * (1 - alpha));
      out[dstIdx + 2] = Math.round(innerImg.pixels[srcIdx + 2] * alpha + bgRgb[2] * (1 - alpha));
      out[dstIdx + 3] = 255;
    }
  }
  return { width: canvasSize, height: canvasSize, pixels: out };
}

function buildIcoFromPng(pngBuf, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(1, 4); // image count

  const dir = Buffer.alloc(16);
  dir[0] = size >= 256 ? 0 : size;
  dir[1] = size >= 256 ? 0 : size;
  dir[2] = 0;
  dir[3] = 0;
  dir.writeUInt16LE(1, 4); // color planes
  dir.writeUInt16LE(32, 6); // bits per pixel
  dir.writeUInt32LE(pngBuf.length, 8);
  dir.writeUInt32LE(22, 12); // data offset (6 + 16)

  return Buffer.concat([header, dir, pngBuf]);
}

function main() {
  const root = process.cwd();
  const iconsDir = path.join(root, 'public', 'icons');
  const srcPng = fs.readFileSync(path.join(iconsDir, 'icon-512.png'));
  const decoded = decodePng(srcPng);
  const bgRgb = [decoded.pixels[0], decoded.pixels[1], decoded.pixels[2]];

  // 180x180 opaque Apple Touch Icon
  const apple = compositeCenteredOnBg(resizeBilinear(decoded, 180, 180), 180, bgRgb);
  fs.writeFileSync(
    path.join(iconsDir, 'apple-touch-icon.png'),
    encodeOpaqueRgbPng(180, 180, apple.pixels)
  );

  // 32x32 favicon PNG + favicon.ico
  const fav32 = compositeCenteredOnBg(resizeBilinear(decoded, 32, 32), 32, bgRgb);
  const fav32Png = encodeOpaqueRgbPng(32, 32, fav32.pixels);
  fs.writeFileSync(path.join(iconsDir, 'favicon-32x32.png'), fav32Png);
  fs.writeFileSync(path.join(root, 'public', 'favicon.ico'), buildIcoFromPng(fav32Png, 32));

  // Maskable 192x192 and 512x512 icons (artwork centered strictly inside inner 68% safe zone)
  for (const size of [192, 512]) {
    const inner = Math.round(size * 0.68);
    const scaled = resizeBilinear(decoded, inner, inner);
    const maskable = compositeCenteredOnBg(scaled, size, bgRgb);
    fs.writeFileSync(
      path.join(iconsDir, `icon-${size}-maskable.png`),
      encodeOpaqueRgbPng(size, size, maskable.pixels)
    );
  }

  console.log(
    `[pwa-icons] Generated opaque icons with bg=rgb(${bgRgb.join(',')}) -> apple-touch-icon.png (180x180), favicon-32x32.png, favicon.ico, icon-192-maskable.png, icon-512-maskable.png`
  );
}

main();
