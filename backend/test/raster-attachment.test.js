import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { validRasterAttachment } from '../src/raster-attachment.js';

test('raster attachments accept the four supported image formats and identify decoded type', async () => {
  const source = sharp({ create: { width: 7, height: 9, channels: 3, background: '#4388bc' } });
  for (const format of ['png', 'jpeg', 'webp', 'gif']) {
    const output = await source.clone().toFormat(format).toBuffer();
    assert.equal(await validRasterAttachment(output, 'image/' + format), true);
    assert.equal(await validRasterAttachment(output.subarray(0, 4), 'image/' + format), false);
    assert.equal(await validRasterAttachment(output, format === 'png' ? 'image/jpeg' : 'image/png'), false);
  }
});

test('valid GIF frames remain acceptable under the combined pixel and frame budget', async () => {
  const frames = Buffer.alloc(4 * 4 * 3 * 2, 70);
  frames.fill(140, frames.length / 2);
  const gif = await sharp(frames, { raw: { width: 4, height: 8, pageHeight: 4, channels: 3 } }).gif({ delay: [100, 100] }).toBuffer();
  assert.equal((await sharp(gif).metadata()).pages, 2);
  assert.equal(await validRasterAttachment(gif, 'image/gif'), true);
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
