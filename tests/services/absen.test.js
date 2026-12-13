import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AttachmentBuilder, MessageFlags } from 'discord.js';
import { createCanvas } from '@napi-rs/canvas';
import { execute as executeAbsen, data as absenData } from '../../src/commands/absen.js';
import {
  ABSEN_STREAK_EMOTE,
  getWibDateStrings,
  performDailyAbsen,
} from '../../src/services/absenService.js';
import {
  ABSEN_ATTACHMENT_NAME,
  renderAbsenBanner,
  truncateAbsenUsername,
} from '../../src/utils/absenBanner.js';
import { parsePrefixInvocation } from '../../src/utils/prefixParser.js';
import { getRegisteredPrefixCommandNames } from '../../src/handlers/PrefixCommandHandler.js';
import { commandStructure } from '../../src/config/commandStructure.js';

function createMockPrisma() {
  const store = new Map();
  const client = {
    dailyCheckin: {
      findUnique: async ({ where }) => store.get(where.userId) ?? null,
      upsert: async ({ where, create, update }) => {
        const existing = store.get(where.userId);
        const next = existing
          ? { ...existing, ...update, updatedAt: new Date() }
          : { ...create, updatedAt: new Date() };
        store.set(where.userId, next);
        return next;
      },
    },
    $transaction: async (fn) => fn(client),
  };
  return client;
}

function createMockInteraction(userOverrides = {}) {
  const events = [];
  return {
    user: {
      id: '111222333444555666',
      username: 'kyymidnight',
      globalName: 'Kyy Midnight',
      bot: false,
      displayAvatarURL: () => 'https://cdn.discordapp.com/avatars/111/abc.png',
      ...userOverrides,
    },
    deferred: false,
    replied: false,
    async deferReply() {
      this.deferred = true;
      events.push({ type: 'deferReply' });
    },
    async reply(payload) {
      this.replied = true;
      events.push({ type: 'reply', payload });
    },
    async editReply(payload) {
      this.replied = true;
      events.push({ type: 'editReply', payload });
    },
    getEvents: () => events,
  };
}

function createSampleAvatarPng() {
  const canvas = createCanvas(128, 128);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(0, 0, 128, 128);
  return canvas.toBuffer('image/png');
}

