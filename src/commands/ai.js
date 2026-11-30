import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { getEmoji } from '../config/emojis.js';
import {
  AI_MAX_QUESTION_LENGTH,
  GeminiServiceError,
  mapGeminiErrorToUserMessage,
  validateAiQuestion,
} from '../services/gemini.js';
import { buildAiDeliveryPayloads } from '../services/aiResponseFormatter.js';
import { askAiWithWebSearch } from '../services/webSearch/index.js';
import {
  formatDiscordAiChunks,
  sanitizeAiMentions,
} from '../utils/aiFormatter.js';
import { buildErrorEmbed, buildSuccessEmbed } from '../utils/embeds.js';
import { sanitizeError } from '../utils/errorSanitizer.js';
import { t } from '../utils/i18n.js';

const AI_RESET_COMMAND_REGEX =
  /^(?:(?:reset|clear)(?:\s+(?:chat|riwayat|konteks|history|percakapan))?|hapus\s+(?:riwayat|konteks|percakapan|chat))$/i;

/**
 * Checks whether the user explicitly asked to delete their temporary AI conversation context.
 * @param {string} rawQuestion
 * @returns {boolean}
 */
export function isAiConversationResetCommand(rawQuestion) {
  return typeof rawQuestion === 'string' && AI_RESET_COMMAND_REGEX.test(rawQuestion.trim());
}

export const data = new SlashCommandBuilder()
  .setName('ai')
  .setDescription('Tanya apa saja ke Midwave AI — cerdas, ringkas, dan kontekstual')
  .addStringOption((option) =>
    option
      .setName('question')
      .setDescription(`Pertanyaan untuk Midwave AI (maksimal ${AI_MAX_QUESTION_LENGTH} karakter)`)
      .setRequired(true)
      .setMaxLength(AI_MAX_QUESTION_LENGTH),
  );

/**
 * Extracts text or embed summary from a replied-to Discord message on prefix `!ai`.
 * Never throws or assumes reply presence.
 *
 * @param {import('discord.js').ChatInputCommandInteraction | import('../handlers/MessageCommandAdapter.js').MessageCommandAdapter} interaction
 * @returns {Promise<string>}
 */
async function extractReplyContext(interaction) {
  const message = interaction?.message;
  if (!message?.reference?.messageId || typeof message.fetchReference !== 'function') {
    return '';
  }

  try {
    const referenced = await message.fetchReference();
    if (!referenced) {
      return '';
    }
    const textPart =
      (typeof referenced.cleanContent === 'string' && referenced.cleanContent.trim()) ||
      (typeof referenced.content === 'string' && referenced.content.trim()) ||
      (typeof referenced.embeds?.[0]?.description === 'string' && referenced.embeds[0].description.trim()) ||
      '';
    if (!textPart) {
      return '';
    }
    // Privacy-by-design: omit third-party Discord display names/usernames when sending reply snippets to external AI
    return textPart.slice(0, 1000).trim();
  } catch {
    return '';
  }
}

/**
 * Safely edits or sends a fallback error embed if Discord delivery permits.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {string} message
 */
async function sendSafeAiError(interaction, message) {
  try {
    await interaction.editReply({
      content: null,
      embeds: [buildErrorEmbed(message)],
      allowedMentions: { parse: [], repliedUser: false },
    });
  } catch (sendErr) {
    console.error('[AI] Failed to deliver error embed:', sanitizeError(sendErr));
  }
}

/**
 * Executes `/ai` and `!ai` with contextual short-term RAM continuity, reply-chain awareness,
 * Global Bot Knowledge grounding, and selective Tavily Web Search.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {{
 *   askGemini?: Function,
 *   askAiWithWebSearch?: typeof askAiWithWebSearch,
 *   aiConversationManager?: import('../managers/AiConversationManager.js').AiConversationManager,
 *   geminiOptions?: object,
 *   webSearchOptions?: object,
 * }} [context]
 */
export async function execute(interaction, context = {}) {
  if (interaction.user?.bot) {
    return;
  }

  const rawQuestion = interaction.options.getString('question', false) ?? '';
  let question;
  try {
    question = validateAiQuestion(rawQuestion);
  } catch (error) {
    await interaction.reply({
      embeds: [buildErrorEmbed(error.message)],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const conversationManager = context.aiConversationManager ?? null;
  const scope = {
    guildId: interaction.guildId ?? null,
    channelId: interaction.channelId ?? null,
    userId: interaction.user?.id ?? null,
  };

  if (isAiConversationResetCommand(question)) {
    const removed = conversationManager?.clearConversation?.(scope) ?? false;
    const message = removed ? t('commands.ai.resetSuccess') : t('commands.ai.resetEmpty');
    await interaction.reply({
      embeds: [buildSuccessEmbed(message, `${getEmoji('delete')} ${t('commands.ai.resetTitle')}`)],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Questions, optional reply excerpts, and ephemeral 15m context are processed via Google Gemini (and Tavily for real-time web queries).
  await interaction.deferReply();

  const history =
    context.geminiOptions?.history ??
    (conversationManager ? conversationManager.getHistory(scope) : undefined);

  const replyContext = await extractReplyContext(interaction);
  const contextText =
    typeof context.geminiOptions?.contextText === 'string' && context.geminiOptions.contextText.trim()
      ? context.geminiOptions.contextText.trim()
      : undefined;

  const geminiOptions =
    context.geminiOptions ||
    (Array.isArray(history) && history.length > 0) ||
    contextText ||
    replyContext
      ? {
          ...(context.geminiOptions || {}),
          ...(Array.isArray(history) && history.length > 0 ? { history } : {}),
          ...(contextText ? { contextText } : {}),
          ...(replyContext ? { replyContext } : {}),
        }
      : undefined;

  let aiResult;
  let chunks = [];
  let sanitizedText = '';
  try {
    const orchestrateFn = context.askAiWithWebSearch ?? askAiWithWebSearch;
    aiResult = await orchestrateFn(question, {
      userId: interaction.user?.id,
      ...(context.webSearchOptions || {}),
      askGeminiFn: context.askGemini,
      ...(geminiOptions ? { geminiOptions } : {}),
    });

    sanitizedText = sanitizeAiMentions(aiResult?.text).trim();
    if (!sanitizedText) {
      throw new GeminiServiceError('EMPTY_RESPONSE', t('commands.ai.emptyResponse'));
    }

    chunks = formatDiscordAiChunks(sanitizedText);
    if (chunks.length === 0) {
      throw new GeminiServiceError('EMPTY_RESPONSE', t('commands.ai.emptyResponse'));
    }
  } catch (error) {
    const mapped = mapGeminiErrorToUserMessage(error);
    console.error(
      `[AI] Gemini request failed (${mapped.code})${mapped.debugDetail ? ` | ${mapped.debugDetail}` : ''}`,
    );
    await sendSafeAiError(interaction, mapped.message);
    return;
  }

  conversationManager?.appendTurn(scope, question, sanitizedText);

  try {
    const payloads = buildAiDeliveryPayloads({
      text: sanitizedText,
      responseId: interaction.id ?? Date.now(),
      aiResult,
    });

    if (payloads.length > 0) {
      await interaction.editReply(payloads[0]);
      for (let i = 1; i < payloads.length; i += 1) {
        await interaction.followUp(payloads[i]);
      }
    }
  } catch (discordError) {
    console.error('[AI] Discord failed to send response:', sanitizeError(discordError));
    await sendSafeAiError(interaction, t('commands.ai.sendError'));
  }
}

export default { data, execute };
