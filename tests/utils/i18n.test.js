import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { execute as executeWeather } from '../../src/commands/weather.js';
import { getLocale, t } from '../../src/utils/i18n.js';

describe('i18n — Localization Helper & Dictionaries', () => {
  const originalLocale = process.env.BOT_LOCALE;

  afterEach(() => {
    if (originalLocale === undefined) {
      delete process.env.BOT_LOCALE;
    } else {
      process.env.BOT_LOCALE = originalLocale;
    }
  });

  it('defaults to id and switches to en when BOT_LOCALE=en', () => {
    delete process.env.BOT_LOCALE;
    assert.equal(getLocale(), 'id');
    assert.match(t('commands.weather.fetchError'), /BMKG saat ini/);

    process.env.BOT_LOCALE = 'en';
    assert.equal(getLocale(), 'en');
    assert.match(t('commands.weather.fetchError'), /Failed to fetch weather data from BMKG/);
  });

  it('interpolates placeholders and falls back cleanly on unknown keys', () => {
    assert.equal(
      t('commands.twibbon.frameNotFound', { frameId: 'mixue-crown' }, 'en'),
      'Frame template `mixue-crown` was not found.',
    );
    assert.equal(t('non.existent.key'), 'non.existent.key');
  });

  it('keeps id.json and en.json keys in sync', () => {
    const idJson = JSON.parse(fs.readFileSync(path.resolve('src/data/i18n/id.json'), 'utf8'));
    const enJson = JSON.parse(fs.readFileSync(path.resolve('src/data/i18n/en.json'), 'utf8'));

    function flattenKeys(obj, prefix = '') {
      return Object.entries(obj).flatMap(([k, v]) => {
        const next = prefix ? `${prefix}.${k}` : k;
        return typeof v === 'object' && v !== null ? flattenKeys(v, next) : [next];
      });
    }

    assert.deepEqual(flattenKeys(idJson).sort(), flattenKeys(enJson).sort());
  });

  it('renders English error message in /weather when BOT_LOCALE=en', async () => {
    process.env.BOT_LOCALE = 'en';
    const replies = [];
    const mockInteraction = {
      options: { getString: () => '' },
      async reply(payload) {
        replies.push(payload);
      },
    };

    await executeWeather(mockInteraction);
    assert.equal(replies.length, 1);
    assert.match(replies[0].embeds[0].toJSON().description, /Please enter a location in Indonesia/);
  });
});
