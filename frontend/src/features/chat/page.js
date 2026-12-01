import {node,button} from '../../pages/workspace-ui.js';
import {communityAvatar} from '../../pages/profile-picture.js';
import './page.css';

const MAX_FILE=3*1024*1024,MAX_VOICE_SECONDS=120;
const FILE_TYPES='.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv,.docx,.xlsx,.pptx,image/*,application/pdf,text/plain';
const size=n=>n<1024*1024?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
const clock=v=>new Date(v).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'});
const dayLabel=v=>new Date(v).toLocaleDateString('en-IN',{dateStyle:'medium'});
const toBase64=blob=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]||'');r.onerror=()=>reject(new Error('Could not read that file.'));r.readAsDataURL(blob);});
const fromBase64=(b64,type)=>new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],{type});

export const messagesPage={title:'Messages',description:'Chat with people you are connected to, in pairs or small groups.',endpoint:'/api/chat',
 content:'<div class="ch" data-chat></div>',
 bind(page,{data,request}){
  const root=page.querySelector('[data-chat]');
  let chats=data.chats,current=null,threadSig='',polling=null,recording=null;
  const msg=node('p','','ch-msg');msg.setAttribute('role','status');
  const side=node('aside','','n-out ws-card ch-side'),main=node('section','','n-out ws-card ch-main');
  const rules=node('p','Chats are for people you are connected to or share a club or space with. Keep to process, not profit: no links and no money amounts. Files and voice notes are kept for 30 days. Messages are not end-to-end encrypted, so do not share passwords or account details. You can block or report anyone.','ch-rules');
  root.append(msg,node('div','','ch-grid'),rules);
  root.querySelector('.ch-grid').append(side,main);
  const say=t=>{msg.textContent=t;};
  const fail=e=>say(e.message||'Something went wrong.');

  /* ---------- list ---------- */
  function paintList(){
   side.replaceChildren();
   const head=node('div','','ch-side-head');head.append(node('h2','Chats'));
   const actions=node('div','','btn-row');actions.append(button('New chat',openNew),button('New group',openGroup));head.append(actions);side.append(head);
   const requests=chats.filter(c=>c.status==='request'),rest=chats.filter(c=>c.status!=='request');
   if(requests.length){side.append(node('h3','Requests','ch-sub'));for(const c of requests)side.append(row(c));}
   if(!rest.length&&!requests.length)side.append(node('p','No chats yet. Start one with a friend or someone in your club or space.','ch-empty'));
   for(const c of rest)side.append(row(c));
  }
  function row(c){
   const r=node('button','','ch-row');r.type='button';if(current===c.id)r.classList.add('ch-on');
   r.append(communityAvatar(c.title,null));
   const t=node('span','','ch-row-text');t.append(node('strong',(c.pinned_at?'📌 ':'')+(c.title||'Chat')),node('small',c.status==='request'?'Wants to chat':(c.preview||'No messages yet')));r.append(t);
   if(c.unread)r.append(node('span',String(c.unread),'ch-badge'));
   r.addEventListener('click',()=>open(c.id));return r;
  }
  async function refreshList(){try{const r=await request('/api/chat','GET');chats=r.chats;paintList();dispatchEvent(new CustomEvent('ledgerline:chat-unread',{detail:r.unread}));}catch{}}

  /* ---------- dialogs ---------- */
  function dialog(title,build){
   const d=document.createElement('dialog');d.className='n-out dash-dialog ch-dialog';d.setAttribute('aria-label',title);
   const h=node('h2',title),status=node('p','','ch-msg');status.setAttribute('role','status');
   const body=node('div','','ws-stack');const close=button('Close',()=>d.close());
   d.append(h,body,status,close);d.addEventListener('close',()=>d.remove());document.body.append(d);build(body,status,()=>d.close());d.showModal();return d;
  }
  async function openNew(){
   let people=[];try{people=(await request('/api/chat?people=1','GET')).people;}catch(e){return fail(e);}
   dialog('Start a chat',(body,status,close)=>{
    if(!people.length){body.append(node('p','You can message people you are connected to under People, or who share a club or space with you. No one is available yet.'));return;}
    body.append(node('p','The other person gets a request and chooses whether to accept.'));
    for(const p of people){const b=node('button','','ch-row');b.type='button';b.append(communityAvatar(p.name,null),node('strong',p.name));
     b.addEventListener('click',async()=>{try{const {id}=await request('/api/chat','POST',{action:'start',uid:p.uid});close();await refreshList();open(id);}catch(e){status.textContent=e.message;}});body.append(b);}
   });
  }
  async function openGroup(){
   let people=[];try{people=(await request('/api/chat?people=1','GET')).people;}catch(e){return fail(e);}
   dialog('New group',(body,status,close)=>{
    if(!people.length){body.append(node('p','No one is available to add yet. Connect with people first.'));return;}
    const title=node('input','','n-out');title.maxLength=60;title.placeholder='Group name';title.setAttribute('aria-label','Group name');body.append(title,node('p','People you add get a request and join when they accept. Up to 20 people.'));
    const boxes=[];for(const p of people){const l=node('label','','ch-check');const c=node('input');c.type='checkbox';c.value=p.uid;l.append(c,node('span',p.name));boxes.push(c);body.append(l);}
    const go=node('button','Create group','btn btn-primary');go.type='button';
    go.addEventListener('click',async()=>{go.disabled=true;try{const {id}=await request('/api/chat','POST',{action:'group_create',title:title.value,members:boxes.filter(b=>b.checked).map(b=>b.value)});close();await refreshList();open(id);}catch(e){status.textContent=e.message;go.disabled=false;}});body.append(go);
   });
  }
  function openReport(c,messageId){
   dialog('Report this chat',(body,status,close)=>{
    body.append(node('p','The last messages in this chat are sent to the Ledgerline team for review. The other person is not told.'));
    const reason=node('select','','n-out');reason.setAttribute('aria-label','Reason');for(const [v,l] of [['spam','Spam'],['harassment','Harassment'],['broker-promotion','Promoting a broker or signals'],['profit-claims','Profit claims'],['other','Something else']])reason.append(new Option(l,v));
    const note=node('textarea','','n-out');note.maxLength=500;note.rows=3;note.placeholder='Anything we should know (optional)';note.setAttribute('aria-label','Note');
    const go=node('button','Send report','btn btn-primary');go.type='button';
    go.addEventListener('click',async()=>{go.disabled=true;try{await request('/api/chat','POST',{action:'report',id:c.id,reason:reason.value,note:note.value,message:messageId});status.textContent='Thanks. We will review it.';}catch(e){status.textContent=e.message;go.disabled=false;}});
    body.append(reason,note,go);
   });
  }

  /* ---------- thread ---------- */
  async function open(id){
   current=id;threadSig='';paintList();
   history.replaceState(null,'','/messages?chat='+encodeURIComponent(id));
   await paintThread(true);
   clearInterval(polling);polling=setInterval(()=>{if(!page.isConnected){clearInterval(polling);return;}if(!document.hidden){void paintThread(false);void refreshList();}},4000);
  }
  async function act(action,extra={},done){try{await request('/api/chat','POST',{action,id:current,...extra});if(done)say(done);await refreshList();await paintThread(true);}catch(e){fail(e);}}
  async function paintThread(force){
   let t;try{t=await request('/api/chat?id='+encodeURIComponent(current),'GET');}catch(e){main.replaceChildren(node('p',e.message,'ch-empty'));current=null;paintList();return;}
   const sig=t.status+'|'+t.title+'|'+t.members.map(m=>m.uid+m.status).join()+'|'+t.messages.map(m=>m.id+(m.deleted?'x':'')).join();
   if(!force&&sig===threadSig)return;threadSig=sig;
   const stick=main.querySelector('.ch-log')?main.querySelector('.ch-log').scrollHeight-main.querySelector('.ch-log').scrollTop-main.querySelector('.ch-log').clientHeight<80:true;
   const draft=main.querySelector('textarea')?.value??'';
   main.replaceChildren();
   const head=node('div','','ch-head'),info=node('div','','ch-head-text');
   info.append(node('h2',t.title),node('small',t.kind==='group'?t.members.filter(m=>m.status==='active').length+' people'+(t.members.some(m=>m.status==='request')?' · '+t.members.filter(m=>m.status==='request').length+' invited':''):'One to one'));
   const menu=node('div','','btn-row');
   const mine=chats.find(c=>c.id===current)||{};
   menu.append(button(mine.pinned_at?'Unpin':'Pin',()=>act(mine.pinned_at?'unpin':'pin')),button(mine.muted?'Unmute':'Mute',()=>act(mine.muted?'unmute':'mute')),button('Report',()=>openReport({id:current})));
   const other=t.kind==='direct'?t.members.find(m=>!m.you):null;
   if(other)menu.append(button('Block',()=>{if(confirm('Block '+other.name+'? You will not be able to message each other.'))act('block',{uid:other.uid},'Blocked.').then(()=>{current=null;main.replaceChildren();refreshList();});}));
   if(t.kind==='group'){
    if(t.role==='owner'){menu.append(button('Rename',()=>{const n=prompt('Group name',t.title);if(n)act('rename',{title:n});}),button('Add person',addPerson(t)));}
    menu.append(button('Leave',()=>{if(confirm('Leave this group?'))act('leave').then(()=>{current=null;main.replaceChildren();refreshList();});}));
   }
   head.append(info,menu);main.append(head);
   if(t.status==='request'){
    const b=node('div','','ch-request');b.append(node('p',t.kind==='group'?'You were invited to this group.':t.title+' wants to chat with you. Messages you send stay hidden until you accept.'));
    const a=node('div','','btn-row');const yes=node('button','Accept','btn btn-primary');yes.type='button';yes.addEventListener('click',()=>act('accept'));a.append(yes,button('Decline',()=>act('decline').then(()=>{current=null;main.replaceChildren();refreshList();})),button('Block and report',()=>openReport({id:current})));b.append(a);main.append(b);
   }
   const log=node('div','','ch-log');log.setAttribute('role','log');log.setAttribute('aria-live','polite');
   let lastDay='';
   for(const m of t.messages){
    const d=dayLabel(m.created_at);if(d!==lastDay){log.append(node('div',d,'ch-day'));lastDay=d;}
    if(m.kind==='system'){log.append(node('div',m.body,'ch-system'));continue;}
    const mineMsg=m.sender_id&&t.members.find(x=>x.you)&&m.sender===t.members.find(x=>x.you).name&&t.members.find(x=>x.you).uid===m.sender_id;
    const bubble=node('div','','ch-msg-row'+(mineMsg?' ch-mine':''));const card=node('div','','ch-bubble');
    if(t.kind==='group'&&!mineMsg)card.append(node('small',m.sender,'ch-from'));
    if(m.deleted)card.append(node('em','This message was deleted.','ch-deleted'));
    else{
     if(m.kind==='text')card.append(node('span',m.body));
     else if(m.kind==='file')card.append(fileCard(m));
     else card.append(voiceCard(m));
     if(m.kind!=='text'&&m.body)card.append(node('span',m.body));
    }
    card.append(node('small',clock(m.created_at),'ch-time'));
    if(mineMsg&&!m.deleted){const del=node('button','Delete','ch-del');del.type='button';del.addEventListener('click',()=>act('delete_message',{message:m.id}));card.append(del);}
    else if(!mineMsg&&!m.deleted){const rp=node('button','Report','ch-del');rp.type='button';rp.addEventListener('click',()=>openReport({id:current},m.id));card.append(rp);}
    bubble.append(card);log.append(bubble);
   }
   if(!t.messages.length)log.append(node('p','No messages yet. Say hello.','ch-empty'));
   main.append(log);
   if(t.status==='active')main.append(composer(t,draft));
   if(stick)log.scrollTop=log.scrollHeight;
  }
  const addPerson=t=>async()=>{
   let people=[];try{people=(await request('/api/chat?people=1','GET')).people;}catch(e){return fail(e);}
   const have=new Set(t.members.map(m=>m.uid));people=people.filter(p=>!have.has(p.uid));
   dialog('Add a person',(body,status,close)=>{if(!people.length)body.append(node('p','No one else to add.'));for(const p of people){const b=node('button','','ch-row');b.type='button';b.append(communityAvatar(p.name,null),node('strong',p.name));b.addEventListener('click',async()=>{try{await request('/api/chat','POST',{action:'add',id:t.id,uid:p.uid});status.textContent='Invited.';close();await paintThread(true);}catch(e){status.textContent=e.message;}});body.append(b);}});
  };
  async function download(m){const d=await request('/api/chat?file='+encodeURIComponent(m.file_id),'GET');return {d,blob:fromBase64(d.data,d.type)};}
  function fileCard(m){
   const box=node('div','','ch-file');box.append(node('strong',m.file_name),node('small',size(m.file_size)));
   if(!m.file_ready){box.append(node('small','Removed after 30 days','ch-deleted'));return box;}
   const a=node('div','','btn-row');
   if(m.file_mime.startsWith('image/')||m.file_mime==='application/pdf')a.append(button('View',async()=>{try{const {blob}=await download(m);window.open(URL.createObjectURL(blob),'_blank','noopener');}catch(e){fail(e);}}));
   a.append(button('Download',async()=>{try{const {d,blob}=await download(m);const l=node('a');l.href=URL.createObjectURL(blob);l.download=d.name;l.click();setTimeout(()=>URL.revokeObjectURL(l.href),4000);}catch(e){fail(e);}}));
   box.append(a);return box;
  }
  function voiceCard(m){
   const box=node('div','','ch-file');box.append(node('strong','Voice message'),node('small',(m.seconds||0)+' s'));
   if(!m.file_ready){box.append(node('small','Removed after 30 days','ch-deleted'));return box;}
   box.append(button('Play',async()=>{try{const {blob}=await download(m);const audio=node('audio');audio.controls=true;audio.src=URL.createObjectURL(blob);box.replaceChildren(node('strong','Voice message'),audio);void audio.play().catch(()=>{});}catch(e){fail(e);}}));
   return box;
  }

  /* ---------- composer ---------- */
  function composer(t,draft){
   const form=node('form','','ch-compose');
   const text=node('textarea','','n-out');text.maxLength=2000;text.rows=2;text.value=draft;text.placeholder='Write a message';text.setAttribute('aria-label','Message');
   const file=node('input');file.type='file';file.accept=FILE_TYPES;file.hidden=true;
   const send=node('button','Send','btn btn-primary');
   const attach=button('Attach',()=>file.click());attach.setAttribute('aria-label','Attach a file');
   const bar=node('div','','ch-compose-bar');bar.append(attach);
   const mic=navigator.mediaDevices&&window.MediaRecorder?button('Voice',()=>toggleRecord(mic,send,t)):null;if(mic)bar.append(mic);
   bar.append(send);
   form.append(text,bar,file,node('small',t.status==='active'&&false?'':'No links or money amounts. Files up to 3 MB; voice notes up to 2 minutes.','ch-hint'));
   text.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();form.requestSubmit();}});
   form.addEventListener('submit',async e=>{e.preventDefault();const body=text.value.trim();if(!body)return;send.disabled=true;
    try{await request('/api/chat','POST',{action:'send',id:t.id,body});text.value='';say('');await paintThread(true);void refreshList();}catch(err){fail(err);}finally{send.disabled=false;}});
   file.addEventListener('change',async()=>{const f=file.files[0];file.value='';if(!f)return;if(f.size>MAX_FILE)return say(f.name+' is over 3 MB.');
    try{say('Sending…');await request('/api/chat','POST',{action:'send',id:t.id,kind:'file',name:f.name,data:await toBase64(f),body:text.value.trim()});text.value='';say('');await paintThread(true);void refreshList();}catch(err){fail(err);}});
   return form;
  }
  async function toggleRecord(micButton,send,t){
   if(recording){recording.stop();return;}
   let stream;try{stream=await navigator.mediaDevices.getUserMedia({audio:true});}catch{return say('Microphone access was blocked. Allow it in your browser to send voice messages.');}
   const rec=new MediaRecorder(stream),chunks=[];const started=Date.now();
   recording=rec;micButton.textContent='Stop and send';send.disabled=true;
   const timer=setTimeout(()=>rec.stop(),MAX_VOICE_SECONDS*1000);
   rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
   rec.onstop=async()=>{clearTimeout(timer);stream.getTracks().forEach(x=>x.stop());recording=null;micButton.textContent='Voice';send.disabled=false;
    const blob=new Blob(chunks,{type:rec.mimeType||'audio/webm'});if(!blob.size)return;
    try{say('Sending voice message…');await request('/api/chat','POST',{action:'send',id:t.id,kind:'voice',name:'voice-message',seconds:Math.round((Date.now()-started)/1000),data:await toBase64(blob)});say('');await paintThread(true);void refreshList();}catch(err){fail(err);}};
   rec.start();say('Recording… up to 2 minutes.');
  }

  paintList();
  main.append(node('p','Choose a chat or start a new one.','ch-empty'));
  const deep=new URLSearchParams(location.search).get('chat');if(deep&&chats.some(c=>c.id===deep))void open(deep);
  const listTimer=setInterval(()=>{if(!page.isConnected){clearInterval(listTimer);return;}if(!document.hidden&&!current)void refreshList();},8000);
 }};
