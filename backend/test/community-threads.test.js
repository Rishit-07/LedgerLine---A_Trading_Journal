// Votes, reactions and attachments on the general feed, against a real Postgres (BILLING_TEST_DATABASE_URL, all migrations applied).
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { communityFeedStore } from '../src/community-feed.js';

const url = process.env.BILLING_TEST_DATABASE_URL;
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n' + 'x'.repeat(40) + '\n%%EOF\n');
const evil = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/OpenAction<</S/JavaScript/JS(app.alert(1))>>>>endobj\n' + 'x'.repeat(40) + '\n%%EOF\n');

test('threads: votes, reactions, documents', { skip: !url }, async () => {
  const pool = new pg.Pool({ connectionString: url });
  const store = communityFeedStore(async (sql, values) => (await pool.query(sql, values)).rows);
  const a = 'thr-a-' + randomUUID(), b = 'thr-b-' + randomUUID();
  for (const [u, n] of [[a, 'Asha'], [b, 'Ben']]) {
    await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)', [u]);
    await pool.query("INSERT INTO user_profile(user_id,display_name,onboarded_at) VALUES($1,$2,now())", [u, n]);
  }
  try {
    assert.equal((await store.ready()).socialEnabled, true);
    assert.equal((await store.list(b, {})).participated, false);
    const { id } = await store.change(a, { action: 'publish', kind: 'post', body: 'Hello', mediaKind: 'document', fileName: '../../my plan.pdf', media: pdf.toString('base64') });
    await assert.rejects(store.change(a, { action: 'publish', kind: 'post', body: 'x', mediaKind: 'document', fileName: 'a.pdf', media: evil.toString('base64') }), /valid PDF/);
    await assert.rejects(store.change(a, { action: 'publish', kind: 'post', body: 'x', mediaKind: 'document', fileName: 'a.pdf', media: Buffer.from('not a pdf at all, just text').toString('base64') }), /valid/);
    assert.equal((await store.thread(a, id)).participated, true);
    assert.equal((await store.thread(b, id)).participated, false);
    const doc = await store.media(b, id);
    assert.equal(doc.type, 'application/pdf'); assert.equal(doc.fileName, 'my plan.pdf');

    // votes: one per person, changeable, removable; score is the sum
    await store.change(b, { action: 'vote', target: 'post', id, value: 1 });
    await store.change(a, { action: 'vote', target: 'post', id, value: 1 });
    let [p] = (await store.list(b, {})).posts.filter((x) => x.id === id);
    assert.deepEqual([p.score, p.myVote], [2, 1]);
    await store.change(b, { action: 'vote', target: 'post', id, value: -1 });
    [p] = (await store.list(b, {})).posts.filter((x) => x.id === id);
    assert.deepEqual([p.score, p.myVote], [0, -1]);
    await store.change(b, { action: 'vote', target: 'post', id, value: 0 });
    await assert.rejects(store.change(b, { action: 'vote', target: 'post', id, value: 5 }), /Choose a vote/);

    // reactions: several per person, counted
    await store.change(b, { action: 'react', target: 'post', id, reaction: 'helpful', enabled: true });
    await store.change(b, { action: 'react', target: 'post', id, reaction: 'agree', enabled: true });
    await store.change(a, { action: 'react', target: 'post', id, reaction: 'helpful', enabled: true });
    await assert.rejects(store.change(b, { action: 'react', target: 'post', id, reaction: 'lol', enabled: true }), /Choose a reaction/);
    [p] = (await store.list(b, {})).posts.filter((x) => x.id === id);
    assert.deepEqual(p.reactions, { helpful: 2, agree: 1 }); assert.deepEqual(p.myReactions.sort(), ['agree', 'helpful']);

    // a reply with a PDF, a nested reply, votes and reactions on replies
    const r1 = await store.change(b, { action: 'reply', id, body: 'Nice', mediaKind: 'document', fileName: 'notes.pdf', media: pdf.toString('base64') });
    assert.equal((await store.list(b, {})).participated, true);
    const r2 = await store.change(a, { action: 'reply', id, parentId: r1.id, body: 'Thanks' });
    await store.change(a, { action: 'vote', target: 'reply', id: r1.id, value: 1 });
    await store.change(a, { action: 'react', target: 'reply', id: r1.id, reaction: 'insightful', enabled: true });
    const t = await store.thread(a, id);
    const reply = t.replies.find((x) => x.id === r1.id);
    assert.deepEqual([reply.score, reply.myVote, reply.mediaType, reply.fileName], [1, 1, 'application/pdf', 'notes.pdf']);
    assert.deepEqual(reply.reactions, { insightful: 1 });
    assert.equal(t.replies.find((x) => x.id === r2.id).parentId, r1.id);
    assert.equal((await store.replyMedia(a, r1.id)).type, 'application/pdf');
    await assert.rejects(store.change(a, { action: 'vote', target: 'reply', id: randomUUID(), value: 1 }), /unavailable/);
    await assert.rejects(store.change(a, { action: 'reply', id, body: 'x', mediaKind: 'video', media: 'AAAA' }), /image or a PDF/);

    // deleting the post removes votes, reactions and attachments with it
    await store.change(a, { action: 'delete_post', id });
    for (const table of ['community_feed_post_votes', 'community_feed_post_reactions', 'community_feed_reply_media', 'community_feed_reply_votes'])
      assert.equal((await pool.query(`SELECT count(*)::int n FROM ${table} WHERE ${table.includes('reply') ? 'reply_id' : 'post_id'} IN ($1,$2,$3)`, [id, r1.id, r2.id])).rows[0].n, 0, table);
  } finally {
    await pool.query('DELETE FROM user_profile WHERE user_id IN ($1,$2)', [a, b]).catch(() => {});
    await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid IN ($1,$2)', [a, b]).catch(() => {});
    await pool.end();
  }
});
