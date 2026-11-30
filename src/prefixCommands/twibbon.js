import { AttachmentBuilder } from 'discord.js';
import { sanitizeError } from '../utils/errorSanitizer.js';
import { resolvePrefix } from '../utils/prefixParser.js';
import {
  TWIBBON_RESULT_FILENAME,
  composeTwibbon,
  fetchImageBuffer,
  resolveFrameUrl,
  validateSafeTwibbonUrl,
  validateUserImageAttachment,
} from '../utils/twibbon.js';

export const TWIBBON_COOLDOWN_MS = 5_000;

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
 * Executes the auto-twibbon workflow for `!twb <url_frame>`.
 *
 * @param {import('discord.js').Message} message
 * @param {string} rawUrl
 * @param {object} [context]
 * @returns {Promise<boolean>}
 */
export async function processTwibbonCommand(message, rawUrl, context = {}) {
  const logger = context.logger ?? console;
  const prefix = resolvePrefix(context.prefix);
  const twibbonDeps = {
    resolveFrameUrl: context.twibbon?.resolveFrameUrl ?? resolveFrameUrl,
    fetchImageBuffer: context.twibbon?.fetchImageBuffer ?? fetchImageBuffer,
    composeTwibbon: context.twibbon?.composeTwibbon ?? composeTwibbon,
  };

  if (!rawUrl || !rawUrl.trim()) {
    await sendReplySafe(message, {
      content: `❌ Masukkan URL frame twibbon. Format: \`${prefix}twb <url_frame>\` sambil melampirkan 1 foto (JPG/PNG/WEBP).`,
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
      content: `❌ Kamu lupa melampirkan foto! Kirim \`${prefix}twb <url_frame>\` disertai 1 file gambar (JPG/PNG/WEBP).`,
    });
    return true;
  }
  if (attachments.length > 1) {
    await sendReplySafe(message, {
      content: `❌ Lampirkan hanya **1 foto** (JPG/PNG/WEBP) bersama perintah \`${prefix}twb <url_frame>\`.`,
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
 * PrefixCommandHandler executor for `!twb <url_frame>`.
 */
export default {
  name: 'twb',
  cooldownMs: TWIBBON_COOLDOWN_MS,
  async execute(adapter, context = {}) {
    const message = adapter?.message;
    const rawUrl = (adapter?.parsed?.options?.url ?? '').trim().split(/\s+/)[0] ?? '';
    return processTwibbonCommand(message, rawUrl, context);
  },
};
