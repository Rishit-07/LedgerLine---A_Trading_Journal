import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createMentorToolsApi } from '../src/mentor-tools.js';
import { createMentorshipApi } from '../src/mentorship.js';

const driver = process.env.MENTOR_PGLITE;
const sid = '00000000-0000-4000-8000-000000000001';
const rosterId = '00000000-0000-4000-8000-000000000011';
const now = new Date('2026-12-04T09:00:00Z');
const publicNote = 'Focus on planning the exit';
const privateNote = 'Private mentor note';
const fixtureStats = { journal_days_30: 14, weekly_rules_pct: [{ week: '2026-11-30', pct: 82 }], rules_followed_pct: 82, streak: { current: 3, best: 6 }, results: 'not_shared' };
const plans = { hasPlan: async (_pool, uid, plan) => plan === 'mentor' ? uid === 'mentor' : uid !== 'lapsed' };

async function call(api, uid, url, payload) {
  const req = payload ? Readable.from([Buffer.from(JSON.stringify(payload))]) : {};
  Object.assign(req, { url, method:payload?'POST':'GET', headers:{'content-type':'application/json'}, uid });
  const reply = {};
  await api.handler(req, { writeHead(code) { reply.status = code; }, end(body) { reply.body = JSON.parse(body); } });
  return reply;
}

test('read-only mentor tools refuse progress without querying student data', async () => {
  for (const status of ['active', 'frozen']) {
    const pool = { query: async sql => {
      if (sql.includes('FROM spaces')) return { rows:[{id:sid,status}] };
      if (sql.includes('FROM mentor_verifications')) return { rows:[{status:'approved'}] };
      assert.fail('Student data must not be queried in a read-only space.');
    } };
    const api = createMentorToolsApi(pool, { authenticate: async req => ({uid:req.uid}), plans:{hasPlan:async()=>false} });
    assert.deepEqual(await call(api, 'mentor', '/api/mentor-tools?view=students'), {status:200,body:{frozen:true}});
  }
});

test('space access is read-only as soon as the owner loses paid access', async () => {
  const member = { status:'active', level1:true, space_id:sid, owner_id:'mentor', space_status:'active' };
  const writes = [];
  const pool = { query: async sql => {
    if (sql.includes('FROM spaces')) return { rows:[{id:sid,status:'active'}] };
    if (sql.includes('FROM mentor_verifications')) return { rows:[{status:'approved'}] };
    if (sql.startsWith('SELECT m.*, s.owner_id')) return { rows:[member] };
    if (sql.startsWith('SELECT * FROM space_sessions')) return { rows:[{id:'session'}] };
    if (sql.startsWith('DELETE FROM space_session_guests')) { writes.push(sql); return {rows:[]}; }
    assert.fail('Read-only checks must finish before fetching student details or writing work.');
  } };
  const api = createMentorToolsApi(pool, { authenticate:async req=>({uid:req.uid}),
    plans:{hasPlan:async (_pool, uid)=>uid === 'student'} });
  for (const view of ['student','export']) {
    assert.equal((await call(api,'mentor','/api/mentor-tools?view='+view)).status,403);
  }
  for (const action of ['submit','register','join_session']) {
    assert.equal((await call(api,'student','/api/mentor-tools',{action})).status,403);
  }
  assert.equal((await call(api,'student','/api/mentor-tools',{action:'unregister',session_id:'session'})).status,200);
  assert.equal(writes.length,1);
});

