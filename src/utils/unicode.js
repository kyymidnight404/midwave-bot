/** Shared Unicode helpers for user-facing text. Lengths are grapheme clusters. */
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function segmentGraphemes(value) {
  return [...graphemeSegmenter.segment(String(value ?? ''))].map(({ segment }) => segment);
}

export function graphemeLength(value) {
  let length = 0;
  for (const _ of graphemeSegmenter.segment(String(value ?? ''))) length += 1;
  return length;
}

/** Truncate without splitting emoji sequences, combining marks, or other grapheme clusters. */
export function truncateGraphemes(value, maxLength, suffix = '') {
  const text = String(value ?? '');
  const limit = Math.max(0, Math.floor(Number(maxLength) || 0));
  const segments = graphemeSegmenter.segment(text);
  let result = '';
  let count = 0;
  for (const { segment } of segments) {
    if (count >= limit) return result + suffix;
    result += segment;
    count += 1;
  }
  return result;
}

/** Return a UTF-16 index no later than maxCodeUnits that is also a grapheme boundary. */
export function graphemeSafeIndex(value, maxCodeUnits) {
  const text = String(value ?? '');
  const limit = Math.max(0, Math.floor(Number(maxCodeUnits) || 0));
  let safeIndex = 0;
  for (const { index, segment } of graphemeSegmenter.segment(text)) {
    const end = index + segment.length;
    if (end > limit) break;
    safeIndex = end;
  }
  return safeIndex;
}

/** Canonical composition preserves meaning while making equivalent text compare consistently. */
export function normalizeUserText(value) {
  return String(value ?? '').normalize('NFC');
}
