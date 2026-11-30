import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import { createBotApp } from '../../src/index.js';
import messageCreateEvent from '../../src/events/messageCreate.js';
import { CooldownManager } from '../../src/utils/cooldown.js';
import {
  TWIBBON_RESULT_FILENAME,
  composeTwibbon,
  extractTwibbonizePngFromHtml,
  resolveFrameUrl,
  validateSafeTwibbonUrl,
  validateUserImageAttachment,
} from '../../src/utils/twibbon.js';

function createMockMessage({
  content = '',
  attachments = [],
  userId = 'twb-user-1',
  bot = false,
} = {}) {
  const events = [];
  return {
    id: 'twb-msg-1',
    content,
    author: { id: userId, username: 'twbtester', bot },
    webhookId: null,
    system: false,
    attachments,
    channel: {
      id: 'twb-ch-1',
      isTextBased: () => true,
      async send(payload) {
        events.push({ type: 'channel.send', payload });
        return {
          id: 'status-msg-1',
          async edit(editPayload) {
            events.push({ type: 'edit', payload: editPayload });
            return { id: 'status-msg-1', payload: editPayload };
          },
        };
      },
    },
    async reply(payload) {
      events.push({ type: 'reply', payload });
      return {
        id: 'status-msg-1',
        async edit(editPayload) {
          events.push({ type: 'edit', payload: editPayload });
          return { id: 'status-msg-1', payload: editPayload };
        },
      };
    },
    getEvents: () => events,
  };
}

