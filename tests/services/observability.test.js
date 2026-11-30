import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createBotApp } from '../../src/index.js';
import { DownloadQueue } from '../../src/services/downloader/queue.js';
import { createLogger } from '../../src/utils/logger.js';

describe('Observability — Logger, Queue Drain & Graceful Shutdown', () => {
  it('createLogger respects LOG_LEVEL and emits structured JSON lines', () => {
    const captured = [];
    const sink = {
      error: (line) => captured.push(JSON.parse(line)),
      warn: (line) => captured.push(JSON.parse(line)),
      info: (line) => captured.push(JSON.parse(line)),
      debug: (line) => captured.push(JSON.parse(line)),
    };

    const warnLogger = createLogger({ level: 'warn', sink });
    warnLogger.debug('ignored');
    warnLogger.info('ignored');
    warnLogger.warn('disk-high', { usedMb: 900 });
    warnLogger.error('fatal-oops', { code: 500 });

    assert.equal(captured.length, 2);
    assert.equal(captured[0].level, 'warn');
    assert.equal(captured[0].message, 'disk-high');
    assert.equal(captured[0].usedMb, 900);
    assert.ok(captured[0].timestamp);
    assert.equal(captured[1].level, 'error');
    assert.equal(captured[1].code, 500);
  });

  it('DownloadQueue.drainPending rejects waiting jobs cleanly without crashing active slot', async () => {
    const queue = new DownloadQueue({ maxConcurrent: 1, maxQueueSize: 5 });
    let releaseActive;
    const activePromise = queue.enqueue(
      () => new Promise((resolve) => {
        releaseActive = resolve;
      }),
    );

    const pendingPromise = queue.enqueue(async () => 'should-not-run');
    assert.equal(queue.getActiveCount(), 1);
    assert.equal(queue.getPendingCount(), 1);

    const cancelled = queue.drainPending('Shutting down');
    assert.equal(cancelled, 1);
    assert.equal(queue.getPendingCount(), 0);

    await assert.rejects(() => pendingPromise, /Shutting down/);
    releaseActive('done');
    assert.equal(await activePromise, 'done');
  });

  it('app.shutdown clears AI conversation history and resolves cleanly', async () => {
    const app = await createBotApp({ skipTempCleanup: true });
    app.aiConversationManager.appendTurn({ guildId: 'g1', channelId: 'c1', userId: 'u1' }, 'hi', 'hello');
    assert.equal(app.aiConversationManager.getHistory({ guildId: 'g1', channelId: 'c1', userId: 'u1' }).length > 0, true);

    await app.shutdown();
    assert.equal(app.aiConversationManager.getHistory({ guildId: 'g1', channelId: 'c1', userId: 'u1' }).length, 0);
  });
});
