import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { prepareRasterAttachment } from '../src/raster-attachment.js';

const maxBytes = 3 * 1024 * 1024;

test('raster attachments accept the four supported image formats and identify decoded type', async () => {
  const source = sharp({ create: { width: 7, height: 9, channels: 3, background: '#4388bc' } });
  for (const format of ['png', 'jpeg', 'webp', 'gif']) {
    const output = await source.clone().toFormat(format).toBuffer();
    const cleaned = await prepareRasterAttachment(output, 'image/' + format, maxBytes);
    assert.equal((await sharp(cleaned).metadata()).format, format);
    assert.equal(await prepareRasterAttachment(output.subarray(0, 4), 'image/' + format, maxBytes), null);
    assert.equal(await prepareRasterAttachment(output, format === 'png' ? 'image/jpeg' : 'image/png', maxBytes), null);
    assert.equal(await prepareRasterAttachment(output, 'image/' + format, 1), null);
  }
});

test('valid GIF frames and playback timing survive re-encoding under the combined pixel and frame budget', async () => {
  const frames = Buffer.alloc(4 * 4 * 3 * 2, 70);
  frames.fill(140, frames.length / 2);
  const gif = await sharp(frames, { raw: { width: 4, height: 8, pageHeight: 4, channels: 3 } }).gif({ delay: [100, 200], loop: 2 }).toBuffer();
  assert.equal((await sharp(gif).metadata()).pages, 2);
  const cleaned = await prepareRasterAttachment(gif, 'image/gif', maxBytes);
  const meta = await sharp(cleaned).metadata();
  assert.equal(meta.pages, 2);
  assert.deepEqual(meta.delay, [100, 200]);
  assert.equal(meta.loop, 2);
});

test('support upload rejects an incomplete image before opening a database transaction', async () => {
  const { Readable } = await import('node:stream');
  const { createTicketApi } = await import('../src/support-tickets.js');
  const png = await sharp({create:{width:8,height:8,channels:3,background:'#4477aa'}}).png().toBuffer();
  const req = Readable.from([Buffer.from(JSON.stringify({ticket:'1',name:'screenshot.png',data:png.subarray(0,4).toString('base64')}))]);
  Object.assign(req, { method: 'POST', url: '/api/ticket-files', headers: {'content-type':'application/json'} });
  let status;
  let dbTouched = false;
  const { files } = createTicketApi({ connect() { dbTouched = true; throw new Error('not expected'); } }, {}, { authenticate: async () => ({uid:'fixture-user'}) });
  await files(req, { writeHead(code) { status = code; }, end() {} });
  assert.equal(status, 415);
  assert.equal(dbTouched, false);
});

test('support upload stores a new image without the uploaded metadata', async () => {
  const { Readable } = await import('node:stream');
  const { createTicketApi } = await import('../src/support-tickets.js');
  const original = await sharp({create:{width:7,height:9,channels:3,background:'#4477aa'}})
    .withMetadata({orientation:6}).jpeg().toBuffer();
  assert.equal((await sharp(original).metadata()).orientation, 6);
  const req = Readable.from([Buffer.from(JSON.stringify({ticket:'1',name:'photo.jpg',data:original.toString('base64')}))]);
  Object.assign(req, { method: 'POST', url: '/api/ticket-files', headers: {'content-type':'application/json'} });
  let status, saved;
  const db = { async query(sql, values) {
    if (sql.startsWith('SELECT id')) return {rows:[{id:'1'}]};
    if (sql.startsWith('SELECT count')) return {rows:[{n:0}]};
    if (sql.startsWith('INSERT')) { saved = values; return {rows:[{id:'2'}]}; }
    return {rows:[]};
  }, release() {} };
  const { files } = createTicketApi({connect:async()=>db}, {}, {authenticate:async()=>({uid:'fixture-user'})});
  await files(req, {writeHead(code) { status = code; }, end() {}});
  assert.equal(status, 201);
  assert.equal(saved[3], 'image/jpeg');
  assert.equal(saved[4], saved[5].length);
  const metadata = await sharp(saved[5]).metadata();
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.icc, undefined);
  assert.equal(metadata.width, 9);
  assert.equal(metadata.height, 7);
});