test('published mentor work reaches students without exposing private data, and progress respects consent', {skip:!driver}, async () => {
  const {PGlite} = await import(pathToFileURL(driver).href);
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
      CREATE TABLE spaces(id uuid PRIMARY KEY,name text,owner_id text,status text,space_rules text,welcome_message text);
      CREATE TABLE space_memberships(id uuid PRIMARY KEY,space_id uuid,student_id text,status text,level1 bool,level2 bool,level3 bool,joined_at timestamptz,remove_after timestamptz,via_link_id uuid);
      CREATE TABLE mentor_verifications(user_id text,status text,display_name text);
      CREATE TABLE user_profile(user_id text,display_name text,timezone text DEFAULT 'Asia/Kolkata');
      CREATE TABLE space_links(id uuid,space_id uuid,label text,created_at timestamptz);
      CREATE TABLE streak_days(user_id text,day date,kind text,PRIMARY KEY(user_id,day));
      CREATE TABLE student_rollups(student_id text,data jsonb,computed_at timestamptz);
      CREATE TABLE mentor_view_audit(space_id uuid, mentor_id text, student_id text, what text, at timestamptz DEFAULT now());
      INSERT INTO ledgerline_accounts VALUES ('reader'),('paused'),('lapsed'),('queued'),('someone-else');
      INSERT INTO spaces VALUES ('${sid}','Process Desk','mentor','active','','');
      INSERT INTO mentor_verifications VALUES ('mentor','approved','Mentor');
      INSERT INTO user_profile VALUES ('reader','Asha'),('paused','Paused'),('lapsed','Lapsed');
      INSERT INTO space_memberships VALUES ('${rosterId}','${sid}','reader','active',true,false,false,now(),NULL,NULL),
        (gen_random_uuid(),'${sid}','paused','paused',false,false,false,now(),NULL,NULL),
        (gen_random_uuid(),'${sid}','lapsed','active',true,false,false,now(),NULL,NULL),
        (gen_random_uuid(),'${sid}','queued','waitlist',false,false,false,now(),NULL,NULL);
    `);
    for (const migration of ['028_notifications','029_notification_settings','032_mentor_tools','061_notification_actor','094_notification_inbox_visibility']) {
      await db.exec(await readFile(new URL('../../database/migrations/'+migration+'.sql',import.meta.url),'utf8'));
    }
    await db.exec("INSERT INTO notification_prefs(user_id,kind,in_app) SELECT firebase_uid,'spaces',false FROM ledgerline_accounts");
    await db.query('INSERT INTO student_rollups VALUES($1,$2,now())',['reader',{key:'1v2',stats:fixtureStats}]);
    let ownerPaid = true;
    const args = {authenticate:async req=>({uid:req.uid}),
      plans:{hasPlan:async (pool, uid, plan, stamp)=> (uid !== 'mentor' || ownerPaid) &&
        plans.hasPlan(pool, uid, plan, stamp)},now:()=>now};
    const api = createMentorToolsApi(db,args);
    const post = async (payload) => assert.equal((await call(api,'mentor','/api/mentor-tools',payload)).status,200);
    await post({action:'rules',rules:'Discuss process, not calls.',welcome:'Welcome to the desk.'});
    await post({action:'agenda',week_start:'2026-11-30',body:'Review the journal'});
    await post({action:'announce',body:'Bring a journal entry'});
    await post({action:'announce',body:'Still scheduled',publish_at:'2026-12-05T09:00:00Z'});
    await post({action:'resource',folder:'Checklists',title:'The close checklist',url:'https://example.com/checklist'});
    await post({action:'session',title:'Friday review',starts_at:'2026-12-04T10:00:00Z',link:'https://meet.google.com/abc-defg-hij'});
    await post({action:'assignment',title:'Review a trade',body:'Explain your exit.'});
    const cohort = (await call(api,'mentor','/api/mentor-tools')).body;
    const assignmentId = cohort.assignments[0].id;
    const submission = await call(api,'reader','/api/mentor-tools',{action:'submit',assignment_id:assignmentId,body:'My planned exit.'});
    assert.equal(submission.status,200);
    const pending = (await call(api,'mentor','/api/mentor-tools')).body.assignments[0].submissions[0];
    assert.equal(pending.status,'submitted');
    await post({action:'review',assignment_id:assignmentId,student_id:'reader',note:'Write the exit rule before entry.'});
    assert.equal((await call(api,'mentor','/api/mentor-tools')).body.assignments[0].submissions[0].status,'reviewed');
    await post({action:'rubric',student_id:'reader',plan_quality:3,risk_rules:4,review_depth:3,consistency:4,note:publicNote});
    await db.query('INSERT INTO mentor_notes(space_id,student_id,body) VALUES($1,$2,$3)',[sid,'reader',privateNote]);
    await db.query('INSERT INTO space_rubrics(space_id,student_id,plan_quality,risk_rules,review_depth,consistency,note) VALUES($1,$2,3,3,3,3,$3)',[sid,'someone-else','Their personal rubric']);
    const feed = await call(api,'reader','/api/mentor-tools?view=feed');
    assert.equal(feed.status,200);
    const d = feed.body;
    assert.equal(d.welcome,'Welcome to the desk.');
    assert.equal(d.rules,'Discuss process, not calls.');
    assert.equal(d.agenda.body,'Review the journal');
    assert.deepEqual(d.announcements.map(a=>a.body),['Bring a journal entry']);
    assert.equal(d.resources[0].title,'The close checklist');
    assert.equal(d.sessions[0].title,'Friday review');
    assert.equal(d.assignments[0].title,'Review a trade');
    assert.equal(d.assignments[0].review_note,'Write the exit rule before entry.');
    assert.deepEqual(d.feedback.map(f=>f.note),[publicNote]);
    assert.doesNotMatch(JSON.stringify(d), /Private mentor note|Their personal rubric|meet\.google\.com/);
    for (const uid of ['queued','someone-else']) assert.equal((await call(api,uid,'/api/mentor-tools?view=feed')).status,404);
    const paused = (await call(api,'paused','/api/mentor-tools?view=feed')).body;
    assert.equal(paused.welcome,d.welcome);
    assert.equal(paused.read_only,true);
    assert.equal((await call(api,'lapsed','/api/mentor-tools?view=feed')).body.read_only,true);
    ownerPaid = false;
    const afterLapse = (await call(api,'reader','/api/mentor-tools?view=feed')).body;
    assert.equal(afterLapse.read_only,true);
    assert.deepEqual(afterLapse.assignments,d.assignments);
    ownerPaid = true;

    const roster = (await call(api,'mentor','/api/mentor-tools?view=students')).body;
    assert.deepEqual(roster.roster,[{id:rosterId,name:'Asha',journal_days_30:14,rules_followed_pct:82}]);
    assert.deepEqual(roster.heatmap,{hidden:'needs_3'});
    const feedbackRoster = (await call(api,'mentor','/api/mentor-tools?view=roster')).body.students;
    assert.deepEqual(feedbackRoster.find(row => row.student_id === 'reader'),{id:rosterId,student_id:'reader',name:'Asha'});
    await db.query('UPDATE student_rollups SET data=$1 WHERE student_id=$2',[{key:'1v2',stats:{...fixtureStats,journal_days_30:2}},'reader']);
    const checkIn = (await call(api,'mentor','/api/mentor-tools?view=students')).body;
    assert.deepEqual(checkIn.nudge,[{id:rosterId,name:'Asha',reason:'Journaled 2 of 30 days'}]);
    await db.query('UPDATE student_rollups SET data=$1 WHERE student_id=$2',[{key:'1v2',stats:fixtureStats},'reader']);
    const mentor = createMentorshipApi(db,args);
    const dash = await call(mentor,'mentor','/api/mentorship?view=dashboard&id='+rosterId);
    assert.equal(dash.status,200);
    assert.deepEqual(dash.body.students.find(s=>s.id===rosterId).stats,fixtureStats);
    assert.equal((await db.query("SELECT count(*)::int n FROM mentor_view_audit WHERE what='profile'")).rows[0].n,1);
    await db.query("UPDATE space_memberships SET level1=false,status='paused' WHERE student_id='reader'");
    const revoked = await call(mentor,'mentor','/api/mentorship?view=dashboard&id='+rosterId);
    assert.equal(revoked.body.students.find(s=>s.id===rosterId).stats,'not_sharing');
    await db.query("UPDATE spaces SET status='frozen'");
    assert.deepEqual((await call(api,'mentor','/api/mentor-tools?view=students')).body,{frozen:true});
  } finally { await db.close(); }
});
