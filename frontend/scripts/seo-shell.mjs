import { shared, shareImage } from '../src/share-metadata.js';
import { metadata, publicSeo } from '../src/public-seo.js';

const escape = text => text.replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' })[c]);

export function siteOrigin(value) {
  if (!value) return '';
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('SITE_URL must be the public site origin, without a path, credentials, query, or fragment.');
  }
  return url.origin;
}

export function staticSeo(html, site, path, { title, linkPreview = false, shareCard = null } = {}) {
  const entry = title ? null : metadata(site, path);
  const stripped = html.replace(/\s*<title>[^]*?<\/title>/i, '')
    .replace(/\s*<meta\b[^>]*\b(?:name|property)="(?:robots|description|og:[^"]+|twitter:[^"]+)"[^>]*>/gi, '')
    .replace(/\s*<link\b[^>]*\brel="canonical"[^>]*>/gi, '');
  // Keep WebApplication structured data on the home page, not on a legal/help document or the 404.
  const shell = path === '/' ? stripped : stripped.replace(/\s*<script type="application\/ld\+json">[^]*?<\/script>/gi, '');
  const preview = linkPreview && site ? metadata(site, '/') : null;
  const card = shareCard ?? shared;
  const documentTitle = entry?.title ?? title ?? 'Page not found | Ledgerline';
  const descriptors = entry?.tags ?? preview?.tags.map(([attr,key,value]) => [
    attr, key, key === 'og:url' ? '' : key.endsWith('title') ? documentTitle :
      key.endsWith('description') ? card.description :
      key.endsWith(':image') ? new URL(shareImage(card), site).href :
      key.endsWith('image:alt') ? card.title : value,
  ]).filter(([,key]) => key !== 'og:url') ?? [];
  const tags = descriptors.map(([attr,key,value]) => `    <meta ${attr}="${key}" content="${escape(value)}" />`);
  tags.unshift(`    <title>${escape(documentTitle)}</title>`);
  tags.push(entry ? `    <link rel="canonical" href="${escape(entry.canonical)}" />` : '    <meta name="robots" content="noindex" />');
  return shell.replace('</head>', tags.join('\n')+'\n  </head>');
}

export function publicSitemap(site) {
  const pages = Object.keys(publicSeo).map(path => `  <url><loc>${escape(new URL(path,site).href)}</loc></url>`);
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+pages.join('\n')+'\n</urlset>\n';
}
