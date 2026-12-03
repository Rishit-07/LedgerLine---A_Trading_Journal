// Votes and reactions on club discussions and replies, against a real Postgres (BILLING_TEST_DATABASE_URL, all migrations applied).
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { groupStore } from '../src/community.js';

const url = process.env.BILLING_TEST_DATABASE_URL;

test('club votes and reactions', { skip: !url }, async () => {
  const pool = new pg.Pool({ connectionString: url });
  const q = async (sql, values) => (await pool.query(sql, values)).rows;
  const store = groupStore(q, 'club');
  const [a, b, outsider] = ['cv-a-', 'cv-b-', 'cv-c-'].map((p) => p + randomUUID());
  for (const u of [a, b, outsider]) {
    await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)', [u]);
    await pool.query("INSERT INTO user_profile(user_id,display_name,onboarded_at) VALUES($1,$2,now())", [u, 'Member ' + u.slice(3, 4)]);
  }
  const [{ id: club }] = await q("INSERT INTO clubs(owner_id,name,description) VALUES($1,'Votes','test') RETURNING id", [a]);
  const [{ id: other }] = await q("INSERT INTO clubs(owner_id,name,description) VALUES($1,'Other','test') RETURNING id", [outsider]);
  for (const u of [a, b]) await q('INSERT INTO club_members(user_id,club_id) VALUES($1,$2)', [u, club]);
  await q('INSERT INTO club_members(user_id,club_id) VALUES($1,$2)', [outsider, other]);
  try {
    const [{ id: post }] = await q("INSERT INTO club_posts(club_id,author_id,kind,body) VALUES($1,$2,'discussion','Hello') RETURNING id::text AS id", [club, a]);
    const [{ id: reply }] = await q('INSERT INTO club_replies(topic_id,user_id,body) VALUES($1,$2,$3) RETURNING id::text AS id', [post, b, 'Nice']);
    const get = async (u) => {
      const out = await store.change(u, { action: 'vote', id: club, target: 'post', targetId: post, value: 0 });
      return out;
    };

    let data = await get(b);
    assert.equal(data.socialEnabled, true);
    let t = data.topics.find((x) => x.id === post);
    assert.deepEqual([t.score, t.myVote], [0, 0]);

    await store.change(b, { action: 'vote', id: club, target: 'post', targetId: post, value: 1 });
    data = await store.change(a, { action: 'vote', id: club, target: 'post', targetId: post, value: 1 });
    t = data.topics.find((x) => x.id === post);
    assert.deepEqual([t.score, t.myVote], [2, 1]);
    data = await store.change(b, { action: 'vote', id: club, target: 'post', targetId: post, value: -1 });
    t = data.topics.find((x) => x.id === post);
    assert.deepEqual([t.score, t.myVote], [0, -1]);
    await assert.rejects(store.change(b, { action: 'vote', id: club, target: 'post', targetId: post, value: 7 }), /valid vote/);

    await store.change(a, { action: 'react', id: club, target: 'reply', targetId: reply, reaction: 'insightful', enabled: true });
    data = await store.change(b, { action: 'react', id: club, target: 'reply', targetId: reply, reaction: 'insightful', enabled: true });
    t = data.topics.find((x) => x.id === post);
    assert.deepEqual(t.replies[0].reactions, { insightful: 2 });
    assert.deepEqual(t.replies[0].myReactions, ['insightful']);
    data = await store.change(b, { action: 'vote', id: club, target: 'reply', targetId: reply, value: 1 });
    assert.equal(data.topics.find((x) => x.id === post).replies[0].score, 1);
    await assert.rejects(store.change(b, { action: 'react', id: club, target: 'post', targetId: post, reaction: 'lol', enabled: true }), /valid reaction/);

    // Only members of the club the post belongs to can vote; a post cannot be reached through another club.
    await assert.rejects(store.change(outsider, { action: 'vote', id: club, target: 'post', targetId: post, value: 1 }), /unavailable/);
    await assert.rejects(store.change(outsider, { action: 'vote', id: other, target: 'post', targetId: post, value: 1 }), /unavailable/);
  } finally {
    await q('DELETE FROM clubs WHERE id=ANY($1::uuid[])', [[club, other]]);
    await q('DELETE FROM ledgerline_accounts WHERE firebase_uid=ANY($1)', [[a, b, outsider]]);
    await pool.end();
  }
});
