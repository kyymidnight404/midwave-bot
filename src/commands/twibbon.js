import { AttachmentBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { FRAMES } from '../config/frames.js';
import { buildErrorEmbed } from '../utils/embeds.js';
import { sanitizeError } from '../utils/errorSanitizer.js';
import { t } from '../utils/i18n.js';
import { renderLocalTwibbon } from '../utils/localTwibbon.js';
import { fetchImageBuffer, validateUserImageAttachment } from '../utils/twibbon.js';

export const LOCAL_TWIBBON_COOLDOWN_MS = 5_000;

export const data = new SlashCommandBuilder()
  .setName('twibbon')
  .setDescription('Pasang foto kamu ke frame twibbon lokal Midwave')
  .addStringOption((option) =>
    option
      .setName('frame')
      .setDescription('Pilih template frame twibbon')
      .setRequired(true)
      .addChoices(
        ...Object.entries(FRAMES).map(([value, frame]) => ({
          name: frame.name,
          value,
        })),
      ),
  )
  .addAttachmentOption((option) =>
    option
      .setName('foto')
      .setDescription('Foto kamu (JPG/PNG/WEBP)')
      .setRequired(true),
  );

/**
 * Executes `/twibbon` using local PNG frame assets and `@napi-rs/canvas` in memory.
 *
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {object} [context]
 */
export async function execute(interaction, context = {}) {
  const logger = context.logger ?? console;
  const framesConfig = context.framesConfig ?? FRAMES;
  const fetchPhotoFn = context.fetchImageBuffer ?? fetchImageBuffer;
  const renderFn = context.renderLocalTwibbon ?? renderLocalTwibbon;

  const frameId = interaction.options?.getString?.('frame', false) ?? '';
  const attachment = interaction.options?.getAttachment?.('foto', false) ?? null;
  const frame = framesConfig[frameId];

  if (!frame) {
    await interaction.reply({
      embeds: [buildErrorEmbed(t('commands.twibbon.frameNotFound', { frameId: frameId || '-' }))],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  try {
    validateUserImageAttachment(attachment);
  } catch (error) {
    await interaction.reply({
      embeds: [buildErrorEmbed(error instanceof Error ? error.message : t('commands.twibbon.invalidPhoto'))],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply();

  try {
    const photoBuffer = await fetchPhotoFn(attachment.url, { requirePng: false });
    const resultBuffer = await renderFn({ frameId, photoBuffer, framesConfig });
    const resultFile = new AttachmentBuilder(resultBuffer, {
      name: `twibbon-${frameId}.png`,
    });

    await interaction.editReply({
      content: t('commands.twibbon.success', { frameName: frame.name }),
      files: [resultFile],
      allowedMentions: { parse: [], repliedUser: false },
    });
  } catch (error) {
    logger?.error?.('[LocalTwibbon] Failed rendering /twibbon:', sanitizeError(error));
    const message =
      error instanceof Error ? error.message : t('commands.twibbon.renderError');
    try {
      await interaction.editReply({
        embeds: [buildErrorEmbed(message)],
        content: '',
      });
    } catch {
      // Ignore secondary delivery failure
    }
  }
}

export default { data, execute, LOCAL_TWIBBON_COOLDOWN_MS };
