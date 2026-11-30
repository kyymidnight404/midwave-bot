import { EmbedBuilder } from 'discord.js';
import { COLORS } from '../config/colors.js';
import { LOGO_ATTACHMENT_URL } from './constants.js';

export const EMBED_COLORS = Object.freeze({
  SUCCESS: COLORS.SUCCESS,
  ERROR: COLORS.ERROR,
  WARNING: COLORS.WARNING,
  INFO: COLORS.PRIMARY,
  GAME: COLORS.PRIMARY,
  AI: COLORS.PRIMARY,
  MEDIA: COLORS.SECONDARY,
});

export const EMBED_FOOTER = Object.freeze({
  text: 'Midwave',
  iconURL: LOGO_ATTACHMENT_URL,
});

const DISCORD_MAX_EMBED_TOTAL_CHARS = 6000;
const DISCORD_MAX_DESCRIPTION_CHARS = 4096;
const DISCORD_MAX_FIELDS = 25;

function resolveEmbedColor(type, explicitColor) {
  if (explicitColor !== undefined && explicitColor !== null) {
    return explicitColor;
  }
  if (typeof type === 'string' && type.trim()) {
    const key = type.trim().toUpperCase();
    if (Object.hasOwn(EMBED_COLORS, key)) {
      return EMBED_COLORS[key];
    }
  }
  return EMBED_COLORS.INFO;
}

/**
 * Creates a standardized Discord `EmbedBuilder` using Midwave design tokens.
 *
 * @param {{
 *   type?: keyof typeof EMBED_COLORS | string,
 *   title?: string | null,
 *   description?: string | null,
 *   fields?: Array<{ name: string, value: string, inline?: boolean }>,
 *   thumbnail?: string | { url: string } | null,
 *   image?: string | { url: string } | null,
 *   footer?: string | { text: string, iconURL?: string } | null,
 *   author?: { name: string, iconURL?: string, url?: string } | null,
 *   color?: number,
 *   timestamp?: boolean | Date | number,
 * }} [options]
 * @returns {EmbedBuilder}
 */
export function createEmbed({
  type = 'INFO',
  title = null,
  description = null,
  fields = null,
  thumbnail = null,
  image = null,
  footer = null,
  author = null,
  color = undefined,
  timestamp = false,
} = {}) {
  const embed = new EmbedBuilder().setColor(resolveEmbedColor(type, color));

  if (title) embed.setTitle(title);
  if (description) embed.setDescription(description);
  if (Array.isArray(fields) && fields.length > 0) {
    embed.addFields(fields);
  }
  if (thumbnail) {
    embed.setThumbnail(typeof thumbnail === 'string' ? thumbnail : thumbnail.url);
  }
  if (image) {
    embed.setImage(typeof image === 'string' ? image : image.url);
    if (typeof image === 'object' && image.description && embed.data?.image) {
      embed.data.image.description = String(image.description).slice(0, 1024);
    }
  }
  if (author) {
    embed.setAuthor(author);
  }
  if (footer) {
    embed.setFooter(typeof footer === 'string' ? { text: footer } : footer);
  }
  if (timestamp === true) {
    embed.setTimestamp();
  } else if (timestamp instanceof Date || typeof timestamp === 'number') {
    embed.setTimestamp(timestamp);
  }

  return embed;
}

/**
 * Appends data-source attribution to an embed's footer without overwriting an existing custom footer.
 *
 * @param {EmbedBuilder} embed
 * @param {string} source
 * @returns {EmbedBuilder}
 */
export function withAttribution(embed, source) {
  if (!embed || typeof embed.setFooter !== 'function') {
    return embed;
  }

  const cleanSource = String(source ?? '').trim();
  if (!cleanSource) {
    return embed;
  }

  const existing = embed.data?.footer;
  if (existing?.text) {
    if (existing.text.toLowerCase().includes(cleanSource.toLowerCase())) {
      return embed;
    }
    const combinedText = `${existing.text} • Sumber: ${cleanSource}`.slice(0, 2048);
    const iconURL = existing.iconURL ?? existing.icon_url;
    embed.setFooter({
      text: combinedText,
      ...(iconURL ? { iconURL } : {}),
    });
    return embed;
  }

  embed.setFooter({
    text: `${EMBED_FOOTER.text} • Sumber: ${cleanSource}`.slice(0, 2048),
    iconURL: EMBED_FOOTER.iconURL,
  });
  return embed;
}

