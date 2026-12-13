import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import pg from 'pg';
import { notify, bus, createNotificationApi } from '../src/notifications.js';
import { configureDelivery, flushPending } from '../src/notification-delivery.js';
import { createNotificationSettingsApi } from '../src/notification-settings.js';
import { runNotificationReminders } from '../src/notification-reminders.js';

const pglite = process.env.LEDGERLINE_PGLITE_MODULE;
const database = process.env.NOTIFICATION_TEST_DATABASE_URL;
const acct = 'notification-test-' + crypto.randomUUID();
const other = acct + '-other';
const holiday = acct + '-holiday';
const skipped = Array.from({length:405},(_,i)=>'notif-fair-'+acct+'-skip-'+String(i).padStart(3,'0'));
const late = 'notif-fair-'+acct+'-z';
const early = 'notif-fair-'+acct+'-a';
const emailFor = uid => uid + '@example.test';
const authenticate = async req => ({ uid: req.uid, email: emailFor(req.uid), email_verified: true });
const call = (handler, uid, method='GET', data, url='/') => new Promise((done,fail)=>{
  const req = Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []);
  Object.assign(req, { method, url, uid, headers: {'content-type':'application/json'} });
  Promise.resolve(handler(req,{writeHead(code){this.code=code;},end(text){done({code:this.code,body:JSON.parse(text)})}})).catch(fail);
});

test('recognizes unavailable external channel before changing a switch',async () => {
  const api = createNotificationSettingsApi({ query(){throw Error('Settings should not be changed');} },authenticate);
  const email = await call(api.main,acct,'PUT',{kind:'community',channel:'email',value:true});
  const push = await call(api.main,acct,'PUT',{kind:'community',channel:'push',value:true});
  assert.equal(email.code,503);
  assert.equal(push.code,503);
});

