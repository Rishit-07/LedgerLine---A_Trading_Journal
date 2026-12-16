// Only emphasize the source name supplied by the API. Both the name and the
// surrounding message are inserted as text, including user-written event titles.
export function emphasizeSource(parent, copy, name) {
  const text = String(copy ?? '');
  if (!name) { parent.append(text); return false; }
  const literal = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const edge = '[\\p{L}\\p{N}\\p{M}_]';
  const pattern = new RegExp(`(?<!${edge})${literal}(?!${edge})`, 'giu');
  let offset = 0;
  for (const match of text.matchAll(pattern)) {
    parent.append(text.slice(offset, match.index));
    const strong = document.createElement('strong');
    strong.className = 'notif-source-name';
    strong.textContent = match[0];
    parent.append(strong);
    offset = match.index + match[0].length;
  }
  parent.append(text.slice(offset));
  return offset > 0;
}
