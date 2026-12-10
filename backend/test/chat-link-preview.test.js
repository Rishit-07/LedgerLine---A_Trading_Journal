import test from 'node:test';
import assert from 'node:assert/strict';
import {createLinkPreview,previewImageUrl,safePreviewUrl,publicPreviewAddress} from '../src/chat-link-preview.js';
import {rejectText} from '../src/chat.js';

test('messages can share links after acceptance without relaxing the money or group-name rules',()=>{
  assert.match(rejectText('See https://ledgerline.dev'),/after the chat request/);
  assert.match(rejectText('See https://ledgerline.dev',{name:true}),/chat names/);
  assert.equal(rejectText('See https://ledgerline.dev',{allowLinks:true}),null);
  assert.match(rejectText('Claimed ₹1800 at https://ledgerline.dev',{allowLinks:true}),/money amounts/);
});
test('preview eligibility is public HTTPS with IPv4 only',()=>{
  assert.equal(safePreviewUrl('https://ledgerline.dev/trade#summary').href,'https://ledgerline.dev/trade');
  assert.equal(safePreviewUrl('http://ledgerline.dev/'),null);
  assert.equal(safePreviewUrl('https://teams.internal/'),null);
  assert.equal(safePreviewUrl('https://ledgerline.dev:8443/'),null);
  for(const ip of ['10.0.0.1','127.0.0.1','100.64.0.1','169.254.0.1','192.168.0.1','192.0.2.1','224.0.0.1','255.255.255.255','::1']) assert.equal(publicPreviewAddress(ip),false);
  assert.equal(publicPreviewAddress('8.8.8.8'),true);
});
test('preview chooses the first usable published thumbnail from the document head',()=>{
  const html='<head><!-- <meta property="og:image" content="https://wrong.dev/a.jpg"> --><meta content="/promo.jpg?fit=crop&amp;w=500" property="og:image"></head><body>';
  assert.equal(previewImageUrl(html,'https://ledgerline.dev/posts/x').href,'https://ledgerline.dev/promo.jpg?fit=crop&w=500');
  assert.equal(previewImageUrl('<body><meta property="og:image" content="/promo.jpg">','https://ledgerline.dev'),null);
});
test('article and direct previews return only vetted image bytes, never raw HTML or arbitrary markup',async()=>{
  const calls=[],jpg=Buffer.from('sanitized-fixture');
  const read=async(url,html,signal)=>{
    calls.push([url.href,html]);assert.ok(signal instanceof AbortSignal);
    return url.pathname.endsWith('jpg')?{type:'image/jpeg',bytes:Buffer.from('fixture-image')}:
      {type:'text/html',bytes:Buffer.from('<meta property="og:image" content="https://img.ledgerline.dev/thumb.jpg">')};
  };
  const prepare=async(bytes,uid)=>{assert.equal(String(bytes),'fixture-image');assert.equal(uid,'alice');return jpg;};
  const preview=createLinkPreview({read,prepare});
  assert.deepEqual(await preview('https://ledgerline.dev/story','alice'),{data:jpg.toString('base64')});
  assert.deepEqual(calls,[['https://ledgerline.dev/story',true],['https://img.ledgerline.dev/thumb.jpg',false]]);
  assert.deepEqual(await preview('https://img.ledgerline.dev/another.jpg','alice'),{data:jpg.toString('base64')});
  assert.equal(await createLinkPreview({read,prepare:async()=>null})('https://ledgerline.dev/story','alice'),null);
});
