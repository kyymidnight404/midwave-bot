import { AttachmentBuilder } from 'discord.js';
import { resolveCanonicalCooldownKey } from '../utils/cooldown.js';
import { sanitizeError } from '../utils/errorSanitizer.js';
import {
  TWIBBON_RESULT_FILENAME,
  composeTwibbon,
  fetchImageBuffer,
  resolveFrameUrl,
  validateSafeTwibbonUrl,
  validateUserImageAttachment,
} from '../utils/twibbon.js';

export const TWIBBON_COOLDOWN_MS = 5_000;
const DOT_TWB_REGEX = /^\.twb(?:\s+([\s\S]*))?$/i;

function toAttachmentArray(attachments) {
  if (!attachments) return [];
  if (Array.isArray(attachments)) return attachments;
  if (typeof attachments.values === 'function') return Array.from(attachments.values());
  return [];
}

function formatTwibbonFailureMessage(error) {
  if (error?.response?.status) {
    return `❌ Gagal mengakses URL frame (HTTP ${error.response.status}). Pastikan link masih aktif dan dapat diakses publik.`;
  }
  if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT') {
    return '❌ Koneksi timeout saat mengambil frame atau foto. Silakan coba lagi.';
  }
  if (error?.code === 'ENOTFOUND' || error?.code === 'ECONNREFUSED') {
    return '❌ Link tidak dapat dijangkau atau domain tidak ditemukan.';
  }
  const msg = error instanceof Error ? error.message : 'Terjadi kesalahan saat memproses twibbon.';
  return `❌ ${msg}`;
}

async function sendReplySafe(message, payload) {
  const safePayload = {
    ...payload,
    allowedMentions: { parse: [], repliedUser: false },
  };
  if (typeof message.reply === 'function') {
    return message.reply(safePayload);
  }
  if (typeof message.channel?.send === 'function') {
    return message.channel.send(safePayload);
  }
  return null;
}

/**
 * Parses a `.twb <url_frame>` message. Returns `{ matched: false }` when not `.twb`.
 *
 * @param {string} content
 * @returns {{ matched: boolean, rawUrl: string }}
 */
export function parseDotTwibbonMessage(content) {
  if (typeof content !== 'string') {
    return { matched: false, rawUrl: '' };
  }
  const trimmed = content.trim();
  const match = trimmed.match(DOT_TWB_REGEX);
  if (!match) {
    return { matched: false, rawUrl: '' };
  }
  const rawArg = (match[1] ?? '').trim().split(/\s+/)[0] ?? '';
  return { matched: true, rawUrl: rawArg };
}

/**
 * Executes the auto-twibbon workflow for `.twb <url_frame>` or `!twb <url_frame>`.
 *
 * @param {import('discord.js').Message} message
 * @param {string} rawUrl
 * @param {object} [context]
 * @returns {Promise<boolean>}
 */