describe('Auto-Twibbon (!twb) Feature', () => {
  it('blocks SSRF URLs targeting localhost, private IPs, and invalid protocols', () => {
    assert.throws(() => validateSafeTwibbonUrl('http://127.0.0.1/frame.png'));
    assert.throws(() => validateSafeTwibbonUrl('http://localhost:3000/frame.png'));
    assert.throws(() => validateSafeTwibbonUrl('http://169.254.169.254/latest/meta-data/'));
    assert.throws(() => validateSafeTwibbonUrl('ftp://example.com/frame.png'));
    assert.throws(() => validateSafeTwibbonUrl('bukan-url'));
  });

  it('extracts PNG URL from Twibbonize __NEXT_DATA__, App Router (__next_f), og:image, and shows instructive fallback on block/missing PNG', () => {
    const nextDataHtml = `
      <!doctype html>
      <html>
        <head><title>Campaign</title></head>
        <body>
          <script id="__NEXT_DATA__" type="application/json">
            {"props":{"pageProps":{"campaign":{"frame":"https:\\/\\/assets.twibbonize.com\\/frames\\/demo-123.png"}}}}
          </script>
        </body>
      </html>
    `;
    assert.equal(
      extractTwibbonizePngFromHtml(nextDataHtml),
      'https://assets.twibbonize.com/frames/demo-123.png',
    );

    const appRouterHtml = `
      <!doctype html>
      <html>
        <body>
          <script>self.__next_f.push([1,"5:[\\"$\\",\\"img\\",null,{\\"src\\":\\"https:\\u002F\\u002Fcdn.twibbonize.com\\u002Fframes\\u002Fapprouter-456.png\\"}]"])</script>
        </body>
      </html>
    `;
    assert.equal(
      extractTwibbonizePngFromHtml(appRouterHtml),
      'https://cdn.twibbonize.com/frames/approuter-456.png',
    );

    const ogImageHtml = `
      <!doctype html>
      <html>
        <head><meta property="og:image" content="https://cdn.example.com/twibbon-og.png?v=1" /></head>
        <body></body>
      </html>
    `;
    assert.equal(
      extractTwibbonizePngFromHtml(ogImageHtml),
      'https://cdn.example.com/twibbon-og.png?v=1',
    );

    assert.throws(
      () => extractTwibbonizePngFromHtml('<html><title>Just a moment...</title><body>cf-browser-verification</body></html>'),
      /Copy Image Address/,
    );
    assert.throws(
      () => extractTwibbonizePngFromHtml('<html><body>No png here</body></html>'),
      /Copy Image Address/,
    );
  });

  it('resolveFrameUrl supports direct PNG, App Router Twibbonize pages, browser headers, and verifies image/png content-type', async () => {
    const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
    let capturedHeaders = null;
    const mockAxios = {
      async request(config) {
        if (config.url === 'https://www.twibbonize.com/demo-camp' && config.method === 'GET') {
          capturedHeaders = config.headers;
          return {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
            data: '<script>self.__next_f.push([1,"{\\"frame\\":\\"https://assets.twibbonize.com/f/frame99.png\\"}"])</script>',
          };
        }
        if (config.url === 'https://www.twibbonize.com/blocked-cf' && config.method === 'GET') {
          const err = new Error('Forbidden');
          err.response = { status: 403 };
          throw err;
        }
        if (config.url === 'https://frame.cdn.twibbonize.com/contoh.png' && config.method === 'HEAD') {
          return {
            status: 200,
            headers: { 'content-type': 'image/png' },
            data: Buffer.alloc(0),
          };
        }
        if (config.url === 'https://frame.cdn.twibbonize.com/contoh.png' && config.method === 'GET') {
          throw new Error('Scraper must NOT be invoked for direct .png URLs on frame.cdn.twibbonize.com');
        }
        if (config.url === 'https://assets.twibbonize.com/f/frame99.png' && config.method === 'HEAD') {
          return {
            status: 200,
            headers: { 'content-type': 'image/png' },
            data: Buffer.alloc(0),
          };
        }
        if (config.url === 'https://cdn.example.com/not-png.jpg' && config.method === 'HEAD') {
          return {
            status: 200,
            headers: { 'content-type': 'image/jpeg' },
            data: Buffer.alloc(0),
          };
        }
        if (config.url === 'https://cdn.example.com/redirect-local.png' && config.method === 'HEAD') {
          return {
            status: 302,
            headers: { location: 'http://127.0.0.1/secret.png' },
            data: Buffer.alloc(0),
          };
        }
        throw new Error(`Unexpected request: ${config.method} ${config.url}`);
      },
    };

    const resolvedTwb = await resolveFrameUrl('https://www.twibbonize.com/demo-camp', {
      axiosInstance: mockAxios,
      lookupFn: publicLookup,
    });
    assert.equal(resolvedTwb, 'https://assets.twibbonize.com/f/frame99.png');
    assert.equal(capturedHeaders?.Referer, 'https://www.twibbonize.com/');
    assert.ok(capturedHeaders?.['Accept-Language']);
    assert.ok(capturedHeaders?.['User-Agent']);

    const directFrameCdn = await resolveFrameUrl('https://frame.cdn.twibbonize.com/contoh.png', {
      axiosInstance: mockAxios,
      lookupFn: publicLookup,
    });
    assert.equal(directFrameCdn, 'https://frame.cdn.twibbonize.com/contoh.png');

    await assert.rejects(
      () =>
        resolveFrameUrl('https://www.twibbonize.com/blocked-cf', {
          axiosInstance: mockAxios,
          lookupFn: publicLookup,
        }),
      /Copy Image Address/,
    );

    await assert.rejects(
      () =>
        resolveFrameUrl('https://cdn.example.com/not-png.jpg', {
          axiosInstance: mockAxios,
          lookupFn: publicLookup,
        }),
      /image\/png/,
    );

    await assert.rejects(
      () =>
        resolveFrameUrl('https://cdn.example.com/redirect-local.png', {
          axiosInstance: mockAxios,
          lookupFn: publicLookup,
        }),
    );
  });

  it('validates user attachments (JPG/PNG/WEBP) and composites frame over center-cropped photo in memory', async () => {
    assert.throws(() => validateUserImageAttachment(null), /Lampirkan 1 foto/);
    assert.throws(
      () => validateUserImageAttachment({ url: 'https://cdn.discordapp.com/a.gif', contentType: 'image/gif', name: 'a.gif' }),
      /Format foto tidak didukung/,
    );
    assert.doesNotThrow(() =>
      validateUserImageAttachment({ url: 'https://cdn.discordapp.com/a.webp', contentType: 'image/webp', name: 'a.webp', size: 1024 }),
    );

    // Build 120x120 transparent PNG frame with a solid red top border
    const frameBuffer = await sharp({
      create: {
        width: 120,
        height: 120,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 120, height: 20, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } },
          })
            .png()
            .toBuffer(),
          top: 0,
          left: 0,
        },
      ])
      .png()
      .toBuffer();

    // Build 300x180 blue JPEG user photo
    const photoBuffer = await sharp({
      create: {
        width: 300,
        height: 180,
        channels: 3,
        background: { r: 0, g: 120, b: 255 },
      },
    })
      .jpeg()
      .toBuffer();

    const resultBuffer = await composeTwibbon({ frameBuffer, photoBuffer });
    const resultMeta = await sharp(resultBuffer).metadata();
    assert.equal(resultMeta.format, 'png');
    assert.equal(resultMeta.width, 120);
    assert.equal(resultMeta.height, 120);
  });

  it('handles !twb in messageCreate via PrefixCommandHandler: validates input, sends status message, edits with twibbon-result.png, and handles errors safely', async () => {
    const app = await createBotApp({
      skipTempCleanup: true,
      cooldowns: new CooldownManager(0),
    });

    try {
      // 1. Missing URL
      const noUrlMsg = createMockMessage({ content: '!twb' });
      await messageCreateEvent.execute(noUrlMsg, app.context);
      assert.equal(noUrlMsg.getEvents().length, 1);
      assert.match(noUrlMsg.getEvents()[0].payload.content, /Masukkan URL frame twibbon/);

      // 2. Missing attachment
      const noAttMsg = createMockMessage({ content: '!twb https://example.com/frame.png' });
      await messageCreateEvent.execute(noAttMsg, app.context);
      assert.equal(noAttMsg.getEvents().length, 1);
      assert.match(noAttMsg.getEvents()[0].payload.content, /lupa melampirkan foto/);

      // 3. Dot prefix (.twb) must NOT trigger !twb
      const dotMsg = createMockMessage({ content: '.twb https://example.com/frame.png' });
      await messageCreateEvent.execute(dotMsg, app.context);
      assert.equal(dotMsg.getEvents().length, 0);

      // 4. Successful flow via mocked twibbon dependencies
      const frameBuffer = await sharp({
        create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
      })
        .png()
        .toBuffer();
      const photoBuffer = await sharp({
        create: { width: 100, height: 80, channels: 3, background: { r: 30, g: 150, b: 220 } },
      })
        .jpeg()
        .toBuffer();

      app.context.twibbon = {
        resolveFrameUrl: async () => 'https://assets.twibbonize.com/f/ok.png',
        fetchImageBuffer: async (_url, { requirePng }) => (requirePng ? frameBuffer : photoBuffer),
        composeTwibbon,
      };

      const okMsg = createMockMessage({
        content: '!twb https://www.twibbonize.com/demo-camp',
        attachments: [
          {
            url: 'https://cdn.discordapp.com/attachments/1/2/photo.jpg',
            contentType: 'image/jpeg',
            name: 'photo.jpg',
            size: 1024,
          },
        ],
      });
      await messageCreateEvent.execute(okMsg, app.context);

      const okEvents = okMsg.getEvents();
      assert.equal(okEvents.length, 2);
      assert.equal(okEvents[0].type, 'reply');
      assert.equal(okEvents[0].payload.content, 'Sedang memproses twibbon...');
      assert.equal(okEvents[1].type, 'edit');
      assert.equal(okEvents[1].payload.files.length, 1);
      assert.equal(okEvents[1].payload.files[0].name, TWIBBON_RESULT_FILENAME);

      // 5. Processing error (e.g., dead link / non-PNG) edits status message cleanly
      app.context.twibbon = {
        resolveFrameUrl: async () => {
          throw new Error('URL frame harus bertipe image/png (diterima: text/html).');
        },
        fetchImageBuffer: async () => frameBuffer,
        composeTwibbon,
      };

      const errMsg = createMockMessage({
        content: '!twb https://example.com/dead.html',
        userId: 'twb-user-2',
        attachments: [
          {
            url: 'https://cdn.discordapp.com/attachments/1/2/photo.png',
            contentType: 'image/png',
            name: 'photo.png',
            size: 1024,
          },
        ],
      });
      await messageCreateEvent.execute(errMsg, { ...app.context, logger: { error() {} } });

      const errEvents = errMsg.getEvents();
      assert.equal(errEvents.length, 2);
      assert.equal(errEvents[0].type, 'reply');
      assert.equal(errEvents[0].payload.content, 'Sedang memproses twibbon...');
      assert.equal(errEvents[1].type, 'edit');
      assert.match(errEvents[1].payload.content, /image\/png/);
    } finally {
      app.shutdown();
    }
  });
});
