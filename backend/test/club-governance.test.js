import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { clubGovernance, clubPermissions } from '../src/club-governance.js';

test('governance safely stays unavailable before migration or without table grants', async () => {
  const queries = [];
  const model = clubGovernance(async (sql) => { queries.push(sql); return [{ enabled: false }]; });
  assert.equal(await model.ready(), false);
  assert.equal(await model.banned(randomUUID(), 'member'), false);
  assert.equal(await model.can('member', randomUUID(), 'rules', 'owner'), false);
  assert.deepEqual(await model.snapshot('member'), { governanceEnabled: false, governance: {}, rosterRoles: [] });
  await assert.rejects(model.change('owner', { action: 'rules', id: randomUUID(), rules: [] }, 'owner'), { status: 409 });
  assert.equal(queries.length, 1);
  assert.match(queries[0], /to_regclass/);
});

test('club governance validates role scope, hierarchy, bans and roster visibility in PostgreSQL', {
  skip: !process.env.CLUB_GOVERNANCE_PGLITE && !process.env.STREAK_TEST_DATABASE_URL,
}, async () => {
  let db, clean;
  if (process.env.CLUB_GOVERNANCE_PGLITE) {
    const { PGlite } = await import(pathToFileURL(process.env.CLUB_GOVERNANCE_PGLITE).href);
    db = new PGlite();
    clean = () => db.close();
  } else {
    const schema = 'test_' + randomUUID().replaceAll('-', '');
    const client = new pg.Client({ connectionString: process.env.STREAK_TEST_DATABASE_URL });
    await client.connect();
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema};`);
    db = { exec: (sql) => client.query(sql), query: (sql, params) => client.query(sql, params) };
    clean = async () => { await client.query('ROLLBACK'); await client.end(); };
  }
  const query = async (sql, params) => (await db.query(sql, params)).rows;
  const c1 = randomUUID(), c2 = randomUUID();
  const generate = (id, action, more = {}) => ({ id, action, ...more });
  const caseFor = (clubId, action, more) => generate(clubId, action, more);
  try {
    await db.exec(`
      CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
      CREATE TABLE user_profile(user_id text PRIMARY KEY REFERENCES ledgerline_accounts(firebase_uid), display_name text);
      CREATE TABLE clubs(id uuid PRIMARY KEY,owner_id text REFERENCES ledgerline_accounts(firebase_uid) NOT NULL);
      CREATE TABLE club_members(user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid),club_id uuid NOT NULL REFERENCES clubs(id),joined_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(user_id,club_id));
      CREATE TABLE club_requests(user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid),club_id uuid NOT NULL REFERENCES clubs(id),PRIMARY KEY(user_id,club_id));
      INSERT INTO ledgerline_accounts VALUES ('owner'),('moderator'),('peer'),('lower'),('plain'),('outsider');
      INSERT INTO user_profile VALUES ('lower','Lower account'),('peer','Peer account');
    `);
    assert.equal(await clubGovernance(query).ready(), false);
    await query('INSERT INTO clubs VALUES ($1,$3),($2,$3)', [c1, c2, 'owner']);
    await query("INSERT INTO club_members(user_id,club_id) VALUES ('owner',$1),('moderator',$1),('peer',$1),('lower',$1),('plain',$1),('owner',$2),('outsider',$2)", [c1, c2]);
    const migration = await readFile(new URL('../../database/migrations/070_club_governance.sql', import.meta.url), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    const governance = clubGovernance(query);
    assert.equal(await governance.ready(), true);
    const action = (actor, type, fields = {}, clubId = c1) => governance.change(actor, caseFor(clubId, type, fields), 'owner');
    const reject = (actor, type, fields = {}, status = 403, clubId = c1) => assert.rejects(action(actor, type, fields, clubId), { status });

    await action('owner', 'rules', { rules: [' Be respectful. ', 'No spam.'] });
    await reject('outsider', 'rules', { rules: ['Private data'] });
    await reject('plain', 'rules', { rules: [] });
    await reject('owner', 'rules', { rules: [null] }, 400);
    await reject('owner', 'rules', { rules: ['a'.repeat(301)] }, 400);
    await reject('owner', 'role_save', { name: 'Owner', priority: 20, permissions: [] }, 400);
    await reject('owner', 'role_save', { name: 'Unknown', priority: 20, permissions: ['admin'] }, 400);
    await reject('owner', 'role_save', { name: 'Unknown', priority: 101, permissions: [] }, 400);
    await action('owner', 'role_save', { name: 'Moderator', priority: 50, permissions: clubPermissions });
    await action('owner', 'role_save', { name: 'Junior', priority: 20, permissions: [] });
    await action('owner', 'role_save', { name: 'Other club', priority: 100, permissions: [] }, c2);
    await reject('owner', 'role_save', { name: 'MODERATOR', priority: 5, permissions: [] }, 409);
    const roles = (await governance.snapshot('owner')).governance[c1].roles;
    const role = roles.find(x => x.name === 'Moderator').id;
    const junior = roles.find(x => x.name === 'Junior').id;
    const external = (await governance.snapshot('owner')).governance[c2].roles[0].id;
    await reject('owner', 'role_assign', { member: 'plain', roleId: external }, 404);
    await reject('owner', 'role_delete', { roleId: external }, 404);
    await reject('owner', 'role_assign', { member: 'outsider', roleId: role }, 404);
    await action('owner', 'role_assign', { member: 'moderator', roleId: role });
    await action('owner', 'role_assign', { member: 'peer', roleId: role });
    await action('owner', 'role_assign', { member: 'lower', roleId: junior });
    assert.equal(await governance.can('moderator', c1, 'requests', 'owner'), true);
    assert.equal(await governance.can('moderator', c2, 'requests', 'owner'), false);
    const modView = await governance.snapshot('moderator');
    assert.equal(modView.governance[c1].viewerUid, 'moderator');
    assert.equal(modView.governance[c1].viewerPriority, 50);
    assert.equal(modView.governance[c2], undefined);
    assert.equal(modView.rosterRoles.some(r => r.clubId === c2), false);
    assert.ok(modView.rosterRoles.some(r => r.uid === 'owner' && r.roleName === 'Owner' && r.priority === 101));
    assert.ok(modView.rosterRoles.some(r => r.uid === 'plain' && r.roleName === 'Member' && r.priority === 0));
    assert.deepEqual(modView.governance[c1].rules, ['Be respectful.', 'No spam.']);
    assert.equal((await governance.snapshot('plain')).governance[c1].bans, undefined);
    await action('moderator', 'rules', { rules: ['Updated by moderator.'] });
    await reject('moderator', 'role_save', { roleId: junior, name: 'Too much power', priority: 100, permissions: [] });
    await reject('moderator', 'member_ban', { member: 'owner' });
    await reject('moderator', 'member_remove', { member: 'moderator' });
    await reject('moderator', 'member_remove', { member: 'peer' });
    await reject('moderator', 'member_ban', { member: 'peer' });
    await query("INSERT INTO club_requests VALUES ('lower',$1)", [c1]);
    await action('moderator', 'member_ban', { member: 'lower' });
    assert.equal(await governance.banned(c1, 'lower'), true);
    assert.equal(await governance.banned(c2, 'lower'), false);
    assert.equal((await query("SELECT * FROM club_requests WHERE club_id=$1 AND user_id='lower'", [c1])).length, 0);
    assert.equal((await query("SELECT * FROM club_member_roles WHERE club_id=$1 AND user_id='lower'", [c1])).length, 0);
    assert.deepEqual((await governance.snapshot('moderator')).governance[c1].bans, [{ uid: 'lower', name: 'Lower account', canUnban: true }]);
    assert.equal((await governance.snapshot('lower')).governance[c1], undefined);
    await action('moderator', 'member_unban', { member: 'lower' });
    assert.equal(await governance.banned(c1, 'lower'), false);
    assert.equal((await governance.snapshot('lower')).governance[c1], undefined);
    await action('owner', 'member_ban', { member: 'peer' });
    await reject('moderator', 'member_unban', { member: 'peer' });
    assert.deepEqual((await governance.snapshot('moderator')).governance[c1].bans, [{ uid: 'peer', name: 'Peer account', canUnban: false }]);
    await action('owner', 'member_unban', { member: 'peer' });
    await action('owner', 'role_delete', { roleId: role });
    assert.ok((await governance.snapshot('owner')).rosterRoles.some(r => r.clubId === c1 && r.uid === 'moderator' && r.roleName === 'Member'));
    assert.equal(await governance.can('moderator', c1, 'ban', 'owner'), false);
  } finally { await clean(); }
});
