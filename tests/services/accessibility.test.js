import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { execute as executeBrat } from '../../src/prefixCommands/brat.js';
import { executeIgf } from '../../src/prefixCommands/igf.js';
import { renderAndReplyQc } from '../../src/prefixCommands/qc.js';
import {
  buildDeterministicGameCustomId,
  parseDeterministicGameCustomId,
} from '../../src/games/utils/customId.js';
import { EditThrottle } from '../../src/utils/cooldown.js';
import { createSessionTimeoutHandler, updatePublicMessage } from '../../src/utils/discordBoard.js';

function createMockImageInteraction(textValue = 'Halo Midwave') {
  const events = [];
  return {
    user: { id: 'u-acc-1', username: 'acc', bot: false },
    options: {
      getString: () => textValue,
    },
    async deferReply() {
      events.push({ type: 'deferReply' });
    },
    async reply(payload) {
      events.push({ type: 'reply', payload });
    },
    async editReply(payload) {
      events.push({ type: 'editReply', payload });
    },
    getEvents: () => events,
  };
}

describe('Embed & Interactive Accessibility', () => {
  it('Brat, QC, and IGF image embeds use attachment:// URLs (never external http) and include alt-text description', async () => {
    const c = createCanvas(16, 16);
    const fakePng = c.toBuffer('image/png');

    // 1. Brat
    const bratInt = createMockImageInteraction('brat test');
    await executeBrat(bratInt, { renderBratPng: async () => fakePng });
    const bratEdit = bratInt.getEvents().find((e) => e.type === 'editReply').payload;
    assert.equal(bratEdit.embeds.length, 1);
    assert.match(bratEdit.embeds[0].data.image.url, /^attachment:\/\//);
    assert.equal(bratEdit.embeds[0].data.image.url.startsWith('http'), false);
    assert.match(bratEdit.embeds[0].data.image.description, /Brat card untuk/i);
    assert.match(bratEdit.files[0].description, /Brat card untuk/i);

    // 2. QC
    const qcInt = createMockImageInteraction('qc test');
    await renderAndReplyQc(qcInt, {
      rawText: 'qc test',
      context: { renderQcPng: async () => fakePng },
    });
    const qcEdit = qcInt.getEvents().find((e) => e.type === 'editReply').payload;
    assert.equal(qcEdit.embeds.length, 1);
    assert.match(qcEdit.embeds[0].data.image.url, /^attachment:\/\//);
    assert.equal(qcEdit.embeds[0].data.image.url.startsWith('http'), false);
    assert.match(qcEdit.embeds[0].data.image.description, /QC card untuk/i);
    assert.match(qcEdit.files[0].description, /QC card untuk/i);

    // 3. IGF
    const igfEvents = [];
    const igfAdapter = {
      message: {
        author: {
          id: 'u-igf',
          username: 'igfuser',
          displayAvatarURL: () => 'https://cdn.discordapp.com/avatars/1/a.png',
        },
        member: { displayName: 'IGFTester' },
        attachments: [
          {
            url: 'https://cdn.discordapp.com/attachments/1/2/photo.png',
            contentType: 'image/png',
            name: 'photo.png',
            size: fakePng.length,
          },
        ],
      },
      options: { getString: () => 'caption' },
      async deferReply() {
        igfEvents.push({ type: 'deferReply' });
      },
      async reply(payload) {
        igfEvents.push({ type: 'reply', payload });
      },
      async editReply(payload) {
        igfEvents.push({ type: 'editReply', payload });
      },
    };
    await executeIgf(igfAdapter, {
      fetchFn: async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'image/png' },
        arrayBuffer: async () => fakePng,
      }),
      renderInstagramFrame: async () => fakePng,
    });
    const igfEdit = igfEvents.find((e) => e.type === 'editReply').payload;
    assert.equal(igfEdit.embeds.length, 1);
    assert.match(igfEdit.embeds[0].data.image.url, /^attachment:\/\//);
    assert.equal(igfEdit.embeds[0].data.image.url.startsWith('http'), false);
    assert.match(igfEdit.embeds[0].data.image.description, /Instagram post frame untuk IGFTester/);
    assert.match(igfEdit.files[0].description, /Instagram post frame untuk IGFTester/);
  });

  it('EditThrottle enforces 1 edit / 500ms per game session and updatePublicMessage stamps timestamp', async () => {
    let fakeNow = 1_000;
    const throttle = new EditThrottle(500, () => fakeNow);

    let editCount = 0;
    const editedPayloads = [];
    const mockClient = {
      channels: {
        async fetch() {
          return {
            isTextBased: () => true,
            messages: {
              async fetch() {
                return {
                  channelId: 'ch-1',
                  id: 'msg-1',
                  async edit(p) {
                    editCount += 1;
                    editedPayloads.push(p);
                  },
                };
              },
            },
          };
        },
      },
    };

    const { createEmbed } = await import('../../src/utils/embedFactory.js');
    const ref = { channelId: 'ch-1', messageId: 'msg-1' };

    // First edit at t=1000ms -> allowed & timestamp stamped
    await updatePublicMessage(
      mockClient,
      ref,
      { embeds: [createEmbed({ type: 'GAME', title: 'Move 1' })] },
      'ch-1',
      { sessionId: 'sess-1', editThrottle: throttle },
    );
    assert.equal(editCount, 1);
    assert.ok(editedPayloads[0].embeds[0].toJSON().timestamp);

    // Second edit at t=1200ms (< 500ms) -> throttled
    fakeNow = 1_200;
    await updatePublicMessage(
      mockClient,
      ref,
      { embeds: [createEmbed({ type: 'GAME', title: 'Move 2' })] },
      'ch-1',
      { sessionId: 'sess-1', editThrottle: throttle },
    );
    assert.equal(editCount, 1);

    // Third edit at t=1600ms (>= 500ms) -> allowed
    fakeNow = 1_600;
    await updatePublicMessage(
      mockClient,
      ref,
      { embeds: [createEmbed({ type: 'GAME', title: 'Move 3' })] },
      'ch-1',
      { sessionId: 'sess-1', editThrottle: throttle },
    );
    assert.equal(editCount, 2);
  });

  it('builds deterministic game:<sessionId>:<action> customIds and disables buttons with "Session expired" on timeout', async () => {
    const customId = buildDeterministicGameCustomId('sess-42', 'accept');
    assert.equal(customId, 'game:sess-42:accept');
    assert.deepEqual(parseDeterministicGameCustomId(customId), {
      sessionId: 'sess-42',
      action: 'accept',
    });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(customId)
        .setLabel('Terima')
        .setStyle(ButtonStyle.Success),
    );

    const edited = [];
    const mockClient = {
      channels: {
        async fetch() {
          return {
            isTextBased: () => true,
            messages: {
              async fetch() {
                return {
                  channelId: 'ch-timeout',
                  id: 'msg-timeout',
                  async edit(payload) {
                    edited.push(payload);
                  },
                };
              },
            },
          };
        },
      },
    };

    const handler = createSessionTimeoutHandler(mockClient);
    await handler({
      gameType: 'tictactoe',
      players: ['100', '200'],
      channelId: 'ch-timeout',
      boardMessageRef: { channelId: 'ch-timeout', messageId: 'msg-timeout' },
      components: [row],
    });

    assert.equal(edited.length, 1);
    const json = edited[0].embeds[0].toJSON();
    assert.match(json.title, /Session expired/i);
    assert.ok(json.timestamp);
    assert.equal(edited[0].components.length, 1);
    assert.equal(edited[0].components[0].toJSON().components[0].disabled, true);
  });
});
