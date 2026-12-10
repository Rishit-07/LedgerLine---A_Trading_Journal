// Only complete HTTP(S) or www links are turned into actions, never email fragments.
const CANDIDATE = /(?:^|[^\p{L}\p{N}@:/])((?:https?:\/\/|www\.)[^\s<>"'\x00-\x1f\x7f]+)/giu;

function trimEnding(value) {
  while (value) {
    const last = value.at(-1);
    if (/[.,!?;:]/.test(last)) { value = value.slice(0,-1); continue; }
    const open = {')':'(',']':'[','}':'{'}[last];
    if (open && value.split(last).length > value.split(open).length) { value = value.slice(0,-1); continue; }
    break;
  }
  return value;
}

export function chatLinks(text = '') {
  const links = [];
  for (const m of String(text).matchAll(CANDIDATE)) {
    const label = trimEnding(m[1]);
    if (label.includes('\\')) continue;
    try {
      const url = new URL(/^www\./i.test(label) ? 'https://'+label : label);
      if (url.username || url.password || !['http:','https:'].includes(url.protocol) || !url.hostname.includes('.')) continue;
      const start = m.index + m[0].length - m[1].length;
      links.push({start,end:start+label.length,label,href:url.href,hostname:url.hostname});
    } catch {}
  }
  return links;
}
