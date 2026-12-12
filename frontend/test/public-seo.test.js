import test from 'node:test';
import assert from 'node:assert/strict';
import { metadata, publicSeo } from '../src/public-seo.js';
import { publicSitemap, siteOrigin, staticSeo } from '../scripts/seo-shell.mjs';

const site='https://ledgerline.example';
const shell='<html><head><title>old</title><meta name="description" content="old"><link rel="canonical" href="https://old.example"><meta property="og:title" content="old"><script type="application/ld+json">{"name":"Ledgerline"}</script></head><body><script type="module" src="/assets/app.js"></script></body></html>';

test('public crawlers see one title, canonical and true image URL in source HTML',()=>{
  for(const path of Object.keys(publicSeo)) {
    const page=staticSeo(shell,site,path), values=metadata(site,path);
    assert.equal((page.match(/<title>/g)||[]).length,1);
    assert.equal((page.match(/rel="canonical"/g)||[]).length,1);
    assert.ok(page.includes('href="'+values.canonical+'"'));
    assert.ok(page.includes('property="og:image" content="'+site+'/ledgerline-preview.png"'));
    assert.ok(page.includes('name="twitter:card" content="summary_large_image"'));
    assert.equal(page.includes('application/ld+json'),path==='/');
    assert.ok(page.includes('/assets/app.js'));
    assert.ok(!page.includes('old.example'));
  }
  assert.match(staticSeo(shell,site,'/'),/Journal &amp; Process Score/);
});
test('sitemap lists only explicitly public pages and 404 is not indexable',()=>{
  const sitemap=publicSitemap(site);
  assert.equal((sitemap.match(/<loc>/g)||[]).length,Object.keys(publicSeo).length);
  assert.doesNotMatch(sitemap,/admin|dashboard|subscriptions|\bauth\b/);
  const notFound=staticSeo(shell,site,null);
  assert.match(notFound,/name="robots" content="noindex"/);
  assert.doesNotMatch(notFound,/rel="canonical"|og:image/);
});
test('canonical build config uses only a public origin',()=>{
  assert.equal(siteOrigin(site+'/'),site);
  assert.throws(()=>siteOrigin(site+'/review'));
  assert.throws(()=>siteOrigin('https://user:pw@example.com/'));
});

test('private and shared shells never inherit home metadata', () => {
  for (const linkPreview of [false, true]) {
    const page = staticSeo(shell, site, '/streak/share', { title: 'Shared streak | Ledgerline', linkPreview });
    assert.match(page, /<title>Shared streak \| Ledgerline<\/title>/);
    assert.match(page, /name="robots" content="noindex"/);
    assert.doesNotMatch(page, /rel="canonical"|application\/ld\+json|property="og:url"/);
    assert.equal(page.includes('property="og:title"'), linkPreview);
  }
});
