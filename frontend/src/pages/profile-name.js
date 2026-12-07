// Segment what the person sees as one character, not its constituent Unicode
// code points (such as the skin tone and joiner in 👩🏽‍💻 or the letters in 🇮🇳).
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const legacyCluster = /^(?:\p{Regional_Indicator}{2}|.[\p{Mark}\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200d.[\p{Mark}\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*)*)/u;

export function takeNameGraphemes(value, limit = 1) {
  const text = String(value ?? '').trim();
  if (segmenter) {
    let count = 0, result = '';
    for (const { segment } of segmenter.segment(text)) {
      if (count++ >= limit) break;
      result += segment;
    }
    return result;
  }
  let rest = text, result = '';
  for (let i = 0; i < limit && rest; i++) {
    const cluster = rest.match(legacyCluster)?.[0] || Array.from(rest)[0];
    result += cluster;
    rest = rest.slice(cluster.length);
  }
  return result;
}

export function profileInitials(name, limit = 2) {
  return String(name ?? '').trim().split(/\s+/).slice(0, limit)
    .map(word => takeNameGraphemes(word).toLocaleUpperCase()).join('') || 'L';
}
