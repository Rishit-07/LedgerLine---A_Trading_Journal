import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { prepareEventCover } from '../src/event-cover.js';

test('event covers are re-encoded, stripped of metadata and screened before storage', async () => {
  const source = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#476d8f' } })
    .withExif({ IFD0: { Copyright: 'Test owner' } }).jpeg().toBuffer();
  let seen = 0;
  const result = await prepareEventCover(source.toString('base64'), 'event-tester', async (bytes, uid) => {
    seen++;
    assert.equal(uid, 'event-tester');
    assert.equal((await sharp(bytes).metadata()).exif, undefined);
  });
  assert.equal(seen, 1);
  assert.equal((await sharp(result.image).metadata()).width, 1280);
  assert.equal((await sharp(result.thumbnail).metadata()).width, 160);
});

test('bad bytes or failed moderation never produce a publishable cover', async () => {
  await assert.rejects(prepareEventCover('SGVsbG8=', 'host', () => assert.fail('invalid data must not be screened')), { status: 400 });
  await assert.rejects(prepareEventCover('A'.repeat(3 * 1024 * 1024), 'host'), { status: 400 });
  const source = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#ddd' } }).png().toBuffer();
  await assert.rejects(prepareEventCover(source.toString('base64'), 'host', async () => {
    throw Object.assign(Error('Screening denied'), { status: 422 });
  }), (e) => e.problems?.coverImage === 'Screening denied');
});