describe('Daily Absen & Streak Feature', () => {
  it('computes WIB (Asia/Jakarta) today and yesterday dates across 00:00 WIB boundary', () => {
    // 2026-12-13T16:59:59Z === 2026-12-13 23:59:59 WIB
    const beforeMidnightWib = new Date('2026-12-13T16:59:59Z');
    assert.deepEqual(getWibDateStrings(beforeMidnightWib), {
      today: '2026-12-13',
      yesterday: '2026-12-12',
    });

    // 2026-12-13T17:00:00Z === 2026-12-14 00:00:00 WIB
    const atMidnightWib = new Date('2026-12-13T17:00:00Z');
    assert.deepEqual(getWibDateStrings(atMidnightWib), {
      today: '2026-12-14',
      yesterday: '2026-12-13',
    });
  });

  it('tracks first check-in, same-day rejection, consecutive increment, and missed-day reset', async () => {
    const prisma = createMockPrisma();
    const userId = '999000111222333444';

    // Day 1
    const day1 = await performDailyAbsen({
      userId,
      prisma,
      now: () => new Date('2026-12-10T02:00:00Z'), // 09:00 WIB
    });
    assert.equal(day1.alreadyCheckedIn, false);
    assert.equal(day1.streak, 1);
    assert.equal(day1.lastDate, '2026-12-10');

    // Same day again
    const day1Again = await performDailyAbsen({
      userId,
      prisma,
      now: () => new Date('2026-12-10T15:00:00Z'), // 22:00 WIB
    });
    assert.equal(day1Again.alreadyCheckedIn, true);
    assert.equal(day1Again.streak, 1);

    // Day 2 (consecutive)
    const day2 = await performDailyAbsen({
      userId,
      prisma,
      now: () => new Date('2026-12-10T17:05:00Z'), // 2026-12-11 00:05 WIB
    });
    assert.equal(day2.alreadyCheckedIn, false);
    assert.equal(day2.streak, 2);
    assert.equal(day2.lastDate, '2026-12-11');

    // Day 4 (missed 2026-12-12 -> reset to 1)
    const day4 = await performDailyAbsen({
      userId,
      prisma,
      now: () => new Date('2026-12-13T05:00:00Z'), // 2026-12-13 12:00 WIB
    });
    assert.equal(day4.alreadyCheckedIn, false);
    assert.equal(day4.streak, 1);
    assert.equal(day4.lastDate, '2026-12-13');
  });

  it('renders a 1024x576 PNG banner with streak, dynamic username pill, and avatar or fallback', async () => {
    const avatarBuffer = createSampleAvatarPng();
    const pngWithAvatar = await renderAbsenBanner({
      streak: 14,
      username: 'Kyy Midnight VeryLongUsernameToTestTruncation12345',
      avatarBuffer,
    });

    assert.ok(Buffer.isBuffer(pngWithAvatar));
    assert.equal(pngWithAvatar.subarray(0, 4).toString('hex'), '89504e47');
    assert.equal(pngWithAvatar.readUInt32BE(16), 1024);
    assert.equal(pngWithAvatar.readUInt32BE(20), 576);

    const pngWithoutAvatar = await renderAbsenBanner({
      streak: 1,
      username: 'kyy',
      avatarUrl: null,
    });
    assert.equal(pngWithoutAvatar.subarray(0, 4).toString('hex'), '89504e47');

    const pngThousandStreak = await renderAbsenBanner({
      streak: 1000,
      username: 'kyy',
      avatarBuffer,
    });
    assert.equal(pngThousandStreak.subarray(0, 4).toString('hex'), '89504e47');
    assert.equal(pngThousandStreak.readUInt32BE(16), 1024);
    assert.equal(pngThousandStreak.readUInt32BE(20), 576);

    const canvas = createCanvas(200, 100);
    const ctx = canvas.getContext('2d');
    ctx.font = 'bold 28px sans-serif';
    const truncated = truncateAbsenUsername(ctx, 'NamaPenggunaYangSangatPanjangSekali😭', 120);
    assert.ok(truncated.endsWith('...'));
    assert.equal(truncated.isWellFormed(), true);
  });

  it('executes /absen and !absen, sending absen.png once per day and rejecting duplicate check-ins', async () => {
    const prisma = createMockPrisma();
    const fixedNow = () => new Date('2026-12-14T01:00:00Z');
    const avatarBuffer = createSampleAvatarPng();
    let renderCalls = 0;

    const firstInteraction = createMockInteraction();
    await executeAbsen(firstInteraction, {
      prisma,
      now: fixedNow,
      renderAbsenBanner: async (opts) => {
        renderCalls += 1;
        return renderAbsenBanner({ ...opts, avatarBuffer });
      },
    });

    const firstEvents = firstInteraction.getEvents();
    assert.equal(firstEvents.length, 2);
    assert.equal(firstEvents[0].type, 'deferReply');
    assert.equal(firstEvents[1].type, 'editReply');
    const successEmbed = firstEvents[1].payload.embeds[0].toJSON();
    assert.equal(successEmbed.description, `${ABSEN_STREAK_EMOTE} absen berhasil dicatat!`);
    assert.equal(successEmbed.image?.url, `attachment://${ABSEN_ATTACHMENT_NAME}`);
    assert.equal(successEmbed.color, 0x2563eb);
    assert.ok(successEmbed.footer?.text?.includes('Streak 1 hari'));
    const [attachment] = firstEvents[1].payload.files;
    assert.ok(attachment instanceof AttachmentBuilder);
    assert.equal(attachment.name, ABSEN_ATTACHMENT_NAME);
    assert.equal(renderCalls, 1);

    // Second attempt same day: polite rejection with active streak, no banner rendered
    const secondInteraction = createMockInteraction();
    await executeAbsen(secondInteraction, {
      prisma,
      now: fixedNow,
      renderAbsenBanner: async () => {
        renderCalls += 1;
        throw new Error('Should not render on duplicate check-in');
      },
    });

    const secondEvents = secondInteraction.getEvents();
    assert.equal(secondEvents.length, 1);
    assert.equal(secondEvents[0].type, 'reply');
    assert.equal(secondEvents[0].payload.flags, MessageFlags.Ephemeral);
    const embedJson = JSON.stringify(secondEvents[0].payload.embeds[0].toJSON());
    assert.ok(embedJson.includes('sudah absen hari ini'));
    assert.ok(embedJson.includes('1 hari'));
    assert.equal(renderCalls, 1);
  });

  it('registers /absen slash command and !absen prefix command', () => {
    assert.equal(absenData.name, 'absen');

    assert.ok(commandStructure.commands.some((cmd) => cmd.name === 'absen' && cmd.enabled === true));

    assert.ok(getRegisteredPrefixCommandNames().has('absen'));
    assert.deepEqual(parsePrefixInvocation('!absen', { prefix: '!' }), {
      commandName: 'absen',
      subcommand: null,
      options: {},
    });
  });
});