function splitTextIntoChunks(text, maxLen) {
  const str = String(text ?? '');
  if (!str) return [];
  if (str.length <= maxLen) return [str];

  const parts = [];
  let remaining = str;
  while (remaining.length > maxLen) {
    let splitAt = remaining.lastIndexOf('\n', maxLen);
    if (splitAt <= 0) {
      splitAt = maxLen;
    }
    parts.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt).replace(/^\n/, '');
  }
  if (remaining) parts.push(remaining);
  return parts;
}

/**
 * Splits long content chunks or fields across multiple embeds without exceeding
 * Discord's 6000-character cumulative embed limit.
 *
 * @param {string | Array<string | { name: string, value: string, inline?: boolean }>} chunks
 * @param {{
 *   maxCharsPerEmbed?: number,
 *   type?: string,
 *   title?: string,
 *   footer?: string | { text: string, iconURL?: string } | null,
 *   color?: number,
 *   timestamp?: boolean | Date | number,
 * }} [options]
 * @returns {EmbedBuilder[]}
 */
export function paginateEmbeds(chunks, options = {}) {
  const {
    maxCharsPerEmbed = 5500,
    type = 'INFO',
    title = null,
    footer = null,
    color = undefined,
    timestamp = false,
  } = options;

  const hardLimit = Math.min(Math.max(100, maxCharsPerEmbed), DISCORD_MAX_EMBED_TOTAL_CHARS);
  const titleLen = title ? String(title).length : 0;
  const footerReserved = (footer ? (typeof footer === 'string' ? footer.length : footer.text?.length ?? 0) : 0) + 24;
  const contentBudget = Math.max(100, hardLimit - titleLen - footerReserved);

  const normalizedItems = Array.isArray(chunks)
    ? chunks.flatMap((item) => {
        if (typeof item === 'string') {
          return splitTextIntoChunks(item, Math.min(DISCORD_MAX_DESCRIPTION_CHARS, contentBudget)).map((text) => ({
            kind: 'text',
            text,
          }));
        }
        if (item && typeof item === 'object' && 'name' in item && 'value' in item) {
          return [{ kind: 'field', field: item }];
        }
        return [];
      })
    : splitTextIntoChunks(String(chunks ?? ''), Math.min(DISCORD_MAX_DESCRIPTION_CHARS, contentBudget)).map((text) => ({
        kind: 'text',
        text,
      }));

  if (normalizedItems.length === 0) {
    return [createEmbed({ type, title, footer, color, timestamp })];
  }

  const pages = [];
  let currentDesc = '';
  let currentFields = [];
  let currentChars = 0;

  const flushPage = () => {
    if (!currentDesc && currentFields.length === 0) return;
    pages.push({ description: currentDesc || null, fields: currentFields });
    currentDesc = '';
    currentFields = [];
    currentChars = 0;
  };

  for (const item of normalizedItems) {
    if (item.kind === 'text') {
      const sepLen = currentDesc ? 2 : 0;
      const nextDescLen = currentDesc.length + sepLen + item.text.length;
      if (
        (currentDesc || currentFields.length > 0) &&
        (nextDescLen > DISCORD_MAX_DESCRIPTION_CHARS || currentChars + sepLen + item.text.length > contentBudget)
      ) {
        flushPage();
      }
      currentDesc = currentDesc ? `${currentDesc}\n\n${item.text}` : item.text;
      currentChars += (currentDesc ? 0 : 0) + item.text.length + (currentDesc.length > item.text.length ? 2 : 0);
    } else {
      const f = item.field;
      const fLen = String(f.name ?? '').length + String(f.value ?? '').length;
      if (
        (currentDesc || currentFields.length > 0) &&
        (currentFields.length >= DISCORD_MAX_FIELDS || currentChars + fLen > contentBudget)
      ) {
        flushPage();
      }
      currentFields.push(f);
      currentChars += fLen;
    }
  }
  flushPage();

  return pages.map((page, index) => {
    const pageLabel = pages.length > 1 ? `Halaman ${index + 1}/${pages.length}` : '';
    let pageFooter = footer;
    if (pageLabel) {
      if (footer && typeof footer === 'object') {
        pageFooter = { ...footer, text: `${footer.text} • ${pageLabel}`.slice(0, 2048) };
      } else if (typeof footer === 'string' && footer) {
        pageFooter = `${footer} • ${pageLabel}`.slice(0, 2048);
      } else {
        pageFooter = pageLabel;
      }
    }

    return createEmbed({
      type,
      title,
      description: page.description,
      fields: page.fields,
      footer: pageFooter,
      color,
      timestamp,
    });
  });
}
