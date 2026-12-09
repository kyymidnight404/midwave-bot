import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { getEmoji } from '../config/emojis.js';
import {
  createRestAreaMember,
  deleteRestAreaMember,
  fetchRobloxPreview,
  getRestAreaConfig,
  RESTAREA_ROLES,
  ROBLOX_USERNAME_REGEX,
  updateRestAreaMember,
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

async function handleAdd(interaction, targetUser, config) {
  const robloxRaw = interaction.options.getString('roblox', true).trim();
  if (!ROBLOX_USERNAME_REGEX.test(robloxRaw)) {
    return interaction.reply({
      embeds: [
        buildErrorEmbed(
          'Username Roblox tidak valid. Gunakan 3–20 karakter huruf, angka, atau underscore (`_`).',
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  const roleRaw = interaction.options.getString('role', true);
  const role = Object.hasOwn(RESTAREA_ROLES, roleRaw) ? roleRaw : 'warga_ra';
  const notesRaw = interaction.options.getString('notes', false)?.trim() || null;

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
    return interaction.editReply({ embeds: [buildErrorEmbed(result.message)] });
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

async function handleUpdate(interaction, targetUser, config) {
  const robloxInput = interaction.options.getString('roblox', false)?.trim() ?? null;
  const roleInput = interaction.options.getString('role', false) ?? null;
  const notesInput = interaction.options.getString('notes', false);

  if (!robloxInput && !roleInput && notesInput === null) {
    return interaction.reply({
      embeds: [
        buildErrorEmbed(
          'Isi minimal satu field yang ingin diperbarui (`roblox`, `role`, atau `notes`).',
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  if (robloxInput && !ROBLOX_USERNAME_REGEX.test(robloxInput)) {
    return interaction.reply({
      embeds: [
        buildErrorEmbed(
          'Username Roblox tidak valid. Gunakan 3–20 karakter huruf, angka, atau underscore (`_`).',
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const [preview, guildMember] = await Promise.all([
    robloxInput ? fetchRobloxPreview(config.apiUrl, robloxInput) : Promise.resolve(null),
    interaction.guild?.members?.fetch?.(targetUser.id).catch(() => null),
  ]);

  const payload = {
    discordUsername: targetUser.username,
    discordGlobalName: targetUser.globalName ?? null,
    discordAvatarUrl: targetUser.displayAvatarURL({ extension: 'png', size: 256 }),
    updatedByDiscordId: interaction.user.id,
    updatedByUsername: interaction.user.username,
  };

  if (guildMember?.joinedAt) {
    payload.joinedServerAt = guildMember.joinedAt.toISOString();
  }
  if (robloxInput) {
    payload.robloxUsername = preview?.username || robloxInput;
    payload.robloxUserId = preview?.robloxUserId ?? null;
  }
  if (roleInput && Object.hasOwn(RESTAREA_ROLES, roleInput)) {
    payload.role = roleInput;
  }
  if (notesInput !== null) {
    payload.notes = notesInput.trim() || null;
  }

  const result = await updateRestAreaMember(targetUser.id, payload);
  if (!result.ok) {
    return interaction.editReply({ embeds: [buildErrorEmbed(result.message)] });
  }

  const updated = result.data;
  const displayRole = RESTAREA_ROLES[updated?.role] || updated?.role || '-';
  const lines = [
    `**Discord:** <@${targetUser.id}> (\`@${updated?.discordUsername || targetUser.username}\`)`,
    `**Roblox:** \`${updated?.robloxUsername || payload.robloxUsername || '-'}\``,
    `**Role:** \`${displayRole}\``,
    `**Direktori:** ${config.apiUrl}/members`,
  ];

  const embed = buildSuccessEmbed(
    lines.join('\n'),
    `${getEmoji('edit')} Data Anggota Diperbarui`,
    { includeThumbnail: false },
  );
  if (preview?.imageUrl) {
    embed.setThumbnail(preview.imageUrl);
  }
  return interaction.editReply({ embeds: [embed] });
}

async function handleDelete(interaction, targetUser, config) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const result = await deleteRestAreaMember(targetUser.id, {
    deletedByDiscordId: interaction.user.id,
    deletedByUsername: interaction.user.username,
  });

  if (!result.ok) {
    return interaction.editReply({ embeds: [buildErrorEmbed(result.message)] });
  }

  const embed = buildSuccessEmbed(
    `**Discord:** <@${targetUser.id}> (\`@${result.data?.discordUsername || targetUser.username}\`)\n**Roblox:** \`${result.data?.robloxUsername || '-'}\`\n**Direktori:** ${config.apiUrl}/members`,
    `${getEmoji('delete')} Anggota Dihapus Permanen`,
    { includeThumbnail: false },
  );
  return interaction.editReply({ embeds: [embed] });
}

/**
 * Handles `/member <add|update|delete>` to manage RestArea website members.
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
        'Hanya Admin server yang dapat mengelola anggota website RestArea.',
        `${getEmoji('shield')} Akses Ditolak`,
      ),
    );
  }

  const config = getRestAreaConfig();
  if (!config.apiUrl || !config.apiKey) {
    return replyEphemeral(
      buildErrorEmbed(
        'Integrasi RestArea belum dikonfigurasi (`WEBSITE_API_URL` / `WEBSITE_API_KEY`).',
      ),
    );
  }

  const targetUser = interaction.options.getUser('user', true);
  if (targetUser.bot) {
    return replyEphemeral(
      buildErrorEmbed('Akun bot tidak dapat didaftarkan atau dikelola di RestArea.'),
    );
  }

  const subcommand = interaction.options.getSubcommand(true);
  if (subcommand === 'add') return handleAdd(interaction, targetUser, config);
  if (subcommand === 'update') return handleUpdate(interaction, targetUser, config);
  if (subcommand === 'delete') return handleDelete(interaction, targetUser, config);

  return replyEphemeral(buildErrorEmbed('Subcommand tidak dikenal.'));
}
