import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {Zip,ZipPassThrough} from 'fflate';
import {send} from './http.js';

const MAX_MESSAGES=10_000;
const MAX_BYTES=100*1024*1024;
const TYPES={
 'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp','application/pdf':'pdf',
 'text/plain':'txt','text/csv':'csv','audio/webm':'webm','audio/ogg':'ogg','audio/mp4':'m4a','audio/mpeg':'mp3','audio/wav':'wav',
 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx',
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx',
 'application/vnd.openxmlformats-officedocument.presentationml.presentation':'pptx',
};

const filename=(id,file,type)=>`attachments/message-${id}-file-${file}.${TYPES[type]??'bin'}`;
const oneLine=s=>String(s??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim();

async function* archive(db,id,uid,visibleTo,document,files){
 const pending=[];
 const zip=new Zip((error,bytes)=>{if(error)throw error;if(bytes.length)pending.push(bytes);});
 const add=(name,bytes)=>{
  const entry=new ZipPassThrough(name);zip.add(entry);entry.push(bytes,true);
  return pending.splice(0);
 };
 yield* add('chat.json',Buffer.from(JSON.stringify(document,null,2)));
 const transcript=[
  oneLine(document.title)||'LedgerLine conversation',
  'Times are UTC. This export contains only messages visible in this conversation at the time of export.',
  'Files that had already expired cannot be recovered.',
  ...document.messages.map(m=>{
   const from=oneLine(m.sender)|| (m.kind==='system'?'System':'Former member');
   const message=(m.text||'').replace(/\r\n?/g,'\n').replace(/\n/g,'\n    ');
   const attachment=m.attachment?(m.attachment.path??'Attachment unavailable')+' ('+oneLine(m.attachment.name)+')':'';
   return `[${m.sentAt}] ${from}: ${message}${attachment?'\n    '+attachment:''}`;
  }),
 ].join('\n\n');
 yield* add('chat.txt',Buffer.from(transcript));
 // Fetch bytes one at a time; the access check is repeated on the byte query itself.
 for(const attachment of files){
  const {rows:[f]}=await db.query(`SELECT f.data FROM chat_files f JOIN chat_messages g ON g.id=f.message_id
   JOIN chat_members m ON m.conversation_id=g.conversation_id AND m.user_id=$2 AND m.status='active'
   WHERE g.conversation_id=$1 AND f.id=$3 AND g.deleted_at IS NULL AND ${visibleTo('g','$2')}`,
   [id,uid,attachment.file]);
  if(!f?.data)throw new Error('Chat attachment unavailable in export snapshot.');
  yield* add(attachment.path,f.data);
 }
 zip.end();
 yield* pending;
}

export async function sendChatExport(pool,response,uid,id,{access,visibleTo}){
 const db=await pool.connect();
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await db.query("SET LOCAL statement_timeout='15s'");
  const room=await access(db,id,uid);
  const {rows}=await db.query(`SELECT g.id::text,g.kind,g.body,g.created_at,
   coalesce(nullif(p.display_name,''),CASE WHEN g.sender_id IS NOT NULL THEN 'Member' END) AS sender,
   f.id::text AS file,f.name,f.mime,octet_length(f.data) AS bytes
   FROM chat_messages g LEFT JOIN user_profile p ON p.user_id=g.sender_id LEFT JOIN chat_files f ON f.message_id=g.id
   WHERE g.conversation_id=$1 AND g.deleted_at IS NULL AND ${visibleTo('g','$2')}
   ORDER BY g.id LIMIT $3`,[id,uid,MAX_MESSAGES+1]);
  if(rows.length>MAX_MESSAGES||rows.reduce((sum,m)=>sum+(m.bytes??0)+Buffer.byteLength(m.body??'')*6+512,0)>MAX_BYTES){
   return send(response,413,{error:'This conversation is too large for one chat export. Nothing was changed.'});
  }
  const files=[];
  const messages=rows.map(r=>{
   const path=r.file&&r.bytes!==null?filename(r.id,r.file,r.mime):null;
   if(path)files.push({path,file:r.file});
   const attachment=r.file?{name:r.name,type:r.mime,path,available:!!path}:null;
   return {id:r.id,sender:r.sender,kind:r.kind,sentAt:r.created_at.toISOString(),text:r.body,attachment};
  });
  const document={format:'ledgerline-chat-export-1',title:room.title??'Direct message',exportedAt:new Date().toISOString(),messages};
  response.writeHead(200,{
   'Content-Type':'application/zip','Content-Disposition':'attachment; filename="ledgerline-chat.zip"',
   'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  });
  return await pipeline(Readable.from(archive(db,id,uid,visibleTo,document,files)),response);
 }finally{
  await db.query('ROLLBACK').catch(()=>{});
  db.release();
 }
}
