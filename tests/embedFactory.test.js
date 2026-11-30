import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  EMBED_COLORS,
  EMBED_FOOTER,
  createEmbed,
  paginateEmbeds,
  withAttribution,
} from '../src/utils/embedFactory.js';

function getTotalEmbedChars(embed) {
  const data = typeof embed.toJSON === 'function' ? embed.toJSON() : embed.data ?? {};
  const titleLen = data.title?.length ?? 0;
  const descLen = data.description?.length ?? 0;
  const footerLen = data.footer?.text?.length ?? 0;
  const authorLen = data.author?.name?.length ?? 0;
  const fieldsLen = (data.fields ?? []).reduce(
    (sum, f) => sum + (f.name?.length ?? 0) + (f.value?.length ?? 0),
    0,
  );
  return titleLen + descLen + footerLen + authorLen + fieldsLen;
}

describe('embedFactory — Standardized Midwave Embed System', () => {
  it('applies colors matching each EMBED_COLORS type', () => {
    for (const [type, expectedColor] of Object.entries(EMBED_COLORS)) {
      const embed = createEmbed({ type, title: `Test ${type}` }).toJSON();
      assert.equal(embed.color, expectedColor, `Color mismatch for type ${type}`);
    }
  });

  it('uses EMBED_FOOTER defaults on withAttribution when no custom footer exists', () => {
    assert.equal(EMBED_FOOTER.text, 'Midwave');
    assert.equal(EMBED_FOOTER.iconURL, 'attachment://logo.png');

    const embed = withAttribution(
      createEmbed({ type: 'INFO', title: 'Cuaca' }),
      'BMKG',
    ).toJSON();

    assert.equal(embed.footer?.text, 'Midwave • Sumber: BMKG');
    assert.equal(embed.footer?.icon_url, 'attachment://logo.png');
  });

  it('withAttribution preserves custom footer without overwriting it', () => {
    const customFooter = {
      text: '1/10 • kawaii mako',
      iconURL: 'https://example.com/icon.png',
    };
    const embed = createEmbed({
      type: 'MEDIA',
      title: 'Pinterest',
      footer: customFooter,
    });

    withAttribution(embed, 'Pinterest');
    const json = embed.toJSON();
    assert.equal(json.footer?.text, '1/10 • kawaii mako • Sumber: Pinterest');
    assert.equal(json.footer?.icon_url, 'https://example.com/icon.png');

    // Calling again with the same source does not duplicate it
    withAttribution(embed, 'Pinterest');
    assert.equal(embed.toJSON().footer?.text, '1/10 • kawaii mako • Sumber: Pinterest');
  });

  it('paginateEmbeds splits long chunks so cumulative chars per embed never exceed 6000', () => {
    const chunks = Array.from({ length: 12 }, (_, idx) => `Bagian ${idx + 1}: ${'x'.repeat(1200)}`);
    const pages = paginateEmbeds(chunks, {
      title: 'Hasil Panjang',
      footer: 'Midwave',
      maxCharsPerEmbed: 5500,
    });

    assert.ok(pages.length >= 3);
    for (const page of pages) {
      const total = getTotalEmbedChars(page);
      assert.ok(total <= 6000, `Embed exceeded 6000 chars: ${total}`);
    }
    assert.match(pages[0].toJSON().footer?.text ?? '', /Halaman 1\//);
  });

  it('ensures new EmbedBuilder appears only in src/utils/embedFactory.js', async () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const matches = [];

    async function walk(dir) {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(fullPath);
        } else if (entry.isFile() && entry.name.endsWith('.js')) {
          const content = await fs.readFile(fullPath, 'utf8');
          if (content.includes('new EmbedBuilder')) {
            matches.push(path.relative(process.cwd(), fullPath).replace(/\\/g, '/'));
          }
        }
      }
    }

    await walk(srcRoot);
    assert.deepEqual(matches, ['src/utils/embedFactory.js']);
  });
});
