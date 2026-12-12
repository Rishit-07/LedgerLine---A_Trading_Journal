import test from 'node:test';
import assert from 'node:assert/strict';
import { groupHandler } from '../src/group-api.js';

const uid = 'viewer-fixture';
const post = '9007199254740993';
const reply = '9007199254740995';
const room = 'aabbccdd-1234-4456-8999-010203040506';

async function readClubTopics(topics) {
  const calls = [], social = [];
  const db = {
    async query(sql, values) {
      calls.push(sql);
      if (sql.includes('FROM club_posts t JOIN clubs c')) return { rows: structuredClone(topics) };
      if (sql.includes("FROM unnest(ARRAY['club_post_votes'")) return { rows: [{enabled: true}] };
      const table = sql.match(/FROM (club_(post|reply)_(votes|reactions)) WHERE /);
      if (table) {
        const [, name, type, op] = table;
        const id = type === 'post' ? post : reply;
        social.push({name, sql, values, id, column: type === 'post' ? 'topic_id' : 'reply_id'});
        return { rows: [op === 'votes' ? {id,score:2,mine:1} : {id,reaction:'helpful',total:3,mine:true}] };
      }
      return {rows: []};
    },
    release() { calls.push('release'); },
  };
  const handle = groupHandler({connect: async () => db}, async () => ({uid}), 'club');
  let status, body;
  await handle({method:'GET',url:'/api/clubs?id='+room}, {
    writeHead(code){ status = code; },
    end(json){ body = JSON.parse(json); },
  });
  assert.equal(status, 200);
  assert.equal(body.socialEnabled, true);
  assert.deepEqual(calls.slice(-2), ['COMMIT','release']);
  return { body, social };
}

test('club read uses indexed bigint predicates without changing string IDs, votes or reactions', async () => {
  const { body, social } = await readClubTopics([{id:post,kind:'discussion',replies:[{id:reply}]}]);
  assert.equal(social.length, 4);
  for (const call of social) {
    assert.ok(call.sql.includes('WHERE '+call.column+'=ANY($2::bigint[])'), call.sql);
    assert.deepEqual(call.values, [uid,[call.id]]);
  }
  const props = {score:2,myVote:1,reactions:{helpful:3},myReactions:['helpful']};
  assert.deepEqual(body.topics, [{id:post,kind:'discussion',replies:[{id:reply,...props}],...props}]);
});

test('club read avoids social queries when there are no corresponding IDs', async () => {
  const posts = await readClubTopics([{id:post,kind:'discussion',replies:[]}]);
  assert.deepEqual(posts.social.map(s => s.name), ['club_post_votes','club_post_reactions']);
  const empty = await readClubTopics([]);
  assert.deepEqual(empty.social, []);
  assert.deepEqual(empty.body.topics, []);
});
