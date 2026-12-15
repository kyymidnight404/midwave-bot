import { AttachmentBuilder } from 'discord.js';
import { getEmoji } from '../config/emojis.js';
import {
  DISCORD_EMBED_DESCRIPTION_LIMIT,
  buildWebSearchEmbed,
  formatDiscordAiChunks,
  sanitizeAiMentions,
  splitMarkdownSafe,
} from '../utils/aiFormatter.js';
import { paginateEmbeds } from '../utils/embedFactory.js';
import { graphemeLength } from '../utils/unicode.js';

export const AI_EMBED_TOTAL_LIMIT = 6000;
export const AI_PREVIEW_EMBED_LIMIT = 5500;
export const AI_SAFE_MENTIONS = Object.freeze({ parse: [], repliedUser: false });

function sanitizeResponseId(rawId) {
  const cleaned = String(rawId ?? '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 32);
  return cleaned || String(Date.now());
}

/**
 * Builds a single preview embed (<= 5500 chars) via `paginateEmbeds` + a `.md` AttachmentBuilder
 * for AI responses exceeding Discord's 6000-character cumulative embed limit.
 *
 * @param {{
 *   text: string,
 *   responseId?: string | number,
 *   title?: string,
 * }} params
 * @returns {{
 *   content: null,
 *   embeds: import('discord.js').EmbedBuilder[],
 *   files: AttachmentBuilder[],
 *   allowedMentions: typeof AI_SAFE_MENTIONS,
 * }}
 */
export function buildLongAiResponsePayload({
  text,
  responseId = Date.now(),
  title = `${getEmoji('ai')} Midwave AI`,
}) {
  const sanitizedFullText = sanitizeAiMentions(text).trim();
  const markdownChunks = splitMarkdownSafe(sanitizedFullText, 3800);
  const pages = paginateEmbeds(markdownChunks, {
    type: 'AI',
    title,
    footer: 'Full response attached.',
    maxCharsPerEmbed: AI_PREVIEW_EMBED_LIMIT,
  });

  const previewEmbed = pages[0];
  const existingFooter = previewEmbed.data?.footer?.text ?? '';
  if (!existingFooter.includes('Full response attached.')) {
    previewEmbed.setFooter({
      text: existingFooter
        ? `${existingFooter} • Full response attached.`.slice(0, 2048)
        : 'Full response attached.',
    });
  }

  const safeId = sanitizeResponseId(responseId);
  const attachment = new AttachmentBuilder(Buffer.from(sanitizedFullText, 'utf8'), {
    name: `midwave-ai-response-${safeId}.md`,
  });

  return {
    content: null,
    embeds: [previewEmbed],
    files: [attachment],
    allowedMentions: { ...AI_SAFE_MENTIONS },
  };
}

/**
 * Builds the ordered list of Discord payloads (`[firstEditReply, ...followUps]`)
 * for `/ai` and `!ai` responses, automatically switching to 1 preview embed + `.md` file
 * when total length exceeds 6000 characters.
 *
 * @param {{
 *   text: string,
 *   responseId?: string | number,
 *   aiResult?: {
 *     mode?: string,
 *     sources?: Array<{ title?: string, url?: string }>,
 *     searchedAt?: string | null,
 *     cached?: boolean,
 *     fallbackNotice?: string,
 *   } | null,
 * }} params
 * @returns {Array<object>}
 */
export function buildAiDeliveryPayloads({ text, responseId = Date.now(), aiResult = null }) {
  const sanitizedText = sanitizeAiMentions(text).trim();
  if (!sanitizedText) {
    return [];
  }

  if (graphemeLength(sanitizedText) > AI_EMBED_TOTAL_LIMIT) {
    return [
      buildLongAiResponsePayload({
        text: sanitizedText,
        responseId,
      }),
    ];
  }

  const isWebMode = aiResult?.mode === 'web_search' || aiResult?.mode === 'fallback';
  if (isWebMode) {
    if (graphemeLength(sanitizedText) <= DISCORD_EMBED_DESCRIPTION_LIMIT) {
      const embed = buildWebSearchEmbed({
        description: sanitizedText,
        sources: aiResult.sources,
        searchedAt: aiResult.searchedAt,
        cached: aiResult.cached,
        mode: aiResult.mode,
        fallbackNotice: aiResult.fallbackNotice,
      });
      return [
        {
          content: null,
          embeds: [embed],
          allowedMentions: { ...AI_SAFE_MENTIONS },
        },
      ];
    }

    const chunks = formatDiscordAiChunks(sanitizedText);
    const summaryEmbed = buildWebSearchEmbed({
      description:
        aiResult.fallbackNotice || 'Sumber dan waktu pencarian untuk jawaban di atas:',
      sources: aiResult.sources,
      searchedAt: aiResult.searchedAt,
      cached: aiResult.cached,
      mode: aiResult.mode,
    });

    return chunks.map((chunk, idx) => ({
      content: chunk,
      embeds: idx === chunks.length - 1 ? [summaryEmbed] : [],
      allowedMentions: { ...AI_SAFE_MENTIONS },
    }));
  }

  const chunks = formatDiscordAiChunks(sanitizedText);
  return chunks.map((chunk, idx) => ({
    content: chunk,
    ...(idx === 0 ? { embeds: [] } : {}),
    allowedMentions: { ...AI_SAFE_MENTIONS },
  }));
}
