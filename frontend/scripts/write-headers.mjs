/* After `vite build`: writes dist/_headers (Netlify and Cloudflare Pages read this file) with security headers.
   The Content-Security-Policy hashes the one inline script in index.html, so it needs no 'unsafe-inline' for scripts.
   By default the policy is sent as Report-Only, so nothing breaks while you check the browser console.
   Set CSP_MODE=enforce when building to turn it on. On other hosts, copy these headers into the host's settings. */
import { createHash } from 'node:crypto';
import { access, readFile, readdir, writeFile } from 'node:fs/promises';
import { publicSeo } from '../src/public-seo.js';
import { publicSitemap, siteOrigin, staticSeo } from './seo-shell.mjs';

const clientDist = new URL('../dist/client/', import.meta.url);
const rootDist = new URL('../dist/', import.meta.url);
const dist = await access(new URL('index.html', clientDist)).then(() => clientDist, () => rootDist);
if (dist === clientDist) {
  // Event URLs run the Worker before static assets so it can add share metadata.
  // Validate the generated deploy config: without this binding, direct links are 500s.
  const deployRef = new URL('../.wrangler/deploy/config.json', import.meta.url);
  const deploy = JSON.parse(await readFile(deployRef, 'utf8'));
  const worker = JSON.parse(await readFile(new URL(deploy.configPath, deployRef), 'utf8'));
  if (worker.assets?.binding !== 'ASSETS') throw new Error('Cloudflare Worker is missing the ASSETS binding for event links.');
}
const html = await readFile(new URL('index.html', dist), 'utf8');
const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
  .map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);

const policy = [
  "default-src 'self'",
  `script-src 'self' 'inline-speculation-rules' ${hashes.join(' ')} https://apis.google.com https://accounts.google.com/gsi/client https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/ https://challenges.cloudflare.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.googleusercontent.com https://tile.openstreetmap.org",
  "media-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://firebaseappcheck.googleapis.com https://fcmregistrations.googleapis.com https://firebaseinstallations.googleapis.com https://lumberjack.razorpay.com",
  'frame-src https://ledger-line-d2e8c.firebaseapp.com https://accounts.google.com https://www.google.com/recaptcha/ https://recaptcha.google.com https://challenges.cloudflare.com https://www.google.com/maps',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

const header = process.env.CSP_MODE === 'enforce' ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only';
const rules = [
  '/*',
  `  ${header}: ${policy}`,
  '  Strict-Transport-Security: max-age=31536000; includeSubDomains',
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: strict-origin-when-cross-origin',
  // Events and Messages can open from the same document via SPA navigation.
  // Same-origin camera use still needs the browser's permission.
  '  Permissions-Policy: camera=(self), microphone=(self), geolocation=(), payment=()',
  '  Cross-Origin-Opener-Policy: same-origin-allow-popups',
  '  X-Frame-Options: DENY',
  '',
  '/assets/*',
  '  Cache-Control: public, max-age=31536000, immutable',
  '',
  '/metatrader/*',
  '  Cache-Control: public, max-age=3600',
  '',
  '/404.html',
  '  X-Robots-Tag: noindex',
  '',
].join('\n');
await writeFile(new URL('_headers', dist), rules);

// Real 404 status. Known pages are rewritten to index.html with a 200; there is deliberately NO catch-all rule, so any other address gets
// 404.html (a copy of the app shell that draws the "not in the book" page) with a genuine 404 status. Netlify and Cloudflare Pages both work this way.
// On Cloudflare Workers Static Assets (dist/client), _redirects rewriting to /index.html triggers html_handling 307 -> /, so Workers rely on not_found_handling: "single-page-application" instead.
import { appPages, adminPages, publicPages, prefixPages, legacyPages } from '../src/routes.js';
const site = siteOrigin(process.env.SITE_URL ?? 'https://ledgerline.ledgerline-team.workers.dev');
const known = [...new Set([...Object.keys(appPages), ...Object.keys(adminPages), ...legacyPages, ...publicPages.filter((p) => p !== '/'), ...prefixPages])];
if (dist === rootDist) {
  const redirectPages = known.filter((p) => !p.endsWith('/*'));
  const routes = redirectPages.map(p => `${p} ${site && Object.hasOwn(publicSeo,p) ? p+'.html' : '/index.html'} 200`);
  await writeFile(new URL('_redirects', dist), routes.join('\n') + '\n');
  console.log(`Wrote dist/_redirects (${known.length} pages) and dist/404.html.`);
} else {
  console.log('Cloudflare Workers build (dist/client): skipped _redirects (handled by single-page-application).');
}
// Search engines and link unfurlers read the initial HTML, not just the JavaScript after it loads.
const robots = ['User-agent: *', 'Allow: /', ...Object.keys(appPages).concat(Object.keys(adminPages), ['/auth', '/onboarding']).map((p) => `Disallow: ${p}`), ...(site ? [`Sitemap: ${site}/sitemap.xml`] : []), ''].join('\n');
await writeFile(new URL('robots.txt', dist), robots);
const font = (await readdir(new URL('assets/', dist))).find(f => /^schibsted-grotesk-latin-wght-normal.*\.woff2$/.test(f));
const shell = font ? html.replace('</head>', `    <link rel="preload" href="/assets/${font}" as="font" type="font/woff2" crossorigin />\n  </head>`) : html;
await writeFile(new URL('404.html',dist),staticSeo(shell,site,null));
if (site) {
  await writeFile(new URL('sitemap.xml', dist), publicSitemap(site));
  await Promise.all(Object.keys(publicSeo).map(path => writeFile(new URL(path==='/'?'index.html':path.slice(1)+'.html',dist),staticSeo(shell,site,path))));
  console.log('Wrote sitemap and static metadata for', site);
} else await writeFile(new URL('index.html', dist), shell);
console.log(`Wrote dist/_headers (${header}).`);
