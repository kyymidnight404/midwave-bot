import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { normalizeUserText, segmentGraphemes } from './unicode.js';
import { registerUnicodeFontFallbacks } from './canvasFonts.js';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ABSEN_TEMPLATE_PATH = path.resolve(__dirname, '../../assets/absen_template.jpg');
export const ABSEN_ATTACHMENT_NAME = 'absen.png';

const AVATAR_FETCH_TIMEOUT_MS = 5_000;
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const FONT_FAMILY = 'DejaVu Sans';
const FONT_STACK = '"DejaVu Sans", "Noto Sans", "Noto Sans CJK SC", "Segoe UI", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

let fontsRegistered = false;

function ensureAbsenFontsRegistered() {
  if (fontsRegistered) return;
  registerUnicodeFontFallbacks(GlobalFonts);
  try {
    GlobalFonts.registerFromPath(require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf'), FONT_FAMILY);
    GlobalFonts.registerFromPath(require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf'), `${FONT_FAMILY} Bold`);
    fontsRegistered = true;
  } catch {
    // Fallback to runtime default sans-serif if font package is unavailable
  }
}

/**
 * Fetches a user's Discord avatar PNG buffer with size & timeout guards.
 * Returns null on failure so banner generation still succeeds with an initial fallback.
 *
 * @param {string | null | undefined} avatarUrl
 * @param {typeof fetch} [fetchFn]
 * @returns {Promise<Buffer | null>}
 */
export async function fetchAvatarBuffer(avatarUrl, fetchFn = globalThis.fetch) {
  if (!avatarUrl || typeof avatarUrl !== 'string' || typeof fetchFn !== 'function') {
    return null;
  }

  let parsed;
  try {
    parsed = new URL(avatarUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  try {
    const response = await fetchFn(parsed.toString(), {
      signal: AbortSignal.timeout(AVATAR_FETCH_TIMEOUT_MS),
    });
    if (!response?.ok) return null;

    const contentLength = Number(response.headers?.get?.('content-length') ?? 0);
    if (contentLength > MAX_AVATAR_BYTES) return null;

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0 || buffer.length > MAX_AVATAR_BYTES) {
      return null;
    }
    return buffer;
  } catch {
    return null;
  }
}

/**
 * Truncates text by grapheme cluster using `ctx.measureText()`.
 *
 * @param {import('@napi-rs/canvas').SKRSContext2D} ctx
 * @param {string} text
 * @param {number} maxWidth
 * @returns {string}
 */
export function truncateAbsenUsername(ctx, text, maxWidth) {
  const clean = normalizeUserText(text ?? 'User').replace(/[\r\n\t]+/g, ' ').trim() || 'User';
  if (ctx.measureText(clean).width <= maxWidth) {
    return clean;
  }

  const chars = segmentGraphemes(clean);
  const ellipsis = '...';
  while (chars.length > 0 && ctx.measureText(`${chars.join('')}${ellipsis}`).width > maxWidth) {
    chars.pop();
  }
  return chars.length > 0 ? `${chars.join('')}${ellipsis}` : ellipsis;
}

function drawStreakInFireball(ctx, width, height, streak) {
  const streakText = String(streak);
  const digits = streakText.length;
  const fontScale = digits === 1 ? 0.148 : digits === 2 ? 0.122 : digits === 3 ? 0.092 : 0.072;
  let fontSize = Math.round(height * fontScale);
  const maxFireWidth = width * 0.145;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.font = `bold ${fontSize}px ${FONT_STACK}`;
  while (fontSize > 20 && ctx.measureText(streakText).width > maxFireWidth) {
    fontSize -= 2;
    ctx.font = `bold ${fontSize}px ${FONT_STACK}`;
  }

  const centerX = width * 0.233;
  const centerY = height * 0.308;
  const extrudeX = Math.max(1, Math.round(fontSize * 0.02));
  const extrudeY = Math.max(2, Math.round(fontSize * 0.055));

  // Layer 1: Warm orange outer glow + drop shadow
  ctx.shadowColor = 'rgba(217, 70, 0, 0.8)';
  ctx.shadowBlur = Math.round(fontSize * 0.24);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.round(fontSize * 0.05);
  ctx.lineWidth = Math.max(3, Math.round(fontSize * 0.16));
  ctx.strokeStyle = '#EA580C';
  ctx.strokeText(streakText, centerX, centerY);

  // Layer 2: 3D amber-gold extrusion body
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.lineWidth = Math.max(2, Math.round(fontSize * 0.12));
  ctx.strokeStyle = '#F59E0B';
  ctx.strokeText(streakText, centerX + extrudeX, centerY + extrudeY);
  ctx.fillStyle = '#F59E0B';
  ctx.fillText(streakText, centerX + extrudeX, centerY + extrudeY);

  // Layer 3: Glossy white front face
  ctx.lineWidth = Math.max(1.5, Math.round(fontSize * 0.04));
  ctx.strokeStyle = '#FBBF24';
  ctx.strokeText(streakText, centerX, centerY);

  const faceGradient = ctx.createLinearGradient(0, centerY - fontSize * 0.5, 0, centerY + fontSize * 0.5);
  faceGradient.addColorStop(0, '#FFFFFF');
  faceGradient.addColorStop(0.75, '#FFFBEB');
  faceGradient.addColorStop(1, '#FEF3C7');
  ctx.fillStyle = faceGradient;
  ctx.fillText(streakText, centerX, centerY);
  ctx.restore();
}

function drawAvatarFallback(ctx, centerX, centerY, radius, username) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = '#1E293B';
  ctx.fill();

  const initial = segmentGraphemes(normalizeUserText(username || 'U').trim())[0]?.toUpperCase() || 'U';
  ctx.font = `bold ${Math.round(radius * 0.85)}px ${FONT_STACK}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initial, centerX, centerY);
  ctx.restore();
}

/**
 * Renders the dynamic daily check-in banner with streak in the fireball,
 * dynamic-width username pill, and circular avatar with white border.
 *
 * @param {{
 *   streak: number,
 *   username: string,
 *   avatarUrl?: string | null,
 *   avatarBuffer?: Buffer | null,
 *   templatePath?: string,
 *   fetchFn?: typeof fetch,
 * }} options
 * @returns {Promise<Buffer>}
 */
export async function renderAbsenBanner({
  streak,
  username,
  avatarUrl = null,
  avatarBuffer = null,
  templatePath = ABSEN_TEMPLATE_PATH,
  fetchFn = globalThis.fetch,
}) {
  ensureAbsenFontsRegistered();

  const [templateImg, resolvedAvatarBuf] = await Promise.all([
    loadImage(templatePath),
    avatarBuffer ? Promise.resolve(avatarBuffer) : fetchAvatarBuffer(avatarUrl, fetchFn),
  ]);

  const width = templateImg.width;
  const height = templateImg.height;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.drawImage(templateImg, 0, 0, width, height);

  // 1. Streak number centered inside the fireball
  drawStreakInFireball(ctx, width, height, streak);

  // 2. Dynamic name pill (bottom-left, emerging from behind avatar)
  const avatarRadius = Math.round(height * 0.094);
  const avatarCenterX = Math.round(width * 0.078);
  const avatarCenterY = Math.round(height * 0.847);

  const pillHeight = Math.round(height * 0.132);
  const pillX = avatarCenterX;
  const pillY = Math.round(avatarCenterY - pillHeight / 2);
  const pillRadius = Math.round(pillHeight * 0.24);
  const textStartX = avatarCenterX + avatarRadius + Math.round(width * 0.018);
  const pillRightPadding = 28;
  const maxPillRight = Math.round(width * 0.44);
  const maxTextWidth = Math.max(40, maxPillRight - textStartX - pillRightPadding);

  const nameFontSize = Math.round(height * 0.048);
  ctx.font = `bold ${nameFontSize}px ${FONT_STACK}`;
  const displayName = truncateAbsenUsername(ctx, username, maxTextWidth);
  const measuredTextWidth = ctx.measureText(displayName).width;

  const desiredPillWidth = Math.ceil((textStartX - pillX) + measuredTextWidth + pillRightPadding);
  const pillWidth = Math.min(maxPillRight - pillX, desiredPillWidth);

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillWidth, pillHeight, pillRadius);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(displayName, textStartX, avatarCenterY);
  ctx.restore();

  // 3. Circular avatar with white stroke at the left edge of the name pill
  let avatarImg = null;
  if (resolvedAvatarBuf) {
    try {
      avatarImg = await loadImage(resolvedAvatarBuf);
    } catch {
      avatarImg = null;
    }
  }

  if (avatarImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarCenterX, avatarCenterY, avatarRadius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(
      avatarImg,
      avatarCenterX - avatarRadius,
      avatarCenterY - avatarRadius,
      avatarRadius * 2,
      avatarRadius * 2,
    );
    ctx.restore();
  } else {
    drawAvatarFallback(ctx, avatarCenterX, avatarCenterY, avatarRadius, displayName);
  }

  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarCenterX, avatarCenterY, avatarRadius, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(3, Math.round(height * 0.007));
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();
  ctx.restore();

  return canvas.toBuffer('image/png');
}
