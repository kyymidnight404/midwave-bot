import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const I18N_DIR = path.resolve(__dirname, '../data/i18n');

const dictionaries = {
  id: JSON.parse(fs.readFileSync(path.join(I18N_DIR, 'id.json'), 'utf8')),
  en: JSON.parse(fs.readFileSync(path.join(I18N_DIR, 'en.json'), 'utf8')),
};

/**
 * Resolves the active bot locale (`id` by default, or `en` via `BOT_LOCALE=en`).
 *
 * @param {string | null} [override]
 * @returns {'id' | 'en'}
 */
export function getLocale(override = null) {
  const raw = String(override ?? process.env.BOT_LOCALE ?? 'id')
    .trim()
    .toLowerCase();
  return raw === 'en' ? 'en' : 'id';
}

function lookupPath(dict, key) {
  const parts = String(key ?? '').split('.');
  let current = dict;
  for (const part of parts) {
    if (!current || typeof current !== 'object' || !Object.hasOwn(current, part)) {
      return null;
    }
    current = current[part];
  }
  return typeof current === 'string' ? current : null;
}

/**
 * Translates a dot-separated i18n key using the active locale (default `id`,
 * override via `BOT_LOCALE=en`), interpolating `{var}` placeholders.
 *
 * @param {string} key
 * @param {Record<string, string | number>} [vars]
 * @param {string | null} [localeOverride]
 * @returns {string}
 */
export function t(key, vars = {}, localeOverride = null) {
  const locale = getLocale(localeOverride);
  const template =
    lookupPath(dictionaries[locale], key) ??
    lookupPath(dictionaries.id, key) ??
    String(key ?? '');

  if (!vars || typeof vars !== 'object') {
    return template;
  }

  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : match,
  );
}

export default t;
