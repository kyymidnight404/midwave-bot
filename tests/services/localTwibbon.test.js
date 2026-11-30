import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { FRAMES } from '../../src/config/frames.js';
import { createBotApp } from '../../src/index.js';
import { CooldownManager } from '../../src/utils/cooldown.js';
import { computeCoverCropRect, renderLocalTwibbon } from '../../src/utils/localTwibbon.js';

function createFakeSlashTwibbonInteraction({
  frame = 'mixue-crown',
  attachment = null,
  userId = 'local-twb-user-1',
} = {}) {
  const events = [];
  return {
    commandName: 'twibbon',
    user: { id: userId, username: 'twbuser', bot: false },
    guildId: 'twb-guild-1',
    channelId: 'twb-ch-1',
    deferred: false,
    replied: false,
    isChatInputCommand: () => true,
    options: {
      getSubcommand: () => null,
      getSubcommandGroup: () => null,
      getString: (name) => (name === 'frame' ? frame : null),
      getAttachment: (name) => (name === 'foto' ? attachment : null),
    },
    async deferReply(payload) {
      this.deferred = true;
      events.push({ type: 'deferReply', payload });
    },
    async reply(payload) {
      this.replied = true;
      events.push({ type: 'reply', payload });
      return payload;
    },
    async editReply(payload) {
      events.push({ type: 'editReply', payload });
      return payload;
    },
    async followUp(payload) {
      events.push({ type: 'followUp', payload });
      return payload;
    },
    getEvents: () => events,
  };
}

describe('Local Slash Command /twibbon (@napi-rs/canvas)', () => {
  it('defines mixue-crown frame config and has real alpha-transparent hole in assets/frames/mixue-crown.png', async () => {
    const cfg = FRAMES['mixue-crown'];
    assert.ok(cfg);
    assert.equal(cfg.name, 'Mixue King Maskot');
    assert.deepEqual(cfg.canvasSize, { width: 1080, height: 1080 });
    assert.deepEqual(cfg.hole, { x: 345, y: 215, width: 425, height: 365 });

    const buf = await fs.readFile(path.resolve(process.cwd(), cfg.filePath));
    const img = await loadImage(buf);
    assert.equal(img.width, 1080);
    assert.equal(img.height, 1080);

    const canvas = createCanvas(1080, 1080);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);

    // Center of face hole must be transparent (alpha === 0)
    const centerPixel = ctx.getImageData(558, 398, 1, 1).data;
    assert.equal(centerPixel[3], 0);

    // Top-left red background must be opaque red
    const cornerPixel = ctx.getImageData(40, 40, 1, 1).data;
    assert.equal(cornerPixel[3], 255);
    assert.ok(cornerPixel[0] > 180 && cornerPixel[1] < 80 && cornerPixel[2] < 80);
  });

  it('computeCoverCropRect center-crops landscape and portrait photos accurately', () => {
    const wide = computeCoverCropRect(800, 400, 400, 400);
    assert.deepEqual(wide, { sx: 200, sy: 0, sWidth: 400, sHeight: 400 });

    const tall = computeCoverCropRect(400, 800, 400, 400);
    assert.deepEqual(tall, { sx: 0, sy: 200, sWidth: 400, sHeight: 400 });
  });

  it('renderLocalTwibbon composites user photo inside mixue-crown hole completely in memory', async () => {
    const photoCanvas = createCanvas(500, 300);
    const pCtx = photoCanvas.getContext('2d');
    pCtx.fillStyle = '#0077ff';
    pCtx.fillRect(0, 0, 500, 300);
    const photoBuffer = photoCanvas.toBuffer('image/png');

    const resultBuffer = await renderLocalTwibbon({
      frameId: 'mixue-crown',
      photoBuffer,
    });
    const outImg = await loadImage(resultBuffer);
    assert.equal(outImg.width, 1080);
    assert.equal(outImg.height, 1080);

    const checkCanvas = createCanvas(1080, 1080);
    const cCtx = checkCanvas.getContext('2d');
    cCtx.drawImage(outImg, 0, 0);

    // Inside face hole -> blue user photo visible
    const facePixel = cCtx.getImageData(558, 398, 1, 1).data;
    assert.equal(facePixel[3], 255);
    assert.ok(facePixel[2] > 200 && facePixel[0] < 30);

    // Outside hole (top-left corner) -> red Mixue background preserved
    const bgPixel = cCtx.getImageData(40, 40, 1, 1).data;
    assert.equal(bgPixel[3], 255);
    assert.ok(bgPixel[0] > 180 && bgPixel[2] < 80);
  });

  it('registers /twibbon in CommandHandler and executes end-to-end via InteractionHandler', async () => {
    const app = await createBotApp({
      skipTempCleanup: true,
      cooldowns: new CooldownManager(0),
    });

    try {
      const cmd = app.commandHandler.commands.get('twibbon');
      assert.ok(cmd, '/twibbon must be registered in CommandHandler');
      const json = cmd.data.toJSON();
      assert.equal(json.name, 'twibbon');
      assert.equal(json.options[0].name, 'frame');
      assert.equal(json.options[0].choices[0].value, 'mixue-crown');
      assert.equal(json.options[1].name, 'foto');

      // Reject invalid frame
      const badFrameInteraction = createFakeSlashTwibbonInteraction({
        frame: 'tidak-ada',
        attachment: { url: 'https://cdn.discordapp.com/a.png', contentType: 'image/png', name: 'a.png', size: 100 },
      });
      await app.interactionHandler.handle(badFrameInteraction);
      assert.equal(badFrameInteraction.getEvents()[0].type, 'reply');
      assert.ok(badFrameInteraction.getEvents()[0].payload.embeds?.length === 1);

      // Reject unsupported attachment format (.gif)
      const badFileInteraction = createFakeSlashTwibbonInteraction({
        frame: 'mixue-crown',
        attachment: { url: 'https://cdn.discordapp.com/a.gif', contentType: 'image/gif', name: 'a.gif', size: 100 },
      });
      await app.interactionHandler.handle(badFileInteraction);
      assert.equal(badFileInteraction.getEvents()[0].type, 'reply');
      assert.ok(badFileInteraction.getEvents()[0].payload.embeds?.length === 1);

      // Successful execution
      const photoCanvas = createCanvas(300, 300);
      const pCtx = photoCanvas.getContext('2d');
      pCtx.fillStyle = '#22c55e';
      pCtx.fillRect(0, 0, 300, 300);
      const photoBuf = photoCanvas.toBuffer('image/png');

      app.context.fetchImageBuffer = async () => photoBuf;

      const okInteraction = createFakeSlashTwibbonInteraction({
        frame: 'mixue-crown',
        attachment: { url: 'https://cdn.discordapp.com/a.png', contentType: 'image/png', name: 'a.png', size: photoBuf.length },
      });
      await app.interactionHandler.handle(okInteraction);

      const events = okInteraction.getEvents();
      assert.equal(events[0].type, 'deferReply');
      assert.equal(events[1].type, 'editReply');
      assert.equal(events[1].payload.files.length, 1);
      assert.equal(events[1].payload.files[0].name, 'twibbon-mixue-crown.png');
    } finally {
      app.shutdown();
    }
  });
});
