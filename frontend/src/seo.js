import { metadata } from './public-seo.js';

export function applySeo(path) {
  const canonical = document.head.querySelector('link[rel=canonical]');
  const entry = metadata(canonical?.href ?? location.origin, path);
  if (!entry) return;
  document.title = entry.title;
  for (const [attribute, key, content] of entry.tags) {
    let tag = document.head.querySelector(`meta[${attribute}="${key}"]`);
    if (!tag) {
      tag = document.createElement('meta');
      tag.setAttribute(attribute, key);
      document.head.append(tag);
    }
    tag.content = content;
  }
  const address = canonical ?? document.createElement('link');
  address.rel = 'canonical'; address.href = entry.canonical;
  if (!canonical) document.head.append(address);
}
