import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '@/app/manifest';

function readPngHeader(filePath: string): { width: number; height: number; colorType: number } {
  const buf = fs.readFileSync(filePath);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType: buf[25]!,
  };
}

describe('Task 12: PWA manifest, icon stack, /offline route, and SW v8 invariants', () => {
  it('manifest declares separate any and maskable icons, screenshots, and share_target', () => {
    const m = manifest();
    expect(m.icons?.some((i) => i.purpose === 'any' && i.src === '/icons/icon-512.png')).toBe(true);
    expect(
      m.icons?.some((i) => i.purpose === 'maskable' && i.src === '/icons/icon-512-maskable.png')
    ).toBe(true);
    expect(
      m.icons?.some((i) => i.purpose === 'maskable' && i.src === '/icons/icon-192-maskable.png')
    ).toBe(true);
    expect((m.screenshots ?? []).length).toBeGreaterThanOrEqual(2);
    expect(m.share_target).toBeDefined();
  });

  it('ships valid opaque 180x180 apple-touch-icon, 32x32 favicon, favicon.ico, and maskable icons', () => {
    const root = process.cwd();
    const apple = readPngHeader(path.join(root, 'public/icons/apple-touch-icon.png'));
    expect(apple).toEqual({ width: 180, height: 180, colorType: 2 });

    const fav32 = readPngHeader(path.join(root, 'public/icons/favicon-32x32.png'));
    expect(fav32).toEqual({ width: 32, height: 32, colorType: 2 });

    const m192 = readPngHeader(path.join(root, 'public/icons/icon-192-maskable.png'));
    expect(m192).toEqual({ width: 192, height: 192, colorType: 2 });

    const m512 = readPngHeader(path.join(root, 'public/icons/icon-512-maskable.png'));
    expect(m512).toEqual({ width: 512, height: 512, colorType: 2 });

    expect(fs.existsSync(path.join(root, 'public/favicon.ico'))).toBe(true);
    const desktopShot = readPngHeader(path.join(root, 'public/screenshots/desktop-home.png'));
    const mobileShot = readPngHeader(path.join(root, 'public/screenshots/mobile-home.png'));
    const m = manifest();
    const wide = m.screenshots?.find((s) => s.src === '/screenshots/desktop-home.png');
    const narrow = m.screenshots?.find((s) => s.src === '/screenshots/mobile-home.png');
    expect(wide?.sizes).toBe(`${desktopShot.width}x${desktopShot.height}`);
    expect(narrow?.sizes).toBe(`${mobileShot.width}x${mobileShot.height}`);
  });

  it('public/sw.js uses v8 caches, aborts Request inputs, precaches /offline, and gates skipWaiting behind SKIP_WAITING message', () => {
    const sw = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');
    expect(sw).toContain('opencalory-shell-v8');
    expect(sw).toContain('opencalory-rsc-v8');
    expect(sw).toContain('opencalory-wasm-v8');
    expect(sw).toContain("'/offline'");
    expect(sw).toContain("data.type === 'SKIP_WAITING'");
    expect(sw).not.toContain("const isStringInput = typeof input === 'string'");
    expect(sw).not.toContain('.then(() => self.skipWaiting())');
  });
});