test('independent channels, summary cutoff, current toggles, locked alerts and journal schedule against Postgres', {skip:!pglite&&!database}, async () => {
  let pool, db;
  if (pglite) {
    const { PGlite } = await import(pglite);
    db = new PGlite();
    await db.exec(`
      CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
      CREATE TABLE user_profile(user_id text PRIMARY KEY REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
        timezone text DEFAULT 'Asia/Kolkata', markets text[] DEFAULT ARRAY['stocks'], streak_exchanges text[],onboarded_at timestamptz,streak_reminder_time time);
      CREATE TABLE trades(user_id text,opened_at timestamptz,reviewed_at timestamptz);
      CREATE TABLE streak_days(user_id text,day date);
      CREATE TABLE streak_state(user_id text,current int);
      CREATE TABLE streak_reminders_sent(user_id text,day date,PRIMARY KEY(user_id,day));
      CREATE TABLE journal_entries(user_id text,date date,is_rest_day bool,note text NOT NULL);
      CREATE TABLE exchange_holidays(exchange text,day date,closed bool,opens_at time,closes_at time);
    `);
    for (const migration of ['028_notifications','029_notification_settings','061_notification_actor','094_notification_inbox_visibility']) {
      await db.exec(await readFile(new URL('../../database/migrations/'+migration+'.sql',import.meta.url),'utf8'));
    }
    pool = { query: (...args)=>db.query(...args), connect: async()=>({query:(...args)=>db.query(...args),release(){}}) };
  } else pool = new pg.Pool({ connectionString:database });
  let inboxEvents=0;
  const email=[], push=[];
  const listen = ()=>inboxEvents++;
  configureDelivery({sendEmail: async (to,rows)=>email.push([to,rows.map(r=>r.title)]),
    sendPush: async (uid,rows)=>push.push([uid,rows.map(r=>r.title)])});
  bus.on(acct,listen);
  const settings = createNotificationSettingsApi(pool,authenticate,{email:true,push:true});
  const inbox = createNotificationApi(pool,authenticate);
  const time=(d,h,m=0)=>new Date(Date.UTC(2026,11,d,h,m));
  const add=(uid,kind,title,at)=>notify(pool,uid,kind,{title,createdAt:at,dedupe:'fixture:'+title});
  const pref=(kind,channel,value)=>call(settings.main,acct,'PUT',{kind,channel,value});
  try {
    for (const uid of [acct,other,holiday]) {
      await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)',[uid]);
      await pool.query(`INSERT INTO user_profile(user_id,timezone,markets,onboarded_at,streak_reminder_time)
        VALUES($1,'Asia/Kolkata',ARRAY['stocks'],now(),time '20:00')`,[uid]);
    }
    const get=await call(settings.main,acct);
    assert.deepEqual(get.body.capabilities,{email:true,push:true});
    assert.equal(get.body.hasEmail,true);
    assert.equal((await pref('community','push',true)).code,409);
    await call(settings.push,acct,'POST',{deviceId:'test-device',token:'synthetic-token'});
    await pref('community','push',true);
    await pref('community','email',true);
    await pref('community','in_app',false);

    // Dec 9 at 19:59 and 20:03 IST. No outgoing delivery while queued.
    await call(settings.main,acct,'PUT',{delivery:'daily'});
    await add(acct,'community','Before cutoff',time(9,14,29));
    await add(acct,'community','After cutoff',time(9,14,33));
    assert.equal(inboxEvents,0); assert.deepEqual(email,[]); assert.deepEqual(push,[]);
    await flushPending(pool,time(9,14,28));
    assert.deepEqual(email,[]);
    await flushPending(pool,time(9,14,36));
    assert.deepEqual(email,[[emailFor(acct),['Before cutoff']]]);
    assert.deepEqual(push,[[acct,['Before cutoff']]]);
    await flushPending(pool,time(9,15,0));
    assert.equal(email.length,1);
    // Opt-out cancels queued only for that channel. Inbox remains independent and
    // re-enabling it does not disclose an earlier external-only event.
    await pref('community','email',false);
    await pref('community','in_app',true);
    await flushPending(pool,time(10,14,31));
    assert.equal(email.length,1);
    assert.deepEqual(push.at(-1),[acct,['After cutoff']]);
    assert.deepEqual((await call(inbox.main,acct)).body.items,[]);

    await call(settings.main,acct,'PUT',{delivery:'instant',quiet:'22-07'});
    await pref('community','email',true);
    await add(acct,'community','Queued at night',time(10,17,0)); // 22:30 IST
    await add(acct,'security','New sign-in',time(10,17,1));
    assert.deepEqual(email.at(-1),[emailFor(acct),['New sign-in']]);
    assert.deepEqual(push.at(-1),[acct,['New sign-in']]);
    assert.equal(inboxEvents,2);
    await flushPending(pool,time(11,1,31)); // 07:01 IST
    assert.deepEqual(email.at(-1),[emailFor(acct),['Queued at night']]);
    assert.deepEqual(push.at(-1),[acct,['Queued at night']]);

    // Thursday/Friday values are deterministic; Saturday is a closed day.
    await pool.query("INSERT INTO journal_entries(user_id,date,is_rest_day,note) VALUES($1,'2026-12-11',true,'Rest day fixture')",[other]);
    const journal=[];
    const create=async (_pool,uid,kind,event)=>{journal.push([uid,kind,event.dedupe]);};
    await runNotificationReminders(pool,time(11,14,31),create);
    assert.deepEqual(journal,[[acct,'journal_reminder','journal-reminder:2026-12-11'],[holiday,'journal_reminder','journal-reminder:2026-12-11']].sort((a,b)=>a[0].localeCompare(b[0])));
    await runNotificationReminders(pool,time(11,14,36),create);
    await runNotificationReminders(pool,time(12,14,45),create);
    assert.equal(journal.length,2);
    // An opted-in, time-sensitive reminder is not sent in the next day's summary.
    // Quiet hours still win, but a 9 pm local event can go out in Daily mode.
    await call(settings.main,acct,'PUT',{delivery:'daily'});
    await pref('streak_risk','email',true);
    const streakAlert=new Date(Date.UTC(2026,11,11,16,1)); // 21:31 IST
    await add(acct,'streak_risk','Review before midnight',streakAlert);
    assert.deepEqual(email.at(-1),[emailFor(acct),['Review before midnight']]);
    await add(acct,'streak_risk','Stale at midnight',time(11,17,0)); // quiet starts 22 IST
    const count=email.length;
    await flushPending(pool,time(12,1,31));
    assert.equal(email.length,count);

    // More than four pages of weekend-closed candidates must not trap the
    // worker. It does bounded work this tick, then resumes at its keyset cursor.
    const makeCandidates = (ids, market) => pool.query(`
      WITH inserted AS (
        INSERT INTO ledgerline_accounts(firebase_uid) SELECT unnest($1::text[]) RETURNING firebase_uid
      ) INSERT INTO user_profile(user_id,timezone,markets,streak_exchanges,onboarded_at,streak_reminder_time)
        SELECT firebase_uid,'Asia/Kolkata',ARRAY[$2]::text[],'{}'::text[],now(),time '20:00' FROM inserted`,[ids,market]);
    await makeCandidates(skipped,'stocks');
    await makeCandidates([late],'crypto');
    const fair = [];
    const produce = async (_pool,uid,kind)=>fair.push([uid,kind]);
    await runNotificationReminders(pool,time(12,14,36),produce); // Saturday 20:06
    assert.deepEqual(fair,[], 'Stop after the bounded first sweep.');
    // Insert a newly eligible profile behind the cursor. It will be seen on wrap.
    await makeCandidates([early],'crypto');
    await runNotificationReminders(pool,time(12,14,41),produce);
    assert.deepEqual(fair,[[late,'journal_reminder']], 'Reach the later eligible recipient after 405 closed profiles.');
    await runNotificationReminders(pool,time(12,14,46),produce);
    assert.deepEqual(fair,[[late,'journal_reminder'],[early,'journal_reminder']], 'Start from the head again after the end.');
  } finally {
    configureDelivery({sendEmail:null,sendPush:null}); bus.off(acct,listen);
    if (db) await db.close(); else {
      await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid=ANY($1::text[])',[[acct,other,holiday,...skipped,late,early]]);
      await pool.end();
    }
  }
});
