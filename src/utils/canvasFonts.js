import { existsSync } from 'node:fs';
import path from 'node:path';

const SYSTEM_FONT_CANDIDATES = Object.freeze({
  win32: [
    ['Noto Sans', 'NotoSans-Regular.ttf'],
    ['Noto Sans Arabic', 'NotoSansArabic-Regular.ttf'],
    ['Noto Sans CJK SC', 'msyh.ttc'],
    ['Segoe UI Emoji', 'seguiemj.ttf'],
    ['Yu Gothic', 'YuGothR.ttc'],
  ],
  linux: [
    ['Noto Sans', '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf'],
    ['Noto Sans Arabic', '/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf'],
    ['Noto Sans CJK SC', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'],
    ['Noto Color Emoji', '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf'],
  ],
  darwin: [
    ['Apple Color Emoji', '/System/Library/Fonts/Apple Color Emoji.ttc'],
    ['Noto Sans CJK SC', '/System/Library/Fonts/PingFang.ttc'],
    ['Noto Sans Arabic', '/System/Library/Fonts/Supplemental/GeezaPro.ttc'],
  ],
});

/** Register whichever platform fonts exist; missing fonts must never break image generation. */
export function registerUnicodeFontFallbacks(GlobalFonts) {
  const windowsFontsDir = process.env.WINDIR
    ? path.join(process.env.WINDIR, 'Fonts')
    : 'C:\\Windows\\Fonts';

  for (const [family, fontPath] of SYSTEM_FONT_CANDIDATES[process.platform] ?? []) {
    const resolvedPath = process.platform === 'win32' ? path.join(windowsFontsDir, fontPath) : fontPath;
    try {
      if (existsSync(resolvedPath)) GlobalFonts.registerFromPath(resolvedPath, family);
    } catch {
      // Keep rendering with the next registered/system fallback if this font cannot be loaded.
    }
  }
}
