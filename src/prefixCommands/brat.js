import { AttachmentBuilder, MessageFlags } from 'discord.js';
import {
  BRAT_ATTACHMENT_NAME,
  renderBratPngAsync,
  validateBratText,
} from '../utils/bratGenerator.js';
import { buildErrorEmbed } from '../utils/embeds.js';
import { createEmbed } from '../utils/embedFactory.js';
import { sanitizeError } from '../utils/errorSanitizer.js';

/**
 * Executes Brat image generation for both `/media action:brat` and `!brat`.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {{ renderBratPng?: (text: string) => Buffer | Promise<Buffer> }} [context]
 */
export async function execute(interaction, context = {}) {
  const rawText = interaction.options?.getString?.('text', false) ?? '';

  try {
    validateBratText(rawText);
  } catch (error) {
    await interaction.reply({
      embeds: [buildErrorEmbed(error.message)],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply();

  try {
    const renderer = context.renderBratPng ?? renderBratPngAsync;
    const pngBuffer = await renderer(rawText);
    const altText = `Brat card untuk ${rawText.trim().slice(0, 60)}`;
    const attachment = new AttachmentBuilder(pngBuffer, {
      name: BRAT_ATTACHMENT_NAME,
      description: altText,
    });
    const embed = createEmbed({
      type: 'MEDIA',
      image: { url: `attachment://${BRAT_ATTACHMENT_NAME}`, description: altText },
    });

    await interaction.editReply({ embeds: [embed], files: [attachment] });
  } catch (error) {
    console.error('[Brat] Render failed:', sanitizeError(error));
    await interaction.editReply({
      embeds: [buildErrorEmbed('Gagal merender gambar Brat. Silakan coba lagi.')],
    });
  }
}

export default { name: 'brat', execute };
