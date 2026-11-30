import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { execute as executeAi } from '../../src/commands/ai.js';
import { buildAiDeliveryPayloads } from '../../src/services/aiResponseFormatter.js';
import { splitMarkdownSafe } from '../../src/utils/aiFormatter.js';

function getEmbedTotalChars(embed) {
  const data = typeof embed.toJSON === 'function' ? embed.toJSON() : embed.data ?? {};
  return (
    (data.title?.length ?? 0) +
    (data.description?.length ?? 0) +
    (data.footer?.text?.length ?? 0) +
    (data.author?.name?.length ?? 0) +
    (data.fields ?? []).reduce((sum, f) => sum + (f.name?.length ?? 0) + (f.value?.length ?? 0), 0)
  );
}

describe('AI Long Response Delivery & splitMarkdownSafe', () => {
  it('splitMarkdownSafe keeps fenced code blocks intact without cutting them in the middle', () => {
    const intro = 'Penjelasan singkat sebelum blok kode:\n\n';
    const pad = 'A'.repeat(180);
    const codeBlock = [
      '```js',
      'function hello(name) {',
      '  return `Halo ${name}`;',
      '}',
      '```',
    ].join('\n');
    const outro = '\n\nPenjelasan lanjutan setelah blok kode.';
    const text = `${intro}${pad}\n\n${codeBlock}${outro}`;

    const chunks = splitMarkdownSafe(text, 240);
    assert.ok(chunks.length >= 2);
    for (const chunk of chunks) {
      assert.ok(chunk.length <= 240);
    }

    // The entire code block must appear intact in a single chunk
    const blockChunk = chunks.find((c) => c.includes('function hello(name)'));
    assert.ok(blockChunk, 'Expected code block chunk');
    assert.ok(blockChunk.includes(codeBlock), 'Code block must remain completely intact');
  });

  it('delivers 12,000+ char AI response as 1 preview embed (<=5500 chars) + 1 .md file with escaped @everyone', async () => {
    const raw12k = `${'Penjelasan mendalam tentang arsitektur Node.js dan @everyone @here <@&12345>. '.repeat(175)}`;
    assert.ok(raw12k.length > 12_000);

    const payloads = buildAiDeliveryPayloads({
      text: raw12k,
      responseId: '998877',
    });

    assert.equal(payloads.length, 1);
    const payload = payloads[0];
    assert.equal(payload.content, null);
    assert.equal(payload.embeds.length, 1);
    assert.equal(payload.files.length, 1);
    assert.equal(payload.files[0].name, 'midwave-ai-response-998877.md');

    const embedJson = payload.embeds[0].toJSON();
    assert.ok(getEmbedTotalChars(payload.embeds[0]) <= 5500);
    assert.match(embedJson.footer?.text ?? '', /Full response attached\./);
    assert.equal(embedJson.description.includes('@everyone'), false);
    assert.equal(embedJson.description.includes('@\u200Beveryone'), true);

    const mdContent = payload.files[0].attachment.toString('utf8');
    assert.ok(mdContent.length > 12_000);
    assert.equal(mdContent.includes('@everyone'), false);
    assert.equal(mdContent.includes('@here'), false);
    assert.equal(mdContent.includes('@\u200Beveryone'), true);
    assert.equal(mdContent.includes('@\u200Bhere'), true);

    // End-to-end via executeAi (/ai & !ai)
    const events = [];
    const mockInteraction = {
      id: 'int-12k',
      user: { id: 'u-12k', bot: false },
      guildId: 'g-1',
      channelId: 'c-1',
      options: {
        getString: () => 'Jelaskan secara sangat panjang',
      },
      async deferReply() {
        events.push({ type: 'deferReply' });
      },
      async editReply(p) {
        events.push({ type: 'editReply', payload: p });
        return p;
      },
      async followUp(p) {
        events.push({ type: 'followUp', payload: p });
        return p;
      },
    };

    await executeAi(mockInteraction, {
      askAiWithWebSearch: async () => ({ text: raw12k, mode: 'direct' }),
    });

    const editEvents = events.filter((e) => e.type === 'editReply');
    const followUpEvents = events.filter((e) => e.type === 'followUp');
    assert.equal(editEvents.length, 1);
    assert.equal(followUpEvents.length, 0);
    assert.equal(editEvents[0].payload.embeds.length, 1);
    assert.equal(editEvents[0].payload.files.length, 1);
    assert.equal(editEvents[0].payload.files[0].name, 'midwave-ai-response-int-12k.md');
  });
});
