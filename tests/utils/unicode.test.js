import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { renderQcPng, validateQcText } from '../../src/utils/qcGenerator.js';
import { validateSayMessage, SAY_MAX_LENGTH } from '../../src/prefixCommands/say.js';
import { normalizeUserText, graphemeLength, segmentGraphemes, truncateGraphemes } from '../../src/utils/unicode.js';
import { truncateAbsenUsername } from '../../src/utils/absenBanner.js';
import { DEFAULT_KNOWLEDGE_FILE_PATH, KnowledgeStore } from '../../src/services/knowledge/store.js';

describe('Unicode text handling', () => {
  it('normalizes canonical equivalents and counts grapheme clusters', () => {
    assert.equal(normalizeUserText('e\u0301'), 'é');
    assert.equal(graphemeLength('éñ世界こんにちはمرحبا'), 14);
    assert.equal(graphemeLength('👨‍👩‍👧‍👦👩‍💻'), 2);
    assert.equal(segmentGraphemes('e\u0301')[0], 'e\u0301');
  });

  it('truncates only at grapheme boundaries', () => {
    const sample = 'A👨‍👩‍👧‍👦e\u0301B';
    const shortened = truncateGraphemes(sample, 3, '…');
    assert.equal(shortened, 'A👨‍👩‍👧‍👦e\u0301…');
    assert.equal(shortened.isWellFormed(), true);

    const canvas = createCanvas(120, 40);
    const ctx = canvas.getContext('2d');
    ctx.font = '16px sans-serif';
    const username = truncateAbsenUsername(ctx, '👨‍👩‍👧‍👦👩‍💻世界こんにちは', 40);
    assert.equal(username.isWellFormed(), true);
    assert.ok(!username.includes('\u200D...'));
  });

  it('accepts Unicode in command input and applies the message limit by grapheme', () => {
    const samples = ['é ñ', '世界 こんにちは', 'مرحبا', '👨‍👩‍👧‍👦 👩‍💻', 'e\u0301'];
    for (const sample of samples) assert.equal(validateSayMessage(sample).length > 0, true);
    assert.equal(graphemeLength(validateSayMessage('👩‍💻'.repeat(SAY_MAX_LENGTH))), SAY_MAX_LENGTH);
    assert.throws(() => validateSayMessage('👩‍💻'.repeat(SAY_MAX_LENGTH + 1)), { code: 'MESSAGE_TOO_LONG' });
    assert.equal(validateQcText('e\u0301'), 'é');
  });

  it('writes and reloads normalized Unicode JSON content intact', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midwave-unicode-'));
    const filePath = path.join(dir, 'botKnowledge.json');
    fs.copyFileSync(DEFAULT_KNOWLEDGE_FILE_PATH, filePath);
    try {
      const auth = { actorUserId: '123456789012345678', authorizedUserIds: ['123456789012345678'] };
      const store = new KnowledgeStore({ filePath });
      store.addEntry({
        id: 'unicode-storage-check',
        category: 'technical_knowledge',
        title: 'e\u0301 世界 مرحبا 👩‍💻',
        content: '世界 こんにちは مرحبا 👨‍👩‍👧‍👦',
      }, auth);

      const reloaded = new KnowledgeStore({ filePath }).load();
      const entry = reloaded.entries.find(({ id }) => id === 'unicode-storage-check');
      assert.equal(entry.title, 'é 世界 مرحبا 👩‍💻');
      assert.equal(entry.content, '世界 こんにちは مرحبا 👨‍👩‍👧‍👦');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('renders a Unicode Canvas card without throwing or producing an invalid PNG', () => {
    const png = renderQcPng('é ñ 世界 こんにちは مرحبا 👨‍👩‍👧‍👦 👩‍💻 e\u0301');
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.ok(png.length > 1000);
  });
});
