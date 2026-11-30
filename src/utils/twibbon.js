import axios from 'axios';
import * as cheerio from 'cheerio';
import sharp from 'sharp';
import {
  assertSafeRemoteHost,
  createPinnedAgent,
  validateMediaUrl,
} from '../services/downloader/platform.js';

export const TWIBBON_MAX_BYTES = 15 * 1024 * 1024;
export const TWIBBON_MAX_DIMENSION = 4096;
export const TWIBBON_TIMEOUT_MS = 15_000;
export const TWIBBON_MAX_REDIRECTS = 5;
export const TWIBBON_RESULT_FILENAME = 'twibbon-result.png';

const TWIBBONIZE_CDN_PNG_REGEX =
  /https:\/\/(?:assets|cdn|frame\.cdn|media|images|storage)\.twibbonize\.com\/[^\s"'<>\\]+\.png(?:\?[^\s"'<>\\]*)?/gi;
const TWIBBONIZE_ANY_PNG_REGEX =
  /https:\/\/(?:[a-z0-9-]+\.)*twibbonize\.com\/[^\s"'<>\\]+\.png(?:\?[^\s"'<>\\]*)?/gi;
const TWIBBONIZE_MANUAL_FALLBACK_MSG =
  'Gagal mengambil frame PNG otomatis dari Twibbonize (halaman mungkin terproteksi Cloudflare atau tidak menyertakan link PNG langsung). ' +
  'Silakan buka halaman Twibbonize di browser, klik kanan pada gambar frame -> "Copy Image Address", lalu gunakan link .png tersebut pada `!twb <link_png>`.';
const ALLOWED_USER_CONTENT_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
const ALLOWED_USER_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Checks whether a hostname is a Twibbonize campaign web host (`twibbonize.com` or `www.twibbonize.com`).
 *
 * @param {string} hostname
 * @returns {boolean}
 */
export function isTwibbonizeCampaignHost(hostname) {
  const host = String(hostname ?? '').toLowerCase();
  return host === 'twibbonize.com' || host === 'www.twibbonize.com';
}

/**
 * Checks whether a URL should be scraped as a Twibbonize HTML campaign page.
 * Returns `false` for CDN subdomains (like `frame.cdn.twibbonize.com`) and direct image files.
 *
 * @param {string} hostname
 * @param {string} pathname
 * @returns {boolean}
 */
export function shouldScrapeTwibbonizePage(hostname, pathname = '') {
  if (!isTwibbonizeCampaignHost(hostname)) {
    return false;
  }
  return !/\.(png|jpe?g|webp)$/i.test(String(pathname ?? ''));
}

/**
 * Validates that a user-provided URL is a safe external HTTP(S) URL (blocking localhost/private IPs).
 *
 * @param {string} rawUrl
 * @returns {{ normalizedUrl: string, hostname: string, urlObj: URL }}
 */
export function validateSafeTwibbonUrl(rawUrl) {
  const checked = validateMediaUrl(rawUrl);
  return {
    normalizedUrl: checked.normalizedUrl,
    hostname: checked.hostname,
    urlObj: new URL(checked.normalizedUrl),
  };
}

/**
 * Performs an SSRF-safe HTTP request via `axios` by validating DNS resolution and pinning
 * the resolved IP on every redirect hop.
 *
 * @param {string} rawUrl
 * @param {{
 *   method?: 'GET' | 'HEAD',
 *   responseType?: 'text' | 'arraybuffer',
 *   maxBytes?: number,
 *   timeoutMs?: number,
 *   axiosInstance?: typeof axios,
 *   lookupFn?: Function,
 * }} [options]
 */
export async function safeAxiosRequest(rawUrl, options = {}) {
  const {
    method = 'GET',
    responseType = 'arraybuffer',
    maxBytes = TWIBBON_MAX_BYTES,
    timeoutMs = TWIBBON_TIMEOUT_MS,
    axiosInstance = axios,
    lookupFn,
  } = options;

  let currentUrl = validateSafeTwibbonUrl(rawUrl).normalizedUrl;

  for (let hop = 0; hop <= TWIBBON_MAX_REDIRECTS; hop += 1) {
    const { urlObj, hostname } = validateSafeTwibbonUrl(currentUrl);
    const resolved = await assertSafeRemoteHost(hostname, lookupFn ? { lookupFn } : {});
    const agent = createPinnedAgent(hostname, resolved, urlObj.protocol);

    const response = await axiosInstance.request({
      url: urlObj.toString(),
      method,
      responseType,
      timeout: timeoutMs,
      maxRedirects: 0,
      maxContentLength: maxBytes,
      maxBodyLength: maxBytes,
      httpAgent: urlObj.protocol === 'http:' ? agent : undefined,
      httpsAgent: urlObj.protocol === 'https:' ? agent : undefined,
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
        Accept:
          responseType === 'text'
            ? 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'
            : 'image/png,image/webp,image/*,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
        Referer: isTwibbonizeCampaignHost(hostname) ? 'https://www.twibbonize.com/' : `${urlObj.origin}/`,
        'Cache-Control': 'no-cache',
      },
      validateStatus: (status) => status >= 200 && status < 400,
    });

    if (response.status >= 300 && response.status < 400 && response.headers?.location) {
      const nextUrl = new URL(response.headers.location, urlObj).toString();
      currentUrl = validateSafeTwibbonUrl(nextUrl).normalizedUrl;
      continue;
    }

    return {
      url: currentUrl,
      status: response.status,
      headers: response.headers ?? {},
      data: response.data,
    };
  }

  throw new Error('Terlalu banyak redirect saat mengakses URL frame.');
}

function normalizeEscapedHtmlUrls(text) {
  return String(text ?? '')
    .replace(/\\u002[fF]/g, '/')
    .replace(/\\\//g, '/')
    .replace(/\\"/g, '"');
}

function pickBestTwibbonizePng(candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return null;
  }
  const unique = [...new Set(candidates)];
  const preferred = unique.find((url) => !/\/(favicon|logo|avatar|icon)[^/]*\.png/i.test(url));
  return preferred ?? unique[0];
}

function isCloudflareOrBlockPage(html) {
  const lower = String(html ?? '').toLowerCase();
  return (
    lower.includes('cf-browser-verification') ||
    lower.includes('cdn-cgi/challenge-platform') ||
    lower.includes('just a moment...') ||
    lower.includes('attention required! | cloudflare') ||
    lower.includes('enable javascript and cookies to continue')
  );
}

/**
 * Extracts the direct PNG frame URL from Twibbonize campaign HTML across
 * `__NEXT_DATA__`, Next.js App Router (`self.__next_f`), meta tags (`og:image`), and raw HTML.
 *
 * @param {string} html
 * @returns {string}
 */
export function extractTwibbonizePngFromHtml(html) {
  if (typeof html !== 'string' || !html.trim()) {
    throw new Error('Halaman Twibbonize kosong atau gagal dimuat.');
  }

  const $ = cheerio.load(html);
  const sources = [
    $('script#__NEXT_DATA__').html() || $('script#__NEXT_DATA__').text() || '',
    $('script')
      .map((_, el) => $(el).html() || $(el).text() || '')
      .get()
      .join('\n'),
    html,
  ];

  for (const rawSource of sources) {
    if (!rawSource) continue;
    const normalized = normalizeEscapedHtmlUrls(rawSource);
    const cdnMatch = pickBestTwibbonizePng(normalized.match(TWIBBONIZE_CDN_PNG_REGEX));
    if (cdnMatch) return cdnMatch;

    const anyMatch = pickBestTwibbonizePng(normalized.match(TWIBBONIZE_ANY_PNG_REGEX));
    if (anyMatch) return anyMatch;
  }

  const metaImage =
    $('meta[property="og:image"]').attr('content') ||
    $('meta[name="twitter:image"]').attr('content') ||
    '';
  if (metaImage && /\.png(\?|$)/i.test(metaImage) && /^https:\/\//i.test(metaImage)) {
    return metaImage.trim();
  }

  if (isCloudflareOrBlockPage(html)) {
    throw new Error(TWIBBONIZE_MANUAL_FALLBACK_MSG);
  }

  throw new Error(TWIBBONIZE_MANUAL_FALLBACK_MSG);
}

function assertPngContentType(headers) {
  const rawType = String(headers?.['content-type'] ?? headers?.['Content-Type'] ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (!rawType.includes('image/png')) {
    throw new Error(
      `URL frame harus bertipe image/png (diterima: ${rawType || 'tidak diketahui'}).`,
    );
  }
}

/**
 * Resolves a direct PNG URL or Twibbonize campaign URL into a verified `image/png` frame URL.
 *
 * @param {string} rawUrl
 * @param {{ axiosInstance?: typeof axios, lookupFn?: Function }} [options]
 * @returns {Promise<string>}
 */
export async function resolveFrameUrl(rawUrl, options = {}) {
  const { normalizedUrl, hostname, urlObj } = validateSafeTwibbonUrl(rawUrl);
  let targetPngUrl = normalizedUrl;

  if (!/\.png$/i.test(urlObj.pathname) && shouldScrapeTwibbonizePage(hostname, urlObj.pathname)) {
    let pageRes;
    try {
      pageRes = await safeAxiosRequest(normalizedUrl, {
        method: 'GET',
        responseType: 'text',
        axiosInstance: options.axiosInstance,
        lookupFn: options.lookupFn,
      });
    } catch (err) {
      const status = err?.response?.status;
      if (status === 403 || status === 429 || status === 503) {
        throw new Error(TWIBBONIZE_MANUAL_FALLBACK_MSG);
      }
      throw err;
    }
    targetPngUrl = extractTwibbonizePngFromHtml(pageRes.data);
    validateSafeTwibbonUrl(targetPngUrl);
  }

  let headRes;
  try {
    headRes = await safeAxiosRequest(targetPngUrl, {
      method: 'HEAD',
      responseType: 'arraybuffer',
      axiosInstance: options.axiosInstance,
      lookupFn: options.lookupFn,
    });
  } catch (err) {
    const status = err?.response?.status;
    if (status === 403 || status === 405) {
      headRes = await safeAxiosRequest(targetPngUrl, {
        method: 'GET',
        responseType: 'arraybuffer',
        axiosInstance: options.axiosInstance,
        lookupFn: options.lookupFn,
      });
    } else {
      throw err;
    }
  }

  assertPngContentType(headRes.headers);
  return headRes.url || targetPngUrl;
}

/**
 * Downloads a verified remote PNG frame or user image buffer into memory.
 *
 * @param {string} url
 * @param {{ requirePng?: boolean, axiosInstance?: typeof axios, lookupFn?: Function }} [options]
 * @returns {Promise<Buffer>}
 */
export async function fetchImageBuffer(url, options = {}) {
  const res = await safeAxiosRequest(url, {
    method: 'GET',
    responseType: 'arraybuffer',
    axiosInstance: options.axiosInstance,
    lookupFn: options.lookupFn,
  });

  if (options.requirePng) {
    assertPngContentType(res.headers);
  }

  const buffer = Buffer.isBuffer(res.data) ? res.data : Buffer.from(res.data);
  if (buffer.length === 0) {
    throw new Error('File gambar yang diunduh kosong.');
  }
  if (buffer.length > TWIBBON_MAX_BYTES) {
    throw new Error('Ukuran gambar melebihi batas maksimal 15 MB.');
  }
  return buffer;
}

/**
 * Validates that a Discord attachment is a supported image (`JPG`, `PNG`, or `WEBP`).
 *
 * @param {import('discord.js').Attachment} attachment
 */
export function validateUserImageAttachment(attachment) {
  if (!attachment?.url) {
    throw new Error('Lampirkan 1 foto (JPG/PNG/WEBP) bersama perintah `!twb <url_frame>`.');
  }

  if (typeof attachment.size === 'number' && attachment.size > TWIBBON_MAX_BYTES) {
    throw new Error('Ukuran foto terlalu besar (maksimal 15 MB).');
  }

  const contentType = String(attachment.contentType ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const name = String(attachment.name ?? '').toLowerCase();
  const extMatch = name.match(/\.[a-z0-9]+$/);
  const ext = extMatch ? extMatch[0] : '';

  const validType = contentType ? ALLOWED_USER_CONTENT_TYPES.has(contentType) : false;
  const validExt = ext ? ALLOWED_USER_EXTENSIONS.has(ext) : false;

  if (!validType && !validExt) {
    throw new Error('Format foto tidak didukung. Gunakan gambar JPG, PNG, atau WEBP.');
  }
}

/**
 * Composites a transparent PNG twibbon frame over a center-cropped user photo in memory.
 *
 * @param {{ frameBuffer: Buffer, photoBuffer: Buffer }} params
 * @returns {Promise<Buffer>}
 */
export async function composeTwibbon({ frameBuffer, photoBuffer }) {
  if (!Buffer.isBuffer(frameBuffer) || frameBuffer.length === 0) {
    throw new Error('Buffer frame PNG tidak valid.');
  }
  if (!Buffer.isBuffer(photoBuffer) || photoBuffer.length === 0) {
    throw new Error('Buffer foto user tidak valid.');
  }

  const frameMeta = await sharp(frameBuffer).metadata();
  if (frameMeta.format !== 'png') {
    throw new Error('File frame bukan gambar PNG yang valid.');
  }
  if (!frameMeta.width || !frameMeta.height) {
    throw new Error('Dimensi frame PNG tidak dapat dibaca.');
  }
  if (frameMeta.width > TWIBBON_MAX_DIMENSION || frameMeta.height > TWIBBON_MAX_DIMENSION) {
    throw new Error(`Dimensi frame terlalu besar (maksimal ${TWIBBON_MAX_DIMENSION}x${TWIBBON_MAX_DIMENSION}px).`);
  }

  const resizedPhotoBuffer = await sharp(photoBuffer)
    .rotate()
    .resize(frameMeta.width, frameMeta.height, {
      fit: 'cover',
      position: 'center',
    })
    .png()
    .toBuffer();

  return sharp(resizedPhotoBuffer)
    .composite([{ input: frameBuffer, top: 0, left: 0 }])
    .png()
    .toBuffer();
}
