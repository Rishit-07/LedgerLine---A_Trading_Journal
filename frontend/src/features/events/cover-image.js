import { h } from './ui.js';

export const COVER_ACCEPT = 'image/jpeg,image/png,image/webp';
export const coverFileProblem = (file) => !file?.size || file.size > 2 * 1024 * 1024 || !COVER_ACCEPT.split(',').includes(file.type)
  ? 'Choose a JPG, PNG or WebP image up to 2 MB.' : '';

export async function encodeCover(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}

export function createCoverLoader(request, signal) {
  const queue = new Map();
  const pending = new Map(); // deduplicate list + online tray; scoped to this screen/account
  const load = (e, size) => {
    const k = e.coverImageVersion + ':' + size;
    if (!pending.has(k)) {
      const params = new URLSearchParams({ slug: e.slug, coverImage: size, v: e.coverImageVersion });
      pending.set(k, request('/api/events?' + params, 'GET').then((r) => {
        if (r?.type !== 'image/jpeg' || !r.data || r.data.length > 409600 || !/^[A-Za-z0-9+/]+={0,2}$/.test(r.data)) return '';
        return 'data:image/jpeg;base64,' + r.data;
      }).catch(() => { pending.delete(k); return ''; }));
    }
    return pending.get(k);
  };
  const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      const render = queue.get(entry.target); queue.delete(entry.target); render?.();
    }
    for (const el of queue.keys()) if (!el.isConnected) { observer.unobserve(el); queue.delete(el); }
  }, { rootMargin: '100px' });
  signal?.addEventListener('abort', () => { observer?.disconnect(); queue.clear(); pending.clear(); }, { once: true });
  return (container, e, size = 'thumb', current = () => true) => {
    if (!e.coverImageVersion || signal?.aborted) return;
    const render = async () => {
      const src = await load(e, size);
      if (src && !signal?.aborted && container.isConnected && current()) {
        const image = h('img', { class: 'ev-cover-photo', src, alt: '', decoding: 'async', 'aria-hidden': 'true' });
        image.addEventListener('error', () => image.remove(), { once: true });
        container.prepend(image);
      }
    };
    if (size === 'thumb' && observer) { queue.set(container, render); observer.observe(container); }
    else void render();
  };
}
