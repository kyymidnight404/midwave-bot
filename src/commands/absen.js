import { AttachmentBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import {
  ABSEN_COOLDOWN_MS,
  ABSEN_STREAK_EMOTE,
  performDailyAbsen,
} from '../services/absenService.js';
import { prisma as defaultPrisma } from '../services/prisma.js';
import { ABSEN_ATTACHMENT_NAME, renderAbsenBanner } from '../utils/absenBanner.js';
import { createEmbed } from '../utils/embedFactory.js';
import { buildErrorEmbed, buildWarningEmbed } from '../utils/embeds.js';
import { sanitizeError } from '../utils/errorSanitizer.js';

const ABSEN_EMBED_COLOR = 0x2563eb;

export const data = new SlashCommandBuilder()
  .setName('absen')
  .setDescription('Absen harian untuk mencatat dan menjaga streak harian kamu');

/**
 * Executes `/absen` and `!absen` with WIB daily reset, persistent streak, and dynamic banner.
 *
 * @param {import('discord.js').ChatInputCommandInteraction | import('../handlers/MessageCommandAdapter.js').MessageCommandAdapter} interaction
 * @param {{
 *   prisma?: import('@prisma/client').PrismaClient,
 *   logger?: Console,
 *   now?: () => Date,
 *   performDailyAbsen?: typeof performDailyAbsen,
 *   renderAbsenBanner?: typeof renderAbsenBanner,
 * }} [context]
 */
export async function execute(interaction, context = {}) {
  if (interaction?.user?.bot) {
    return;
  }

  const userId = interaction?.user?.id;
  if (!userId) {
    return;
  }

  const prisma = context?.prisma ?? defaultPrisma;
  const logger = context?.logger ?? console;
  const checkinFn = context?.performDailyAbsen ?? performDailyAbsen;
  const renderFn = context?.renderAbsenBanner ?? renderAbsenBanner;

  let result;
  try {
    result = await checkinFn({
      userId,
      prisma,
      now: context?.now,
    });
  } catch (error) {
    logger?.error?.('[Absen] Check-in database error:', sanitizeError(error));
    try {
      await interaction.reply({
        embeds: [buildErrorEmbed('Gagal mencatat absen harian. Silakan coba lagi.')],
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [], repliedUser: false },
      });
    } catch {
      // Ignore secondary delivery failure
    }
    return;
  }

  if (result.alreadyCheckedIn) {
    await interaction.reply({
      embeds: [
        buildWarningEmbed(
          `Kamu sudah absen hari ini! Streak aktif kamu saat ini: **${result.streak} hari**.`,
        ),
      ],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [], repliedUser: false },
    });
    return;
  }

  await interaction.deferReply();

  try {
    const username =
      interaction.member?.displayName ??
      interaction.user?.globalName ??
      interaction.user?.displayName ??
      interaction.user?.username ??
      'User';
    const avatarUrl =
      typeof interaction.user?.displayAvatarURL === 'function'
        ? interaction.user.displayAvatarURL({ extension: 'png', size: 256 })
        : null;

    const pngBuffer = await renderFn({
      streak: result.streak,
      username,
      avatarUrl,
    });

    const attachment = new AttachmentBuilder(pngBuffer, {
      name: ABSEN_ATTACHMENT_NAME,
      description: `Banner absen harian ${username} (${result.streak} hari)`,
    });

    const embed = createEmbed({
      color: ABSEN_EMBED_COLOR,
      description: `${ABSEN_STREAK_EMOTE} absen berhasil dicatat!`,
      image: `attachment://${ABSEN_ATTACHMENT_NAME}`,
      footer: { text: `${username} • Streak ${result.streak} hari` },
    });

    await interaction.editReply({
      embeds: [embed],
      files: [attachment],
      allowedMentions: { parse: [], repliedUser: false },
    });
  } catch (error) {
    logger?.error?.('[Absen] Banner render/send failed:', sanitizeError(error));
    try {
      await interaction.editReply({
        embeds: [
          buildErrorEmbed(
            `Absen kamu berhasil dicatat (streak **${result.streak} hari**), tetapi gagal membuat gambar banner.`,
          ),
        ],
        allowedMentions: { parse: [], repliedUser: false },
      });
    } catch {
      // Ignore secondary delivery failure
    }
  }
}

export { ABSEN_COOLDOWN_MS };
export default { data, execute, ABSEN_COOLDOWN_MS };