export async function processTwibbonCommand(message, rawUrl, context = {}) {
  const logger = context.logger ?? console;
  const twibbonDeps = {
    resolveFrameUrl: context.twibbon?.resolveFrameUrl ?? resolveFrameUrl,
    fetchImageBuffer: context.twibbon?.fetchImageBuffer ?? fetchImageBuffer,
    composeTwibbon: context.twibbon?.composeTwibbon ?? composeTwibbon,
  };

  if (!rawUrl || !rawUrl.trim()) {
    await sendReplySafe(message, {
      content: '❌ Masukkan URL frame twibbon. Format: `.twb <url_frame>` sambil melampirkan 1 foto (JPG/PNG/WEBP).',
    });
    return true;
  }

  try {
    validateSafeTwibbonUrl(rawUrl.trim());
  } catch (error) {
    await sendReplySafe(message, {
      content: formatTwibbonFailureMessage(error),
    });
    return true;
  }

  const attachments = toAttachmentArray(message?.attachments);
  if (attachments.length === 0) {
    await sendReplySafe(message, {
      content: '❌ Kamu lupa melampirkan foto! Kirim `.twb <url_frame>` disertai 1 file gambar (JPG/PNG/WEBP).',
    });
    return true;
  }
  if (attachments.length > 1) {
    await sendReplySafe(message, {
      content: '❌ Lampirkan hanya **1 foto** (JPG/PNG/WEBP) bersama perintah `.twb <url_frame>`.',
    });
    return true;
  }

  try {
    validateUserImageAttachment(attachments[0]);
  } catch (error) {
    await sendReplySafe(message, {
      content: formatTwibbonFailureMessage(error),
    });
    return true;
  }

  if (context.cooldowns && message?.author?.id) {
    const key = `${message.author.id}:${resolveCanonicalCooldownKey('twb')}`;
    const cd = context.cooldowns.tryAcquire(key, TWIBBON_COOLDOWN_MS);
    if (!cd.allowed) {
      const waitSeconds = Math.max(1, Math.ceil((cd.retryAfterMs ?? TWIBBON_COOLDOWN_MS) / 1000));
      await sendReplySafe(message, {
        content: `⏳ Tunggu ${waitSeconds} detik sebelum menggunakan \`.twb\` lagi.`,
      });
      return true;
    }
  }

  const statusMessage = await sendReplySafe(message, {
    content: 'Sedang memproses twibbon...',
  });

  try {
    const resolvedFrameUrl = await twibbonDeps.resolveFrameUrl(rawUrl.trim());
    const [frameBuffer, photoBuffer] = await Promise.all([
      twibbonDeps.fetchImageBuffer(resolvedFrameUrl, { requirePng: true }),
      twibbonDeps.fetchImageBuffer(attachments[0].url, { requirePng: false }),
    ]);

    const resultBuffer = await twibbonDeps.composeTwibbon({ frameBuffer, photoBuffer });
    const attachment = new AttachmentBuilder(resultBuffer, { name: TWIBBON_RESULT_FILENAME });

    const successPayload = {
      content: 'Twibbon berhasil dibuat!',
      files: [attachment],
      allowedMentions: { parse: [], repliedUser: false },
    };

    if (statusMessage && typeof statusMessage.edit === 'function') {
      await statusMessage.edit(successPayload);
    } else {
      await sendReplySafe(message, successPayload);
    }
  } catch (error) {
    logger?.error?.('[Twibbon] Failed processing twibbon:', sanitizeError(error));
    const errorContent = formatTwibbonFailureMessage(error);
    if (statusMessage && typeof statusMessage.edit === 'function') {
      try {
        await statusMessage.edit({
          content: errorContent,
          allowedMentions: { parse: [], repliedUser: false },
        });
        return true;
      } catch {
        // Fallback to direct reply if status message was deleted
      }
    }
    await sendReplySafe(message, { content: errorContent });
  }

  return true;
}

/**
 * Handles `.twb <url_frame>` directly inside `messageCreate`.
 *
 * @param {import('discord.js').Message} message
 * @param {object} [context]
 * @returns {Promise<boolean>} `true` if the message matched `.twb` and was handled.
 */
export async function handleDotTwibbonMessage(message, context = {}) {
  if (!message || message.author?.bot || message.webhookId || message.system) {
    return false;
  }

  const parsed = parseDotTwibbonMessage(message.content);
  if (!parsed.matched) {
    return false;
  }

  return processTwibbonCommand(message, parsed.rawUrl, context);
}

/**
 * PrefixCommandHandler adapter so `!twb <url_frame>` also works if invoked with bot prefix.
 */
export default {
  name: 'twb',
  cooldownMs: TWIBBON_COOLDOWN_MS,
  async execute(adapter, context = {}) {
    const message = adapter?.message;
    const rawUrl = (adapter?.parsed?.options?.input ?? '').trim().split(/\s+/)[0] ?? '';
    return processTwibbonCommand(message, rawUrl, { ...context, cooldowns: null });
  },
};
