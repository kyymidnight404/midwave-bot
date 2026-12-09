import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { getEmoji } from '../config/emojis.js';
import {
  createRestAreaMember,
  fetchRobloxPreview,
  getRestAreaConfig,
  RESTAREA_ROLES,
  ROBLOX_USERNAME_REGEX,
} from '../services/restareaService.js';
import { buildErrorEmbed, buildSuccessEmbed } from '../utils/embeds.js';

/**
 * Checks whether the command caller is a server Administrator or holds RESTAREA_ADMIN_ROLE_ID.
 *
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {boolean}
 */
export function hasRestAreaAdminAccess(interaction, env = process.env) {
  if (interaction.memberPermissions?.has?.(PermissionFlagsBits.Administrator)) {
    return true;
  }
  const { adminRoleId } = getRestAreaConfig(env);
  if (!adminRoleId) return false;

  const roles = interaction.member?.roles;
  if (roles?.cache?.has?.(adminRoleId)) return true;
  if (Array.isArray(roles)) return roles.includes(adminRoleId);
  return false;
}

/**
 * Handles `/addmember user:<@user> roblox:<username> role:<owner|admin|warga_ra> [notes]`
 * to register a member on RestArea.
 *
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
export async function execute(interaction) {
  const replyEphemeral = (embed) =>
    interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });

  if (!interaction.inGuild?.() || !interaction.guildId) {
    return replyEphemeral(
      buildErrorEmbed('Command ini hanya dapat digunakan di dalam server.'),
    );
  }

  if (!hasRestAreaAdminAccess(interaction)) {
    return replyEphemeral(
      buildErrorEmbed(
        'Hanya Admin server yang dapat menambahkan anggota ke website RestArea.',
        `${getEmoji('shield')} Akses Ditolak`,
      ),
    );
  }

  const targetUser = interaction.options.getUser('user', true);
  if (targetUser.bot) {
    return replyEphemeral(
      buildErrorEmbed('Akun bot tidak dapat didaftarkan sebagai anggota RestArea.'),
    );
  }

  const robloxRaw = interaction.options.getString('roblox', true).trim();
  if (!ROBLOX_USERNAME_REGEX.test(robloxRaw)) {
    return replyEphemeral(
      buildErrorEmbed(
        'Username Roblox tidak valid. Gunakan 3–20 karakter huruf, angka, atau underscore (`_`).',
      ),
    );
  }

  const roleRaw = interaction.options.getString('role', true);
  const role = Object.hasOwn(RESTAREA_ROLES, roleRaw) ? roleRaw : 'warga_ra';
  const notesRaw = interaction.options.getString('notes', false)?.trim() || null;

  const config = getRestAreaConfig();
  if (!config.apiUrl || !config.apiKey) {
    return replyEphemeral(
      buildErrorEmbed(
        'Integrasi RestArea belum dikonfigurasi (`WEBSITE_API_URL` / `WEBSITE_API_KEY`).',
      ),
    );
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const [preview, guildMember] = await Promise.all([
    fetchRobloxPreview(config.apiUrl, robloxRaw),
    interaction.guild?.members?.fetch?.(targetUser.id).catch(() => null),
  ]);

  const robloxUsername = preview?.username || robloxRaw;
  const joinedServerAt = guildMember?.joinedAt
    ? guildMember.joinedAt.toISOString()
    : null;
  const discordAvatarUrl = targetUser.displayAvatarURL({
    extension: 'png',
    size: 256,
  });

  const result = await createRestAreaMember({
    discordId: targetUser.id,
    discordUsername: targetUser.username,
    discordGlobalName: targetUser.globalName ?? null,
    discordAvatarUrl,
    robloxUsername,
    robloxUserId: preview?.robloxUserId ?? null,
    guildId: interaction.guildId,
    role,
    joinedServerAt,
    notes: notesRaw,
    addedByDiscordId: interaction.user.id,
    addedByUsername: interaction.user.username,
  });

  if (!result.ok) {
    return interaction.editReply({
      embeds: [buildErrorEmbed(result.message)],
    });
  }

  const lines = [
    `**Discord:** <@${targetUser.id}> (\`@${targetUser.username}\`)`,
    `**Roblox:** \`${robloxUsername}\``,
    `**Role:** \`${RESTAREA_ROLES[role]}\``,
    `**Direktori:** ${config.apiUrl}/members`,
  ];
  if (notesRaw) {
    lines.push(`**Catatan:** ${notesRaw}`);
  }

  const embed = buildSuccessEmbed(
    lines.join('\n'),
    `${getEmoji('add')} Anggota Ditambahkan ke RestArea`,
    { includeThumbnail: false },
  );
  if (preview?.imageUrl) {
    embed.setThumbnail(preview.imageUrl);
  }

  return interaction.editReply({ embeds: [embed] });
}
