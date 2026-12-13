import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import pg from 'pg';
import { createNewsletterApi } from '../src/newsletter.js';
import { makeToken, readToken } from '../src/newsletter-tokens.js';

const databaseUrl = process.env.STREAK_TEST_DATABASE_URL;
const env = { NEWSLETTER_SECRET:'synthetic-test-key', NEWSLETTER_POSTAL_ADDRESS:'Test mailing address' };

const request = async (handler,path,body) => {
  const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);
  Object.assign(req,{url:path,method:'POST',headers:{'content-type':'application/json'}});
  const response={};
  await handler(req,{writeHead(s){response.status=s;},end(json){response.body=JSON.parse(json);}});
  return response;
};

test('one-click newsletter tokens cannot view or edit preferences', () => {
  const stop=makeToken('unsubscribe','42',env);
  assert.equal(readToken('unsubscribe',stop,env),'42');
  assert.equal(readToken('manage',stop,env),null);
  assert.equal(readToken('confirm',stop,env),null);
});

test('newsletter does not send scheduled issues without a mailing address', async () => {
  const api=createNewsletterApi({query(){assert.fail('Do not read the send queue');}},{
    env:{NEWSLETTER_SECRET:env.NEWSLETTER_SECRET},
    mail:{transporter:{sendMail(){assert.fail('Do not send');}}},
  });
  await api.sendDueIssues();
});

test('real Postgres: caps opt-in resends, records consent once, and does not double-send issues', {skip:!databaseUrl}, async () => {
  const db = new pg.Pool({connectionString:databaseUrl});
  const email = randomUUID()+'@example.invalid';
  const at = new Date();
  const mails=[];
  const api=createNewsletterApi(db,{
    env,now:()=>new Date(at),
    mail:{provider:'gmail',from:'LedgerLine <test@example.invalid>',origin:'https://example.invalid',
      transporter:{async sendMail(mail){mails.push(mail);}}},
  });
  let issue;
  try {
    await Promise.all(Array.from({length:8},()=>api.startOptIn({email,topics:['Product updates'],frequency:'weekly'})));
    assert.equal(mails.length,3);
    const {rows:[sub]}=await db.query('SELECT id,status,resend_count FROM newsletter_subscribers WHERE email=$1',[email]);
    assert.equal(sub.status,'pending');
    assert.equal(sub.resend_count,3);
    const token=makeToken('confirm',sub.id,env,at.getTime());
    const confirmed=await Promise.all(Array.from({length:4},()=>request(api.confirm,'/api/newsletter/confirm',{token})));
    assert.ok(confirmed.every(r=>r.status===200));
    const audit=async action=>(await db.query('SELECT count(*)::int n FROM newsletter_consents WHERE email=$1 AND action=$2',[email,action])).rows[0].n;
    assert.equal(await audit('confirm'),1);

    ({rows:[issue]}=await db.query(`INSERT INTO newsletter_issues(number,title,slug,topic,body_md,status,scheduled_at)
      VALUES(19004,'Regression fixture',$1,'Product updates','Test only','scheduled',$2) RETURNING id`,['test-'+randomUUID(),at]));
    await Promise.all(Array.from({length:6},()=>api.sendDueIssues()));
    const issues=mails.filter(mail=>mail.subject.includes('#19004') && mail.to.address===email);
    assert.equal(issues.length,1);
    const oneClick=new URL(issues[0].headers['List-Unsubscribe'].match(/<([^>]+)>/)[1]);
    assert.equal(readToken('manage',oneClick.searchParams.get('token'),env),null);
    assert.match(issues[0].html,/Unsubscribe/);
    assert.match(issues[0].text,/Test mailing address/);
    const stops=await Promise.all(Array.from({length:4},()=>request(api.oneClickUnsubscribe,oneClick.pathname+oneClick.search)));
    assert.ok(stops.every(r=>r.status===200));
    assert.equal(await audit('unsubscribe'),1);
    assert.equal((await db.query('SELECT status FROM newsletter_subscribers WHERE id=$1',[sub.id])).rows[0].status,'unsubscribed');
  } finally {
    if(issue)await db.query('DELETE FROM newsletter_issues WHERE id=$1',[issue.id]);
    await db.query('DELETE FROM newsletter_consents WHERE email=$1',[email]);
    await db.query('DELETE FROM newsletter_subscribers WHERE email=$1',[email]);
    await db.end();
  }
});
