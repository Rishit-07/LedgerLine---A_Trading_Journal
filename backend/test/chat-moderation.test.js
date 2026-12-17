const reviewerEmail = 'reviewer@example.test';
process.env.REVIEWER_EMAIL = reviewerEmail;
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Readable,Writable} from 'node:stream';
import {unzipSync} from 'fflate';
import test from 'node:test';
import pg from 'pg';
import {createChat} from '../src/chat.js';
import {createTicketApi} from '../src/support-tickets.js';
import {applyChatEventSchema} from './helpers/chat-event-schema.js';

test('chat moderation, both users’ deletion views, read receipts, and private follow-up', {
  skip: process.env.RUN_LOCAL_ENCRYPTION_DB_TEST!=='1',
}, async()=>{
  const db=new pg.Client({connectionString:process.env.LOCAL_CHAT_TEST_DATABASE_URL || 'postgresql://postgres:local-ci-only@127.0.0.1:55432/ledgerline_encryption_test'});
  const schema='chat_test_'+randomUUID().replaceAll('-','');
  await db.connect();
  try{
    await db.query('CREATE SCHEMA '+schema);
    await db.query('SET search_path TO '+schema);
    await db.query(`CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
      CREATE TABLE user_profile(user_id text PRIMARY KEY,display_name text,profile_picture bytea);
      INSERT INTO ledgerline_accounts VALUES('alice'),('bob'),('outsider');
      CREATE TABLE streak_friends(user_id text,friend_user_id text,status text);
      INSERT INTO streak_friends VALUES('alice','bob','active');
      CREATE TABLE club_members(club_id bigint,user_id text);
      CREATE TABLE space_members(space_id bigint,user_id text);
      CREATE TABLE spaces(id bigint,owner_id text);
      CREATE TABLE space_memberships(space_id bigint,student_id text,status text);`);
    for(const file of ['025_admin_audit_log','027_support_tickets','028_notifications','058_chat','066_grievance_topic','067_chat_message_replies','091_chat_moderation','092_personal_chat_clear']){
      await db.query(await readFile(new URL('../../database/migrations/'+file+'.sql',import.meta.url),'utf8'));
    }
    await applyChatEventSchema(db.query.bind(db));
    await db.query(`CREATE TABLE support_ticket_files(id bigint,ticket_id bigint,author text,name text,mime text,size int,created_at timestamptz)`);
    const pool={query:(...args)=>db.query(...args),connect:async()=>({query:(...args)=>db.query(...args),release(){}})};
    const authenticate=async req=>req.uid==='admin'
      ? {uid:'admin',admin:true,mfa:true,email_verified:true,email:reviewerEmail}
      : {uid:req.uid};
    const {handler,admin}=createChat(pool,{authenticate});
    let emails=0;
    const {mine:tickets}=createTicketApi(pool,{transporter:{sendMail(){emails++;}}},{authenticate});
    const invoke=async(api,uid,url,body)=>{
      const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);
      Object.assign(req,{uid,url,method:body?'POST':'GET',headers:{'content-type':'application/json'}});
      let status,result;
      await api(req,{writeHead(code){status=code;},end(payload){result=JSON.parse(payload);}});
      return {status,result};
    };
    const room=randomUUID(),dm=randomUUID();
    await db.query("INSERT INTO chat_conversations(id,kind,created_by) VALUES($1,'group','alice'),($2,'direct','alice')",[room,dm]);
    await db.query("INSERT INTO chat_members(conversation_id,user_id) SELECT v,u FROM unnest($1::uuid[]) v CROSS JOIN unnest($2::text[]) u",[[room,dm],['alice','bob']]);
    const message=async(conv,from,body,minutes=0)=>(await db.query(`INSERT INTO chat_messages(conversation_id,sender_id,kind,body,created_at)
      VALUES($1,$2,'text',$3,now()-make_interval(mins=>$4)) RETURNING id::text`,[conv,from,body,minutes])).rows[0].id;
    const thread=(uid,id=room,suffix='')=>invoke(handler,uid,'/api/chat?id='+id+suffix);
    const post=(uid,action,message)=>invoke(handler,uid,'/api/chat',{id:room,action,...(message?{message}:{})});
    const review=(uid='admin',suffix='',body)=>invoke(admin,uid,'/api/chat-admin'+suffix,body);

    const original=await message(room,'bob','Exactly this message');
    const secret=await message(dm,'bob','Other conversation');
    const old=await message(room,'bob','Expired message',15);
    const fresh=await message(room,'bob','Recent message',14);
    assert.equal((await post('alice','report',secret)).status,404);
    assert.equal((await post('bob','report',original)).status,404);
    assert.equal((await post('alice','report',original)).status,201);
    assert.equal((await post('alice','report',original)).status,200);
    assert.equal((await post('alice','report')).status,201);
    assert.equal((await review('alice')).status,403);
    const report=(await review()).result.reports.find(r=>r.message_id===original);
    assert.equal(report.reported_id,'bob');
    assert.deepEqual(report.excerpt.map(m=>m.body),['Exactly this message']);

    assert.equal((await post('alice','delete_message',original)).status,404);
    assert.equal((await post('alice','hide_message',secret)).status,404);
    assert.equal((await post('alice','hide_message',original)).status,200);
    assert.equal((await post('alice','hide_message',original)).status,200);
    assert.ok(!(await thread('alice')).result.messages.some(m=>m.id===original));
    assert.ok((await thread('bob')).result.messages.some(m=>m.id===original&&!m.deleted));
    assert.equal((await thread('alice',room,'&search=Exactly')).result.results.length,0);
    assert.equal((await thread('alice',room,'&around='+original)).status,404);

    assert.equal((await post('bob','delete_message',old)).status,409);
    assert.equal((await post('alice','delete_message',fresh)).status,404);
    assert.equal((await post('bob','delete_message',fresh)).status,200);
    for(const uid of ['alice','bob']){
      assert.deepEqual((await thread(uid,room,'&status='+fresh)).result.messages,[{id:fresh,deleted:true}]);
      assert.equal((await thread(uid)).result.messages.find(m=>m.id===fresh).body,null);
    }
    assert.equal((await thread('alice',room,'&status='+secret)).result.messages.length,0);

    const send={id:report.id,action:'contact',recipient:'reporter',body:'Can you tell us more?'};
    assert.equal((await review('bob','',send)).status,403);
    const {ticket}=(await review('admin','',send)).result;
    assert.ok(ticket);
    assert.equal((await review('admin','',send)).result.existing,true);
    const ticketUrl='/api/tickets?id='+ticket;
    assert.equal((await invoke(tickets,'bob',ticketUrl)).status,404);
    assert.deepEqual((await invoke(tickets,'alice',ticketUrl)).result.messages.map(m=>m.body),['Can you tell us more?']);
    assert.equal((await invoke(tickets,'alice',ticketUrl,{id:ticket,body:'Here is my reply.'})).status,200);
    assert.deepEqual((await invoke(tickets,'alice',ticketUrl)).result.messages.map(m=>m.author),['admin','user']);
    assert.equal(emails,0);

    assert.equal((await post('alice','report',old)).status,201);
    const expiredReport=(await review()).result.reports.find(r=>r.message_id===old);
    assert.equal((await review('admin','',{id:expiredReport.id,action:'remove'})).status,200);
    assert.equal((await review('admin','',{id:expiredReport.id,action:'dismiss'})).status,409);
    assert.equal((await thread('bob')).result.messages.find(m=>m.id===old).body,null);
    assert.equal((await review('admin','?report='+expiredReport.id)).result.reports[0].excerpt[0].body,'Expired message');

    assert.equal((await review('admin','?report='+expiredReport.id)).result.reports[0].can_restore,true);
    assert.equal((await review('admin','',{id:expiredReport.id,action:'restore_message'})).status,200);
    assert.equal((await thread('bob')).result.messages.find(m=>m.id===old).body,'Expired message');
    assert.equal((await post('alice','hide_message',old)).status,200);
    assert.equal((await review('admin','',{id:expiredReport.id,action:'restore_message'})).status,409);

    const unsent=await message(room,'bob','Do not restore me');
    await post('alice','report',unsent);
    const unsentReport=(await review()).result.reports.find(r=>r.message_id===unsent);
    assert.equal((await review('admin','',{id:unsentReport.id,action:'remove'})).status,200);
    assert.equal((await post('bob','delete_message',unsent)).status,200);
    assert.equal((await review('admin','',{id:unsentReport.id,action:'restore_message'})).status,409);
    assert.equal((await db.query('SELECT body FROM chat_messages WHERE id=$1',[unsent])).rows[0].body,null);

    const audit=(await db.query('SELECT action,target,detail FROM admin_audit_log WHERE target=$1 ORDER BY id',[report.id])).rows;
    assert.deepEqual(audit.map(r=>r.action),['chat_report_submitted','chat_report_contacted']);
    assert.ok(!JSON.stringify(audit).includes('Exactly this message'));
    assert.equal((await thread('alice',dm)).result.seenThrough,'0');
    assert.equal((await thread('outsider',dm)).status,404);
    assert.equal((await thread('bob',dm)).result.seenThrough,secret);
    assert.equal((await thread('alice')).result.seenThrough,null);
    // Export only this participant’s visible history, including original allow-listed file bytes.
    const png=Buffer.from('89504e470d0a1a0a00','hex'), pdf=Buffer.from('%PDF synthetic fixture');
    const attached=await message(room,'bob','Photo in this chat');
    const expired=await message(room,'alice','Expired attachment');
    const file=async(id,name,mime,data)=>(await db.query(`INSERT INTO chat_files(message_id,name,mime,size,data)
      VALUES($1,$2,$3,$4,$5) RETURNING id::text`,[id,name,mime,data?.length??1,data])).rows[0].id;
    const included=await file(attached,'../../profile.png','image/png',png);
    const directFile=await file(secret,'other-chat.pdf','application/pdf',pdf);
    const directUrl='/api/chat?file='+directFile;
    const ownAttachment=await invoke(handler,'alice',directUrl);
    assert.equal(ownAttachment.status,200);
    assert.equal(ownAttachment.result.data,pdf.toString('base64'));
    assert.equal((await invoke(handler,'outsider',directUrl)).status,404);
    await db.query("INSERT INTO chat_blocks(blocker_id,blocked_id) VALUES('bob','alice')");
    assert.equal((await invoke(handler,'alice',directUrl)).status,404);
    assert.equal((await invoke(handler,'bob',directUrl)).status,404);
    await db.query("DELETE FROM chat_blocks WHERE blocker_id='bob' AND blocked_id='alice'");
    await db.query("UPDATE streak_friends SET status='inactive'");
    assert.equal((await invoke(handler,'alice',directUrl)).status,404);
    await db.query("UPDATE streak_friends SET status='active'");
    await file(expired,'expired.png','image/png',null);
    const exportZip=async(uid,id)=>{
      const req=Object.assign(Readable.from([]),{uid,url:'/api/chat?id='+id+'&export=zip',method:'GET'});
      let status,headers;
      const chunks=[];
      const res=new Writable({write(buffer,enc,done){chunks.push(buffer);done();}});
      res.writeHead=(code,head)=>{status=code;headers=head;};
      await handler(req,res);
      return {status,headers,bytes:Buffer.concat(chunks)};
    };
    await post('alice','report',attached);
    const photoReport=(await review()).result.reports.find(r=>r.message_id===attached);
    assert.equal((await review('admin','',{id:photoReport.id,action:'remove'})).status,200);
    assert.equal((await invoke(handler,'bob','/api/chat?file='+included)).status,404);
    const hiddenArchive=unzipSync((await exportZip('bob',room)).bytes);
    assert.ok(!Object.keys(hiddenArchive).some(name=>name.startsWith('attachments/')));
    assert.equal((await review('admin','',{id:photoReport.id,action:'restore_message'})).status,200);
    assert.equal((await invoke(handler,'bob','/api/chat?file='+included)).status,200);
    assert.equal((await exportZip('outsider',room)).status,404);
    const exported=await exportZip('alice',room);
    assert.equal(exported.status,200);
    assert.equal(exported.headers['Content-Type'],'application/zip');
    assert.match(exported.headers['Cache-Control'],/no-store/);
    const archive=unzipSync(exported.bytes);
    const path='attachments/message-'+attached+'-file-'+included+'.png';
    assert.deepEqual(Object.keys(archive).sort(),[path,'chat.json','chat.txt'].sort());
    assert.deepEqual(Buffer.from(archive[path]),png);
    const transcript=JSON.parse(Buffer.from(archive['chat.json']));
    assert.ok(transcript.messages.some(m=>m.id===attached&&m.attachment.path===path&&m.sentAt));
    assert.ok(transcript.messages.some(m=>m.id===expired&&m.attachment.available===false));
    for(const other of [original,secret,old,fresh])assert.ok(!transcript.messages.some(m=>m.id===other));

    assert.equal((await post('outsider','clear_chat')).status,404);
    assert.equal((await post('alice','clear_chat')).status,200);
    assert.deepEqual((await thread('alice')).result.messages,[]);
    assert.ok((await thread('bob')).result.messages.some(m=>m.id===attached));
    assert.equal((await invoke(handler,'alice','/api/chat?file='+included)).status,404);
    assert.equal((await invoke(handler,'bob','/api/chat?file='+included)).status,200);
    assert.equal((await thread('alice',room,'&search=Photo')).result.results.length,0);
    assert.equal((await thread('alice',room,'&around='+attached)).status,404);
    const after=await message(room,'bob','Arrived after clearing');
    assert.deepEqual((await thread('alice')).result.messages.map(m=>m.id),[after]);
    assert.equal((await thread('bob',dm)).result.messages[0].id,secret);
    const afterZip=unzipSync((await exportZip('alice',room)).bytes);
    assert.deepEqual(Object.keys(afterZip).sort(),['chat.json','chat.txt']);
    assert.deepEqual(JSON.parse(Buffer.from(afterZip['chat.json'])).messages.map(m=>m.id),[after]);
    await db.query('DELETE FROM chat_conversations WHERE id=$1',[room]);
    assert.equal((await review('admin','?report='+report.id)).result.reports[0].excerpt[0].id,original);
  }finally{
    await db.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE').finally(()=>db.end());
  }
});
