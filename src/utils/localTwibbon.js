import fs from 'node:fs/promises';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { FRAMES } from '../config/frames.js';

const frameBufferCache = new Map();

async function loadFrameBuffer(filePath) {
  const resolvedPath = path.resolve(process.cwd(), filePath);
  if (frameBufferCache.has(resolvedPath)) {
    return frameBufferCache.get(resolvedPath);
  }
  const buffer = await fs.readFile(resolvedPath);
  frameBufferCache.set(resolvedPath, buffer);
  return buffer;
}

/**
 * Computes source crop coordinates (`cover` + `center`) for drawing `srcWidth x srcHeight`
 * into a target `dstWidth x dstHeight` bounding box without distortion.
 *
 * @param {number} srcWidth
 * @param {number} srcHeight
 * @param {number} dstWidth
 * @param {number} dstHeight
 */
export function computeCoverCropRect(srcWidth, srcHeight, dstWidth, dstHeight) {
  const srcRatio = srcWidth / srcHeight;
  const dstRatio = dstWidth / dstHeight;

  if (srcRatio > dstRatio) {
    const sWidth = srcHeight * dstRatio;
    return {
      sx: (srcWidth - sWidth) / 2,
      sy: 0,
      sWidth,
      sHeight: srcHeight,
    };
  }

  const sHeight = srcWidth / dstRatio;
  return {
    sx: 0,
    sy: (srcHeight - sHeight) / 2,
    sWidth: srcWidth,
    sHeight,
  };
}

/**
 * Composites a user photo buffer into the configured transparent hole of a local PNG frame
 * entirely in memory using `@napi-rs/canvas`.
 *
 * @param {{
 *   frameId: string,
 *   photoBuffer: Buffer,
 *   framesConfig?: Record<string, any>,
 * }} params
 * @returns {Promise<Buffer>}
 */
export async function renderLocalTwibbon({ frameId, photoBuffer, framesConfig = FRAMES }) {
  const frame = framesConfig?.[frameId];
  if (!frame) {
    throw new Error(`Frame twibbon \`${frameId}\` tidak ditemukan.`);
  }
  if (!Buffer.isBuffer(photoBuffer) || photoBuffer.length === 0) {
    throw new Error('Buffer foto tidak valid.');
  }

  const frameBuffer = await loadFrameBuffer(frame.filePath);
  const [frameImg, photoImg] = await Promise.all([loadImage(frameBuffer), loadImage(photoBuffer)]);

  if (!photoImg.width || !photoImg.height) {
    throw new Error('Dimensi foto tidak dapat dibaca.');
  }

  const canvasWidth = frame.canvasSize?.width ?? frameImg.width;
  const canvasHeight = frame.canvasSize?.height ?? frameImg.height;
  const hole = frame.hole ?? { x: 0, y: 0, width: canvasWidth, height: canvasHeight };

  const canvas = createCanvas(canvasWidth, canvasHeight);
  const ctx = canvas.getContext('2d');

  // 1. Draw user photo center-cropped ("cover") inside the clipped hole area
  const { sx, sy, sWidth, sHeight } = computeCoverCropRect(
    photoImg.width,
    photoImg.height,
    hole.width,
    hole.height,
  );
  ctx.save();
  ctx.beginPath();
  ctx.rect(hole.x, hole.y, hole.width, hole.height);
  ctx.clip();
  ctx.drawImage(photoImg, sx, sy, sWidth, sHeight, hole.x, hole.y, hole.width, hole.height);
  ctx.restore();

  // 2. Draw local transparent PNG frame on top
  ctx.drawImage(frameImg, 0, 0, canvasWidth, canvasHeight);

  return canvas.toBuffer('image/png');
}
