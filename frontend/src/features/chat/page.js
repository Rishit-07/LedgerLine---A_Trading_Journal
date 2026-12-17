import {captureRemovalGap,collapseRemovalGap} from './removal-motion.js';
import {node} from '../../pages/workspace-ui.js';
import {communityAvatar} from '../../pages/profile-picture.js';
import {createVoiceGlow} from '../../components/voice-glow.js';
import {skeleton} from '../../skeleton.js';
import {confirmChatMessage,revealComposerGlyph} from './composer-motion.js';
import {personalHideQueue,withoutPersonalMessage} from './personal-hide.js';
import {CHAT_REACTIONS,orderedReactions,reactionLabel,nextReaction} from './reactions.js';
import {chatLinks} from '../../../../src/config/chat-links.mjs';
import {createUploadStamp,uploadFileProblem} from '../../components/upload-stamp.js';
import {bindSwipeReply} from './swipe-reply.js';
import './page.css';

const MAX_FILE=3*1024*1024,MAX_VOICE_BYTES=1.5*1024*1024,MAX_VOICE_SECONDS=120,MIN_VOICE_MS=650;
const CAMERA_TYPES='image/*';
const isChatPhoto=file=>file.type
 ? /^image\/(?:jpeg|png|gif|webp)$/i.test(file.type)
 : /\.(?:jpe?g|png|gif|webp)$/i.test(file.name);
const PHOTO_RULES='Use JPEG, PNG, GIF or WebP up to 3 MB.';
const FILE_RULES='Use JPEG, PNG, GIF, WebP, PDF, TXT, CSV, DOCX, XLSX or PPTX up to 3 MB.';
const FILE_POLICY='.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv,.docx,.xlsx,.pptx,image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation';
const FILE_TYPES='.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv,.docx,.xlsx,.pptx,image/*,application/pdf,text/plain';
const size=n=>n<1024*1024?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
const clock=v=>new Date(v).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'});
const dayLabel=v=>new Date(v).toLocaleDateString('en-IN',{dateStyle:'medium'});
const toBase64=blob=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]||'');r.onerror=()=>reject(new Error('Could not read that file.'));r.readAsDataURL(blob);});
const fromBase64=(b64,type)=>new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],{type});

const ICONS={
 image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-4 4 3 4-5 5 6"/>',
 smile:'<circle cx="12" cy="12" r="9"/><path d="M8 14a4.5 4.5 0 0 0 8 0M9 9h.01M15 9h.01"/>',
 search:'<circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/>',
 back:'<path d="m12 5-7 7 7 7M5 12h14"/>',
 reply:'<path d="m9 10-5 5 5 5M4 15h10a6 6 0 0 0 0-12"/>',
 chat:'<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6M9 10h6"/>',
 group:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
 pin:'<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
 bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
 bellOff:'<path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/>',
 close:'<path d="m6 6 12 12M18 6 6 18"/>',
 dots:'<circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none"/>',
 attach:'<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
 camera:'<path d="M20 6h-3l-2-3H9L7 6H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2Z"/><circle cx="12" cy="13" r="4"/>',
 mic:'<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
 stop:'<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
 send:'<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
 trash:'<path d="M3 6h18M8 6V3h8v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
 flag:'<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
 block:'<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
 leave:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
 edit:'<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
};
const svg=name=>{const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('width','15');s.setAttribute('height','15');s.setAttribute('fill','none');s.setAttribute('stroke','currentColor');s.setAttribute('stroke-width','1.9');s.setAttribute('stroke-linecap','round');s.setAttribute('stroke-linejoin','round');s.setAttribute('aria-hidden','true');s.innerHTML=ICONS[name]||'';return s;};
function iconBtn(icon,label,title,onClick,cls='ch-ibtn'){
 const b=node('button','',cls);b.type='button';
 if(icon)b.append(svg(icon));
 if(label)b.append(node('span',label));
 const tip=title||label;if(tip){b.title=tip;b.setAttribute('aria-label',tip);}
 if(icon)b.dataset.chatControl=icon;
 b.addEventListener('click',onClick);return b;
}
function linkedBody(body,links) {
 const p=node('p','','ch-body');let from=0;
 for(const link of links){
  p.append(document.createTextNode(body.slice(from,link.start)));
  const a=node('a',link.label,'ch-body-link');
  a.href=link.href;a.rel='noopener noreferrer';a.target='_blank';a.referrerPolicy='no-referrer';a.dir='auto';
  p.append(a);from=link.end;
 }
 p.append(document.createTextNode(body.slice(from)));return p;
}
function statusDot(active){
 const d=node('span','','ch-dot'+(active?' is-on':''));
 d.title=active?'Active now':'Offline';
 d.setAttribute('aria-label',active?'Active now':'Offline');
 return d;
}

export const messagesPage={title:'Messages',description:'',endpoint:'/api/chat',
 content:'<div class="ch" data-chat></div>',
 bind(page,{data,request,signal}){
  const root=page.querySelector('[data-chat]');
  let chats=data.chats,current=null,threadSig='',polling=null,recording=null,filter='all',query='',infoOpen=false;
  const pendingReactions=new Set();
  const linkPreviews=new Map();
  let reactionPicker=null, messageActions=null;
  const drafts=new Map(), replies=new Map(), sends=new Set(), exports=new Set();
  let composerGlow, activePlayback, pageEnded=false;
  const players=new Map();
  const personalHide=personalHideQueue(request);
  function clearVoiceView(keepComposer=false,messages=[]){
   if(!keepComposer){recording?.cancel();composerGlow?.dispose();composerGlow=null;}
   const visible=new Map(messages.filter(m=>m.kind==='voice'&&!m.deleted&&m.file_ready).map(m=>[String(m.id),m]));
   for(const [id,player] of players)if(!player.carry()||!visible.has(id)||visible.get(id).file_id!==player.file){
    player.dispose();players.delete(id);
   }
  }
  function endVoicePage(){
   pageEnded=true;linkPreviews.clear();unwatchPersonalHide();clearVoiceView();
  }
  const suspendVoicePage=()=>{
   clearVoiceView();
  };
  addEventListener('pagehide',suspendVoicePage,{signal});
  addEventListener('pageshow',event=>{if(event.persisted&&display&&page.isConnected)renderThread(display);},{signal});
  signal?.addEventListener('abort',endVoicePage,{once:true});
  const stopTracks=stream=>stream?.getTracks().forEach(track=>track.stop());
  let display=null, historyView=null, searchOpen=false, readSeq=0, listSeq=0;
  const msg=node('p','','ch-msg');msg.setAttribute('role','status');
  const shell=node('div','','n-out ws-card ch-shell');
  const side=node('aside','','ch-side'),main=node('section','','ch-main'),infoPane=node('aside','','ch-info');
  infoPane.id='ch-details';
  infoPane.setAttribute('aria-labelledby','ch-details-heading');
  infoPane.hidden=true;
  const showDetails=(open,{focus=true}={})=>{
   infoOpen=open;infoPane.hidden=!open;
   const trigger=main.querySelector('[data-chat-control=dots]');
   trigger?.setAttribute('aria-expanded',String(open));
   trigger?.classList.toggle('is-active',open);
   if(focus)(open?infoPane.querySelector('[data-chat-control=close]'):trigger)?.focus({preventScroll:true});
  };
  infoPane.addEventListener('keydown',event=>{
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();showDetails(false);}
  });
  shell.append(side,main,infoPane);
  root.append(msg,shell);
  const say=(t,err=false)=>{msg.textContent=t;msg.classList.toggle('is-error',Boolean(err&&t));};
  const fail=e=>say(e.message||'Something went wrong.',true);
  const attachmentStamps=new WeakMap();
  let attachmentFeedback=null;
  const paintAttachment=(form,state)=>{
   const stamp=attachmentStamps.get(form);
   if(stamp){if(state)stamp.show(state);else stamp.clear();}
  };
  function showAttachment(chatId,state){
   if(current!==chatId||pageEnded)return;
   attachmentFeedback=state?{chatId,state}:null;
   paintAttachment(main.querySelector('.ch-compose'),state);
  }
  function closeReactionPicker(restore=false){
   if(!reactionPicker)return;
   const row=main.querySelector('[data-message-id="'+CSS.escape(reactionPicker)+'"]');
   reactionPicker=null;
   if(!row)return;
   row.querySelector('.ch-reaction-picker')?.setAttribute('hidden','');
   row.querySelector('.ch-react-trigger')?.setAttribute('aria-expanded','false');
   if(restore)row.querySelector('.ch-react-trigger')?.focus({preventScroll:true});
  }
  function closeMessageActions(restore=false){
   if(!messageActions)return;
   const row=main.querySelector('[data-message-id="'+CSS.escape(messageActions.id)+'"]');
   messageActions=null;
   const trigger=row?.querySelector('.ch-message-more');
   trigger?.setAttribute('aria-expanded','false');
   row?.querySelector('.ch-message-actions')?.setAttribute('hidden','');
   if(restore)trigger?.focus({preventScroll:true});
  }
  main.addEventListener('keydown',event=>{
   if(event.key==='Escape'&&messageActions&&!infoOpen){event.preventDefault();event.stopPropagation();closeMessageActions(true);return;}
   if(event.key==='Escape'&&reactionPicker&&!infoOpen){event.preventDefault();event.stopPropagation();closeReactionPicker(true);}
  });
  // Dismiss after click, not pointerdown: closing this in-flow panel can move
  // another row's trigger before a click or touch activation reaches it.
  document.addEventListener('click',event=>{
   if(!messageActions)return;
   const opened=event.target.closest?.('[data-message-id]');
   if(opened?.dataset.messageId!==messageActions.id||!event.target.closest?.('.ch-message-actions,.ch-message-more'))closeMessageActions();
  },{signal});
  document.addEventListener('pointerdown',event=>{
   if(!reactionPicker||event.target.closest?.('.ch-message-more'))return;
   const row=event.target.closest?.('[data-message-id]');
   if(row?.dataset.messageId!==reactionPicker||!event.target.closest('.ch-reaction-picker,.ch-react-trigger'))
    closeReactionPicker(false);
  },{signal});
  async function setReaction(t,m,emoji){
   if(pageEnded||current!==t.id)return;
   const key=t.id+':'+m.id;
   if(pendingReactions.has(key))return;
   pendingReactions.add(key);
   closeReactionPicker(true);
   try{
    const {reactions}=await request('/api/chat','POST',{id:t.id,action:'react',message:m.id,emoji:nextReaction(m.reactions,emoji)});
    if(current!==t.id||pageEnded||!display)return;
    readSeq++;
    const patch=view=>({...view,messages:view.messages.map(row=>row.id===m.id&&!row.deleted?{...row,reactions}:row)});
    display=patch(display);
    if(historyView)historyView=patch(historyView);
    renderThread(display);
   }catch(error){if(current===t.id&&!pageEnded)fail(error);}
   finally{pendingReactions.delete(key);}
  }
  function reactionControls(t,m,foot,card){
   const rows=orderedReactions(m.reactions);
   const picker=node('div','','ch-reaction-picker');
   picker.id='ch-reactions-'+m.id;
   picker.setAttribute('role','group');picker.setAttribute('aria-label','Choose a reaction');
   picker.hidden=reactionPicker!==m.id;
   for(const [emoji,label] of CHAT_REACTIONS){
    const option=iconBtn('',emoji,label,()=>void setReaction(t,m,emoji),'ch-reaction-option');
    option.dataset.reactionFocus=emoji;
    option.setAttribute('aria-pressed',String(nextReaction(rows,emoji)===null));
    picker.append(option);
   }
   const trigger=iconBtn('smile','','React to message',()=>{
    if(reactionPicker===m.id)return closeReactionPicker(true);
    closeReactionPicker();closeMessageActions();
    reactionPicker=m.id;picker.hidden=false;
    trigger.setAttribute('aria-expanded','true');
    (picker.querySelector('[aria-pressed=true]')??picker.firstElementChild)?.focus({preventScroll:true});
   },'ch-msg-action ch-react-trigger');
   trigger.setAttribute('aria-controls',picker.id);
   trigger.setAttribute('aria-expanded',String(!picker.hidden));
   trigger.dataset.reactionFocus='trigger';
   if(rows.length){
    const badges=node('div','','ch-reaction-badges');
    badges.setAttribute('role','group');badges.setAttribute('aria-label','Reactions');
    for(const {emoji,count,mine} of rows){
     const label=reactionLabel(emoji);
     const badge=iconBtn('',emoji+(count>1?' '+count:''),label+': '+count+' '+(count===1?'reaction':'reactions'),()=>void setReaction(t,m,emoji),'ch-reaction-badge');
     badge.dataset.reactionFocus='badge:'+emoji;
     badge.setAttribute('aria-pressed',String(mine));
     badges.append(badge);
    }
    card.append(badges);
   }
   foot.append(trigger);
   return picker;
  }
  const unwatchPersonalHide=personalHide.subscribe((id,message,phase)=>{
   if(pageEnded||!page.isConnected)return;
   const here=id===current&&display?.id===id;
   const restoreFocus=here&&main.querySelector('.ch-hide-undo button')===document.activeElement;
   if(phase==='committed'){
    if(here){
     // Do not let an older polling response restore a now-hidden message.
     readSeq++;
     threadSig='';
     display={...display,messages:withoutPersonalMessage(display.messages,message)};
     if(historyView)historyView={...historyView,messages:withoutPersonalMessage(historyView.messages,message)};
     if(replies.get(id)?.id===message)replies.delete(id);
    }
    void refreshList();
   }
   if(!here)return;
   if(phase==='undone')say('Message restored.');
   if(phase==='failed'){
    say('Couldn’t confirm deletion. Checking the conversation…',true);
    if(historyView)void refreshViewedMessages();
    else void paintThread(true);
   }
   if(phase==='committed')say('Message deleted for you.');
   const gap=phase==='pending'?captureRemovalGap(main.querySelector('[data-message-id="'+CSS.escape(message)+'"]')):null;
   renderThread(display);
   collapseRemovalGap(main.querySelector('.ch-log'),gap);
   if(restoreFocus){
    const restored=main.querySelector('[data-message-id="'+CSS.escape(message)+'"]');
    (restored||main.querySelector('.ch-log'))?.focus({preventScroll:true});
   }
  });

  /* ---------- list ---------- */
  const badgeText=count=>count>99?'99+':String(count);
  const counted=(count,word)=>count+' '+word+(count===1?'':'s');
  function paintList(){
   const activeEl=document.activeElement;
   const keepFocus=side.contains(activeEl)&&activeEl?.classList?.contains('ch-search');
   const focusedTab=side.contains(activeEl)?activeEl.dataset?.inboxFilter:null;
   const scroll=side.querySelector('.ch-list')?.scrollTop??0;
   side.replaceChildren();
   const head=node('div','','ch-side-head');
   head.append(node('h2','Inbox'));
   const actions=node('div','','ch-head-acts');
   actions.append(iconBtn('chat','Chat','New direct chat',openNew,'ch-pill'),iconBtn('group','Group','New group chat',openGroup,'ch-pill'));
   head.append(actions);
   const search=node('input','','ch-search');search.type='search';search.placeholder='Search chats…';search.value=query;search.setAttribute('aria-label','Search chats');
   search.addEventListener('input',()=>{query=search.value.trim().toLowerCase();paintRows();});
   const tabs=node('div','','ch-tabs');
   const unreadCount=chats.reduce((sum,c)=>sum+(c.status==='active'?Math.max(0,Number(c.unread)||0):0),0);
   const reqCount=chats.filter(c=>c.status==='request').length;
   for(const [k,lbl,count,description] of [
    ['all','All',0,''],['unread','Unread',unreadCount,'unread message'],['requests','Requests',reqCount,'incoming request'],['groups','Groups',0,''],
   ]){
    const tab=node('button','','ch-tab'+(filter===k?' is-on':''));tab.type='button';
    tab.append(node('span',lbl));
    if(count){
     const pin=node('span',badgeText(count),'ch-badge ch-tab-pin'+(k==='requests'?' ch-request-pin':''));
     pin.setAttribute('aria-hidden','true');tab.append(pin);
     tab.setAttribute('aria-label',lbl+', '+counted(count,description));
    }
    tab.dataset.inboxFilter=k;tab.setAttribute('aria-pressed',String(filter===k));
    tab.addEventListener('click',()=>{filter=k;paintList();});
    tabs.append(tab);
   }
   const list=node('div','','ch-list');
   side.append(head,search,tabs,list);
   paintRows(list);
   list.scrollTop=scroll;
   if(keepFocus)search.focus({preventScroll:true});
   else if(focusedTab)tabs.querySelector('[data-inbox-filter='+focusedTab+']')?.focus({preventScroll:true});
  }
  function paintRows(target=side.querySelector('.ch-list')){
   if(!target)return;
   target.replaceChildren();
   const items=chats.filter(c=>{
    if(filter==='unread'&&(c.status!=='active'||!c.unread))return false;
    if(filter==='requests'&&c.status!=='request')return false;
    if(filter==='groups'&&c.kind!=='group')return false;
    if(query&&!(c.title||'').toLowerCase().includes(query)&&!(c.preview||'').toLowerCase().includes(query))return false;
    return true;
   });
   if(!items.length){target.append(node('p',filter==='unread'&&!query?'You’re all caught up.':chats.length?'No matching chats.':'No chats yet. Start one with Chat.','ch-empty'));return;}
   for(const c of items)target.append(row(c));
  }
  function row(c){
   const r=node('button','','ch-row'+(current===c.id?' ch-on':''));r.type='button';
   if(current===c.id)r.setAttribute('aria-current','true');
   r.append(communityAvatar(c.title,c.avatar));
   const t=node('span','','ch-row-text');
   const top=node('span','','ch-row-top');
   const nameWrap=node('span','','ch-name-wrap');
   nameWrap.append(node('strong',(c.pinned_at?'📌 ':'')+(c.title||'Chat')));
   if(c.kind==='direct')nameWrap.append(statusDot(c.active));
   top.append(nameWrap);
   if(c.status==='request'){
    const dot=node('span','','ch-request-dot');dot.setAttribute('role','img');dot.setAttribute('aria-label','Incoming request');top.append(dot);
   }else if(c.status==='active'&&Number(c.unread)>0){
    const count=Number(c.unread), pin=node('span',badgeText(count),'ch-badge');
    pin.setAttribute('role','img');pin.setAttribute('aria-label',counted(count,'unread message'));top.append(pin);
   }
   const draft=drafts.get(c.id);
   t.append(top,node('small',draft?.trim()?'Draft: '+draft.trim():c.status==='request'?'Wants to chat':(c.preview||'No messages yet'),draft?.trim()?'ch-draft':''));
   r.append(t);
   r.addEventListener('click',()=>open(c.id));return r;
  }
  async function refreshList(){
   const op=++listSeq;
   try{const r=await request('/api/chat','GET');if(op!==listSeq||!page.isConnected)return;
    if(JSON.stringify(chats)!==JSON.stringify(r.chats)){chats=r.chats;paintList();}
    dispatchEvent(new CustomEvent('ledgerline:chat-unread',{detail:r.unread}));
   }catch{}
  }

  /* ---------- dialogs ---------- */
  function dialog(title,build){
   const d=document.createElement('dialog');d.className='n-out dash-dialog ch-dialog';d.setAttribute('aria-label',title);
   const h=node('h2',title),status=node('p','','ch-msg');status.setAttribute('role','status');
   const body=node('div','','ws-stack');const close=iconBtn('','Close','',()=>d.close(),'btn btn-secondary');
   d.append(h,body,status,close);d.addEventListener('close',()=>d.remove());document.body.append(d);build(body,status,()=>d.close());d.showModal();return d;
  }
  async function openNew(){
   let people=[];try{people=(await request('/api/chat?people=1','GET')).people;}catch(e){return fail(e);}
   dialog('Start a chat',(body,status,close)=>{
    if(!people.length){body.append(node('p','You can message people you are connected to under People, or who share a club or space with you. No one is available yet.'));return;}
    body.append(node('p','The other person gets a request and chooses whether to accept.'));
    const search=node('input','','ch-search');search.type='search';search.placeholder='Search people…';search.setAttribute('aria-label','Search people');
    const list=node('div','','ws-stack');
    const render=(q='')=>{
     list.replaceChildren();
     const items=q?people.filter(p=>(p.name||'').toLowerCase().includes(q)):people;
     if(!items.length){list.append(node('p','No matching people.','ch-empty'));return;}
     for(const p of items){const b=node('button','','ch-row');b.type='button';b.append(communityAvatar(p.name,p.avatar),node('strong',p.name));
      b.addEventListener('click',async()=>{try{const {id}=await request('/api/chat','POST',{action:'start',uid:p.uid});close();await refreshList();open(id);}catch(e){status.textContent=e.message;}});list.append(b);}
    };
    search.addEventListener('input',()=>render(search.value.trim().toLowerCase()));
    body.append(search,list);render();
   });
  }
  async function openGroup(){
   let people=[];try{people=(await request('/api/chat?people=1','GET')).people;}catch(e){return fail(e);}
   dialog('New group',(body,status,close)=>{
    if(!people.length){body.append(node('p','No one is available to add yet. Connect with people first.'));return;}
    const title=node('input','','n-out');title.maxLength=60;title.placeholder='Group name';title.setAttribute('aria-label','Group name');
    const search=node('input','','ch-search');search.type='search';search.placeholder='Search people…';search.setAttribute('aria-label','Search people');
    const list=node('div','','ws-stack');const selected=new Set();
    const render=(q='')=>{
     list.replaceChildren();
     const items=q?people.filter(p=>(p.name||'').toLowerCase().includes(q)):people;
     if(!items.length){list.append(node('p','No matching people.','ch-empty'));return;}
     for(const p of items){const l=node('label','','ch-check');const c=node('input');c.type='checkbox';c.value=p.uid;c.checked=selected.has(p.uid);
      c.addEventListener('change',()=>{if(c.checked)selected.add(p.uid);else selected.delete(p.uid);});
      l.append(c,communityAvatar(p.name,p.avatar),node('span',p.name));list.append(l);}
    };
    search.addEventListener('input',()=>render(search.value.trim().toLowerCase()));
    const go=node('button','Create group','btn btn-primary');go.type='button';
    go.addEventListener('click',async()=>{go.disabled=true;try{const {id}=await request('/api/chat','POST',{action:'group_create',title:title.value,members:[...selected]});close();await refreshList();open(id);}catch(e){status.textContent=e.message;go.disabled=false;}});
    body.append(title,node('p','People you add get a request and join when they accept. Up to 20 people.'),search,list,go);render();
   });
  }
  function openReport(c,messageId){
   dialog(messageId?'Report this message':'Report this chat',(body,status)=>{
    body.append(node('p',messageId?'Only this message and any note you add are shared with the moderation team. The sender is not notified when you submit.':'The last messages in this chat are sent to the LedgerLine team for review. Other participants are not notified when you submit.'));
    const reason=node('select','','n-out');reason.setAttribute('aria-label','Reason');for(const [v,l] of [['spam','Spam'],['harassment','Harassment'],['broker-promotion','Promoting a broker or signals'],['profit-claims','Profit claims'],['other','Something else']])reason.append(new Option(l,v));
    const note=node('textarea','','n-out');note.maxLength=500;note.rows=3;note.placeholder='Anything we should know (optional)';note.setAttribute('aria-label','Note');
    const go=node('button','Send report','btn btn-primary');go.type='button';
    go.addEventListener('click',async()=>{go.disabled=true;try{await request('/api/chat','POST',{action:'report',id:c.id,reason:reason.value,note:note.value,message:messageId});status.textContent='Thanks. We will review it.';}catch(e){status.textContent=e.message;go.disabled=false;}});
    body.append(reason,note,go);
   });
  }

  /* ---------- thread ---------- */
  function backToInbox(){
   if(recording)return say('Stop the voice recording before leaving this chat.',true);
   readSeq++;clearInterval(polling);reactionPicker=null;messageActions=null;attachmentFeedback=null;linkPreviews.clear();current=null;display=null;historyView=null;searchOpen=false;showDetails(false,{focus:false});
   shell.classList.remove('ch-reading');history.replaceState(null,'','/messages');paintList();
   clearVoiceView();main.replaceChildren(node('p','Select a conversation or start a new one.','ch-empty'));
   side.querySelector('.ch-search')?.focus();void refreshList();
  }
  async function open(id){
   if(recording&&current!==id)return say('Stop the voice recording before switching chats.',true);
   const changed=current!==id;
   if(changed){
    showDetails(false,{focus:false});reactionPicker=null;messageActions=null;attachmentFeedback=null;linkPreviews.clear();display=null;historyView=null;searchOpen=false;
    clearVoiceView();
    const loading=node('p','Loading conversation…','skel-sr-only');
    loading.setAttribute('role','status');
    const head=node('div','','ch-head');
    head.append(iconBtn('back','','Back to inbox',backToInbox,'ch-ibtn ch-back'));
    main.replaceChildren(head,loading,skeleton('messagePane'));
   }
   current=id;threadSig='';shell.classList.add('ch-reading');paintList();say('');
   history.replaceState(null,'','/messages?chat='+encodeURIComponent(id));
   await paintThread(true);
   if(current!==id||!page.isConnected)return;
   if(changed&&matchMedia('(max-width:760px)').matches) main.querySelector('[data-chat-control=back]')?.focus({preventScroll:true});
   clearInterval(polling);polling=setInterval(()=>{if(!page.isConnected){clearInterval(polling);endVoicePage();return;}if(!document.hidden){expireUnsend();if(historyView||searchOpen)void refreshViewedMessages();else void paintThread(false);void refreshList();}},4000);
  }
  async function act(action,extra={},done){
   const id=current;
   if(recording){say('Stop the voice recording first.',true);return false;}
   try{await request('/api/chat','POST',{action,id,...extra});if(done)say(done);await refreshList();if(id===current)await paintThread(true);return true;}catch(e){fail(e);return false;}
  }
  const fetchHistory=(id,mode,value)=>request('/api/chat?id='+encodeURIComponent(id)+'&'+mode+'='+encodeURIComponent(value),'GET');
  let checkingViewed=false;
  async function refreshViewedMessages(){
   if(checkingViewed||!current)return;
   const id=current, view=historyView, search=[...main.querySelectorAll('[data-chat-result]')];
   const ids=[...new Set([...(view?.messages??[]).flatMap(m=>[m.id,...(m.reply&&!m.reply.deleted?[m.reply.id]:[])]),...search.map(e=>e.dataset.chatResult)])];
   if(!ids.length)return;
   checkingViewed=true;
   try{
    const states=new Map();
    for(let i=0;i<ids.length;i+=120){
     const res=await fetchHistory(id,'status',ids.slice(i,i+120).join(','));
     if(current!==id||historyView!==view||!page.isConnected)return;
     for(const m of res.messages)states.set(m.id,m);
    }
    for(const el of search)if(states.get(el.dataset.chatResult)?.deleted!==false)el.remove();
    if(!view||searchOpen)return;
    let changed=false;
    const messages=view.messages.flatMap(m=>{
     const state=states.get(m.id);
     if(!state){changed=true;return [];}
     if(!m.deleted&&state.deleted){changed=true;return [{...m,deleted:true,body:null,file_ready:false,reply:null}];}
     const replyGone=m.reply&&!m.reply.deleted&&states.get(m.reply.id)?.deleted!==false;
     const reactionsChanged=display?.reactionsEnabled&&JSON.stringify(m.reactions??[])!==JSON.stringify(state.reactions??[]);
     if(replyGone||reactionsChanged){changed=true;return [{...m,...(replyGone?{reply:{id:m.reply.id,deleted:true}}:{}),...(reactionsChanged?{reactions:state.reactions??[]}:{} )}];}
     return [m];
    });
    if(changed){historyView={...view,messages};renderThread(display);}
    else expireUnsend();
   }catch{}finally{checkingViewed=false;}
  }
  function expireUnsend(){
   for(const button of main.querySelectorAll('[data-unsend-until]'))if(Date.now()>=Number(button.dataset.unsendUntil))button.remove();
  }
  const excerpt=m=>m.body?.trim().slice(0,160)||(m.kind==='voice'?'Voice message':m.kind==='file'?'Attachment':'Message');
  async function jumpTo(id,t){
   if(current!==t.id||recording||personalHide.get(t.id)?.message===id)return;
   const wasSearching=searchOpen;
   try{
    const existing=(historyView??t).messages.some(m=>m.id===id&&!m.deleted);
    if(!existing){const res=await fetchHistory(t.id,'around',id);if(current!==t.id||display!==t)return;
     historyView={messages:res.messages,hasOlder:res.hasOlder};
    }
    if(current!==t.id||display!==t)return;
    searchOpen=false;
    renderThread(t);
    const item=main.querySelector('[data-message-id="'+CSS.escape(id)+'"]');
    if(item){item.classList.add('ch-target');item.focus({preventScroll:true});item.scrollIntoView({block:'center'});}
   }catch(e){if(current===t.id){searchOpen=wasSearching;fail(e);}}
  }
  function historySearch(t){
   const wrap=node('section','','ch-history-search');
   const form=node('form','','ch-find'),field=node('input','','ch-search'),results=node('div','','ch-results');
   field.type='search';field.placeholder='Search message history';field.setAttribute('aria-label','Search message history');field.required=true;field.minLength=2;field.maxLength=120;
   const go=node('button','Search','ch-pill is-primary');go.type='submit';
   const status=node('p','','ch-msg');status.setAttribute('role','status');
   let run=0;
   form.append(field,go);wrap.append(form,status,results);
   form.addEventListener('submit',async e=>{
    e.preventDefault();const term=field.value.trim();if(term.length<2){status.textContent='Enter at least two characters.';return;}
    const version=++run;go.disabled=true;status.textContent='Searching…';results.replaceChildren();
    try{const res=await fetchHistory(t.id,'search',term);if(!wrap.isConnected||version!==run)return;
     const visible=res.results.filter(m=>m.id!==personalHide.get(t.id)?.message);
     status.textContent=visible.length?(res.more?'Most recent matches. Narrow your search for older matches.':visible.length+' matching message'+(visible.length===1?'':'s')+'.'):'No matching messages.';
     for(const m of visible){
      const b=iconBtn('','', '',()=>void jumpTo(m.id,t),'ch-result');b.dataset.chatResult=m.id;b.append(node('strong',m.sender),node('small',dayLabel(m.created_at)+' · '+clock(m.created_at)),node('span',excerpt(m)));results.append(b);
     }
    }catch(err){if(wrap.isConnected&&version===run)status.textContent=err.message||'Search is unavailable.';}
    finally{if(version===run)go.disabled=false;}
   });
   return wrap;
  }
  async function exportChat(id,status){
   if(exports.has(id)||current!==id)return;
   const progress=(text,isError=false)=>status?status.textContent=text:say(text,isError);
   exports.add(id);progress('Preparing this conversation’s ZIP…');
   try{
    const blob=await request('/api/chat?id='+encodeURIComponent(id)+'&export=zip','GET');
    if(current!==id||!page.isConnected)return;
    if(!blob||blob.size<22||typeof blob.slice!=='function')throw new Error('Chat export did not finish. Try again.');
    const footer=new DataView(await blob.slice(-22).arrayBuffer());
    if(footer.getUint32(0,true)!==0x06054b50||footer.getUint16(20,true)!==0
     ||footer.getUint16(10,true)<2||footer.getUint32(12,true)+footer.getUint32(16,true)!==blob.size-22)
      throw new Error('Chat export did not finish. Try again.');
    if(current!==id||!page.isConnected)return;
    const url=URL.createObjectURL(blob);
    const a=node('a');a.href=url;a.download='ledgerline-chat.zip';document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30_000);
    progress('Chat download started.');
   }catch(err){if(current===id)progress(err.message,true);}
   finally{exports.delete(id);}
  }

  function confirmClear(id){
   if(current!==id||recording)return;
   dialog('Clear chat for you?',(body,status,close)=>{
    const description=node('p','This permanently hides the messages and attachments already in this chat from your account only. Other people keep their copies. New messages will still arrive.');
    const download=iconBtn('','Export chat first','',async()=>{
     if(exports.has(id))return;download.disabled=true;clear.disabled=true;
     try{await exportChat(id,status);}finally{download.disabled=false;clear.disabled=false;}
    },'btn btn-secondary');
    const clear=iconBtn('','Clear chat for me','',async()=>{
     if(current!==id)return close();
     clear.disabled=true;download.disabled=true;status.textContent='Clearing your view…';
     try{
      await request('/api/chat','POST',{action:'clear_chat',id});
      close();
      if(current!==id)return;
      historyView=null;searchOpen=false;replies.delete(id);threadSig='';
      await paintThread(true);await refreshList();say('Chat cleared for you only.');
     }catch(err){status.textContent=err.message;clear.disabled=false;download.disabled=false;}
    },'btn btn-danger');
    body.append(description,download,clear);
   });
  }
  function paintInfo(t,mine,other){
   infoPane.hidden=!infoOpen;
   infoPane.replaceChildren();
   const top=node('div','','ch-info-top');
   const controls=node('div','','ch-info-controls');
   const heading=node('h3','Chat details');heading.id='ch-details-heading';
   controls.append(heading,iconBtn('','','Close chat details',()=>showDetails(false),'ch-ibtn ch-info-close'));
   const close=controls.lastElementChild;close.textContent='×';close.dataset.chatControl='close';
   const titleRow=node('div','','ch-name-wrap');
   titleRow.append(node('strong',t.title));
   if(other)titleRow.append(statusDot(other.active));
   top.append(communityAvatar(t.title,t.avatar),titleRow,node('small',t.kind==='group'?t.members.filter(m=>m.status==='active').length+' members':(other?.active?'Active now':'Offline')));
   const meta=node('div','','ch-info-list');
   const rowItem=(k,v)=>{const r=node('div','','ch-info-row');r.append(node('span',k),node('strong',v));return r;};
   meta.append(rowItem('Status',t.status==='request'?'Pending request':(other?.active?'Active':'Offline')),rowItem('Pinned',mine.pinned_at?'Yes':'No'),rowItem('Alerts',mine.muted?'Muted':'On'));
   const settings=node('div','','ch-info-acts');
   settings.append(node('h4','Settings'));
   settings.append(iconBtn('pin',mine.pinned_at?'Unpin chat':'Pin chat','',()=>act(mine.pinned_at?'unpin':'pin'),'ch-act-row'));
   settings.append(iconBtn(mine.muted?'bell':'bellOff',mine.muted?'Unmute notifications':'Mute notifications','',()=>act(mine.muted?'unmute':'mute'),'ch-act-row'));
   if(t.kind==='group'&&t.role==='owner'){
    settings.append(iconBtn('edit','Rename group','',()=>{const n=prompt('Group name',t.title);if(n)act('rename',{title:n});},'ch-act-row'));
    settings.append(iconBtn('group','Add member','',addPerson(t),'ch-act-row'));
   }
   if(t.status==='active'){
    settings.append(iconBtn('','Export chat','',()=>void exportChat(t.id),'ch-act-row'));
    settings.append(iconBtn('','Clear chat for me','',()=>confirmClear(t.id),'ch-act-row is-danger'));
   }
   settings.append(iconBtn('flag','Report chat','',()=>openReport({id:current}),'ch-act-row'));
   if(other)settings.append(iconBtn('block','Block '+other.name,'',()=>{if(confirm('Block '+other.name+'? You will not be able to message each other.'))act('block',{uid:other.uid},'Blocked.').then(ok=>{if(ok&&current===t.id)backToInbox();});},'ch-act-row is-danger'));
   if(t.kind==='group')settings.append(iconBtn('leave','Leave group','',()=>{if(confirm('Leave this group?'))act('leave').then(ok=>{if(ok&&current===t.id)backToInbox();});},'ch-act-row is-danger'));
   infoPane.append(controls,top,meta,settings);
   if(t.kind==='group'){
    const mem=node('div','','ch-info-acts');mem.append(node('h4','Members'));
    for(const m of t.members){
     const r=node('div','','ch-info-row');
     const left=node('span','','ch-name-wrap');left.append(node('span',m.name),statusDot(m.active));
     r.append(left,node('small',m.status==='request'?'Invited':(m.role==='owner'?'Owner':'Member')));
     mem.append(r);
    }
    infoPane.append(mem);
   }
  }
  async function paintThread(force){
   const chatId=current;if(!chatId||pageEnded)return;
   if(!force&&(historyView||searchOpen||sends.has(chatId)))return;
   const op=++readSeq;
   let t;try{t=await request('/api/chat?id='+encodeURIComponent(chatId),'GET');}catch(e){
    if(current!==chatId||op!==readSeq)return;
    if(display){if(!recording&&!sends.has(chatId))fail(e);return;}
    const retry=iconBtn('','Try again','',()=>void paintThread(true),'ch-pill');
    const back=iconBtn('back','Inbox','Back to inbox',backToInbox,'ch-pill');
    const error=node('div','','ch-empty ch-error');error.append(node('p',e.message),retry,back);main.replaceChildren(error);return;
   }
   if(current!==chatId||op!==readSeq||!page.isConnected||pageEnded||(!force&&(historyView||searchOpen||sends.has(chatId))))return;
   const sig=JSON.stringify([t.status,t.title,t.members.map(m=>[m.uid,m.status,m.active]),t.repliesEnabled,t.reactionsEnabled,t.requestRemaining,t.seenThrough,t.messages.map(m=>[m.id,m.deleted,m.file_ready,m.reply?.deleted,m.reactions,canDelete(m)])]);
   if(!force&&sig===threadSig)return;
   if(t.status!=='active'){historyView=null;searchOpen=false;}
   threadSig=sig;display=t;renderThread(t);
  }
  const canDelete=m=>!m.deleted&&Date.now()<Date.parse(m.created_at)+15*60_000;
  function linkPreviewCard(t,message,link){
   const box=node('div','','ch-link-preview');box.dataset.linkPreview=message.id;
   const paint=(state)=>{
    if(state?.data){
     const img=node('img','','ch-link-preview-image');
     img.alt='Preview from '+link.hostname;img.src='data:image/jpeg;base64,'+state.data;
     img.decoding='async';
     const linkTo=node('a','','ch-link-thumbnail');
     linkTo.href=link.href;linkTo.target='_blank';linkTo.rel='noopener noreferrer';linkTo.referrerPolicy='no-referrer';
     linkTo.append(img,node('span',link.hostname,'ch-link-source'));
     box.replaceChildren(linkTo);return;
    }
    const note=node('span',state?.failed?'Image preview unavailable':state?.pending?'Loading preview…':link.hostname,'ch-link-source');
    note.setAttribute('role','status');
    const load=iconBtn('image','Show preview','Show image preview for '+link.hostname,async()=>{
     if(current!==t.id||pageEnded||linkPreviews.get(message.id)?.pending)return;
     while(linkPreviews.size>=8)linkPreviews.delete(linkPreviews.keys().next().value);
     const op={pending:true};linkPreviews.set(message.id,op);update(op);
     let state;
     try{
      const {image}=await request('/api/chat?id='+encodeURIComponent(t.id)+'&preview='+encodeURIComponent(message.id),'GET');
      state=image&&typeof image.data==='string'&&image.data.length<=4194304&&/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)?{data:image.data}:{failed:true};
     }catch{state={failed:true};}
     if(current!==t.id||pageEnded||linkPreviews.get(message.id)!==op)return;
     linkPreviews.set(message.id,state);update(state);
    },'ch-msg-action');
    load.setAttribute('aria-disabled',String(Boolean(state?.pending)));
    box.replaceChildren(note,load);
   };
   // Fit results into the currently visible row without replacing the composer or moving scroll.
   box.paintPreview=paint;
   function update(state){
    const active=main.querySelector('[data-link-preview="'+CSS.escape(message.id)+'"]');
    const wasFocused=active?.contains(document.activeElement);
    active?.paintPreview(state);
    if(wasFocused)active.querySelector('a,button:not(:disabled)')?.focus({preventScroll:true});
   }
   paint(linkPreviews.get(message.id));return box;
  }
  function renderThread(t){
   if(pageEnded)return;
   const stick=main.querySelector('.ch-log')?main.querySelector('.ch-log').scrollHeight-main.querySelector('.ch-log').scrollTop-main.querySelector('.ch-log').clientHeight<80:true;
   const active=document.activeElement;
   const focusWasInDetails=infoPane.contains(active);
   const detailControl=focusWasInDetails?active.dataset.chatControl:null;
   const focusWasOnTrigger=main.contains(active)&&active.closest('.ch-head')&&active.dataset.chatControl==='dots';
   const selection=active?.classList?.contains('ch-input')?[active.selectionStart,active.selectionEnd]:null;
   const oldScroll=main.querySelector('.ch-log')?.scrollTop??0;
   const reactionFocus=active?.dataset?.reactionFocus;
   const actionFocus=active?.dataset?.messageAction;
   const focusMessage=active?.closest?.('[data-message-id]')?.dataset.messageId;
   const draft=drafts.get(t.id)??'';
   const other=t.kind==='direct'?t.members.find(m=>!m.you):null;
   const hide=personalHide.get(t.id);
   const rawView=historyView??t;
   const currentView={...rawView,messages:withoutPersonalMessage(rawView.messages,hide?.message)};
   if(messageActions&&(messageActions.chat!==t.id||!currentView.messages.some(m=>m.id===messageActions.id&&!m.deleted)))messageActions=null;
   if(!t.reactionsEnabled||!currentView.messages.some(m=>m.id===reactionPicker&&!m.deleted))reactionPicker=null;
   const heldComposer=recording&&current===t.id&&t.status==='active'&&other?.status!=='request'
    ? main.querySelector('.ch-compose') : null;
   if(recording&&!heldComposer)recording.cancel('Recording stopped because this conversation can’t accept voice messages now.');
   clearVoiceView(Boolean(heldComposer),currentView.messages);main.replaceChildren();
   const head=node('div','','ch-head'),left=node('div','','ch-head-left'),info=node('div','','ch-head-text');
   const titleWrap=node('div','','ch-name-wrap');
   titleWrap.append(node('h2',t.title));
   if(other)titleWrap.append(statusDot(other.active));
   info.append(titleWrap,node('small',t.kind==='group'?t.members.filter(m=>m.status==='active').length+' people'+(t.members.some(m=>m.status==='request')?' · '+t.members.filter(m=>m.status==='request').length+' invited':''):(other?.active?'Active now':'Offline')));
   left.append(iconBtn('back','','Back to inbox',backToInbox,'ch-ibtn ch-back'),communityAvatar(t.title,t.avatar),info);
   const menu=node('div','','ch-head-acts');
   const mine=chats.find(c=>c.id===current)||{};
   if(t.status==='active'&&typeof t.hasOlder==='boolean'){
    const find=iconBtn('search','','Search in conversation',()=>{
     if(recording)return;
     searchOpen=!searchOpen;renderThread(t);
     if(searchOpen)main.querySelector('.ch-find input')?.focus();
     else main.querySelector('[data-chat-control=search]')?.focus();
    });
    find.setAttribute('aria-expanded',String(searchOpen));menu.append(find);
   }
   menu.append(iconBtn('pin','','Pin or unpin',()=>act(mine.pinned_at?'unpin':'pin'),'ch-ibtn'+(mine.pinned_at?' is-active':'')));
   menu.append(iconBtn(mine.muted?'bellOff':'bell','','Mute or unmute',()=>act(mine.muted?'unmute':'mute'),'ch-ibtn'+(mine.muted?' is-active':'')));
   if(t.kind==='group'&&t.role==='owner')menu.append(iconBtn('group','','Add person',addPerson(t),'ch-ibtn'));
   const more=iconBtn('dots','','Chat details & settings',()=>showDetails(!infoOpen),'ch-ibtn'+(infoOpen?' is-active':''));
   more.setAttribute('aria-expanded',String(infoOpen));more.setAttribute('aria-controls',infoPane.id);
   more.addEventListener('keydown',event=>{if(event.key==='Escape'&&infoOpen){event.preventDefault();showDetails(false);}});
   menu.append(more);
   head.append(left,menu);main.append(head);
   paintInfo(t,mine,other);
   if(focusWasInDetails&&infoOpen){
    const buttons=[...infoPane.querySelectorAll('[data-chat-control]')];
    (buttons.find(button=>button.dataset.chatControl===detailControl)||buttons[0])?.focus({preventScroll:true});
   }else if(focusWasOnTrigger)more.focus({preventScroll:true});

   if(t.status==='request'){
    const b=node('div','','ch-request');b.append(node('p',t.kind==='group'?'You were invited to this group.':t.title+' wants to chat with you.'));
    const a=node('div','','ch-head-acts');
    a.append(iconBtn('','Accept','',()=>act('accept'),'ch-pill is-primary'),iconBtn('','Decline','',()=>act('decline').then(ok=>{if(ok&&current===t.id)backToInbox();}),'ch-pill'),iconBtn('flag','Report request','',()=>openReport({id:current}),'ch-pill'));
    b.append(a);main.append(b);
   }
   if(searchOpen)main.append(historySearch(t));
   if(historyView){
    const banner=node('div','','ch-history-bar');banner.append(node('span','Viewing message history'),iconBtn('back','Back to latest','',()=>{
     historyView=null;searchOpen=false;renderThread(t);const log=main.querySelector('.ch-log');log.scrollTop=log.scrollHeight;void paintThread(true);
    },'ch-pill'));main.append(banner);
   }
   const log=node('div','','ch-log');log.setAttribute('role','log');log.setAttribute('aria-label','Messages');log.tabIndex=-1;
   if(t.status==='active'&&currentView.hasOlder&&currentView.messages.length){
    log.append(iconBtn('','Load older messages','',async e=>{
     const button=e.currentTarget;button.disabled=true;
     try{
      const res=await fetchHistory(t.id,'before',rawView.messages[0].id);
      if(current!==t.id||display!==t||!button.isConnected)return;
      const anchor=currentView.messages[0].id;
      historyView={messages:[...res.messages,...rawView.messages],hasOlder:res.hasOlder};
      renderThread(t);
      const old=main.querySelector('[data-message-id="'+CSS.escape(anchor)+'"]');
      old?.focus({preventScroll:true});old?.scrollIntoView({block:'start'});
     }catch(error){if(button.isConnected)fail(error);}
     finally{button.disabled=false;}
    },'ch-pill ch-older'));
   }
   let lastDay='',lastSender='';
   const myUid=t.members.find(x=>x.you)?.uid;
   const seenId=t.kind==='direct'&&!historyView&&/^\d+$/.test(t.seenThrough??'')
    ? currentView.messages.findLast(m=>m.sender_id===myUid&&!m.deleted&&BigInt(m.id)<=BigInt(t.seenThrough))?.id:null;
   for(const m of currentView.messages){
    const d=dayLabel(m.created_at);if(d!==lastDay){log.append(node('div',d,'ch-day'));lastDay=d;lastSender='';}
    if(m.kind==='system'){log.append(node('div',m.body,'ch-system'));lastSender='';continue;}
    const mineMsg=m.sender_id&&myUid===m.sender_id;
    const bubble=node('article','','ch-msg-row'+(mineMsg?' ch-mine':''));
    bubble.dataset.messageId=m.id;bubble.tabIndex=-1;
    const card=node('div','','ch-bubble');
    const sender=m.sender_id||m.sender;
    const fresh=lastSender!==sender;
    if(fresh){const member=t.members.find(x=>x.uid===m.sender_id);bubble.append(communityAvatar(m.sender,member?.avatar));}
    else bubble.classList.add('ch-continuation');
    lastSender=sender;
    const byline=node('div','','ch-from');
    if(fresh)byline.append(node('strong',mineMsg?'You':m.sender));
    const when=node('time',clock(m.created_at),'ch-time');when.dateTime=m.created_at;when.title=new Date(m.created_at).toLocaleString('en-IN',{dateStyle:'long',timeStyle:'short'});when.setAttribute('aria-label','Sent '+when.title);byline.append(when);card.append(byline);
    const content=node('div','','ch-message-content');
    const parts=node('div','','ch-message-parts');
    if(m.deleted)card.append(node('em','This message was deleted.','ch-deleted'));
    else{
     content.append(parts);card.append(content);
     if(m.reply){
      const quote=m.reply.deleted?node('p','Original message is no longer available','ch-quote'):
       iconBtn('','',(m.reply.sender||'Member')+': '+excerpt(m.reply)+'. Jump to original message',()=>void jumpTo(m.reply.id,t),'ch-quote');
      if(!m.reply.deleted)quote.append(node('strong',m.reply.sender||'Member'),node('span',excerpt(m.reply)));
      parts.append(quote);
     }
     const links=chatLinks(m.body);
     if(m.kind==='text')parts.append(linkedBody(m.body??'',links));
     else if(m.kind==='file')parts.append(fileCard(m));
     else parts.append(voiceCard(m));
     if(m.kind!=='text'&&m.body)parts.append(linkedBody(m.body,links));
     if(links[0]?.href.startsWith('https:')&&t.status==='active'&&(!other||other.status==='active'))parts.append(linkPreviewCard(t,m,links[0]));
    }
    if(!m.deleted){
     const foot=node('div','','ch-foot');
     const choices=node('div','','ch-message-actions');
     choices.id='ch-message-actions-'+m.id;
     choices.hidden=messageActions?.id!==m.id;
     choices.setAttribute('role','group');
     choices.setAttribute('aria-label','Message actions');
     const action=(key,symbol,label,title,callback)=>{
      const option=iconBtn(symbol,label,title,event=>{
       closeMessageActions(true);callback(event);
      },'ch-msg-action ch-message-option');
      option.dataset.messageAction=key;
      choices.append(option);
      return option;
     };
     const moreActions=iconBtn('dots','','Actions for '+(mineMsg?'your message':'message from '+m.sender),event=>{
      if(messageActions?.id===m.id){closeMessageActions(true);return;}
      closeMessageActions();closeReactionPicker();
      messageActions={chat:t.id,id:m.id};choices.hidden=false;
      moreActions.setAttribute('aria-expanded','true');
      if(event.detail===0)choices.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
     },'ch-msg-action ch-message-more');
     moreActions.dataset.messageAction='trigger';
     moreActions.setAttribute('aria-expanded',String(!choices.hidden));
     moreActions.setAttribute('aria-controls',choices.id);

     const picker=t.reactionsEnabled?reactionControls(t,m,foot,card):null;
     if(t.status==='active'&&t.repliesEnabled&&!recording){
      const startReply=()=>{
       if(recording||pageEnded||current!==t.id||!card.isConnected)return;
       closeMessageActions();replies.set(t.id,m);renderThread(t);main.querySelector('.ch-input')?.focus({preventScroll:true});
      };
      action('reply','reply','Reply','Reply to '+(mineMsg?'your message':m.sender),startReply);
      card.classList.add('ch-swipe-reply');
      const hint=node('span','','ch-swipe-reply-hint');hint.setAttribute('aria-hidden','true');hint.append(svg('reply'));card.append(hint);
      bubble.classList.add('ch-swipe-zone');
      bindSwipeReply(bubble,startReply,card);
     }
     if(mineMsg&&canDelete(m)){
      const undo=action('unsend','back','Unsend','Unsend for everyone',()=>{
       if(!canDelete(m)){expireUnsend();return say('The 15-minute unsend window has ended.',true);}
       if(!confirm('Unsend this message for everyone? This can’t be undone.'))return;
       void act('delete_message',{message:m.id},'Message unsent for everyone.').then(ok=>{
        if(ok&&historyView&&current===t.id)void jumpToHistoryRefresh(t.id,m.id);
       });
      });
      undo.dataset.unsendUntil=String(Date.parse(m.created_at)+15*60_000);
     }
     const hideButton=action('hide','trash','Delete for me','',event=>{
      if(current!==t.id||pageEnded)return;
      if(recording)return say('Stop the voice recording first.',true);
      if(personalHide.hide(t.id,m.id)){
       if(event.detail===0)main.querySelector('.ch-hide-undo button')?.focus({preventScroll:true});
      }
     });
     hideButton.disabled=Boolean(hide);
     if(!mineMsg)action('report','flag','Report','Report this message',()=>openReport({id:t.id},m.id));
     foot.append(moreActions);
     content.append(foot);
     card.append(choices);
     if(m.id===seenId)card.append(node('small','Seen','ch-time'));
     if(picker)card.append(picker);
    }
    bubble.append(card);log.append(bubble);
   }
   if(!currentView.messages.length)log.append(node('p','No messages yet. Say hello.','ch-empty'));
   main.append(log);
   if(hide){
    const bar=node('div','','ch-hide-undo');
    const status=node('span',hide.phase==='pending'?'Deleting for you only…':'Saving deletion…');
    status.setAttribute('role','status');
    bar.append(status);
    if(hide.phase==='pending')bar.append(iconBtn('','Undo','Undo Delete for me',()=>personalHide.undo(t.id,hide.message),'ch-pill'));
    main.append(bar);
    if(active?.closest('.ch-hide-undo'))(bar.querySelector('button')||log).focus({preventScroll:true});
   }
   if(t.status==='active')main.append(heldComposer??composer(t,draft,other));
   log.scrollTop=!historyView&&stick?log.scrollHeight:oldScroll;
   if(selection){const input=main.querySelector('.ch-input');input?.focus({preventScroll:true});input?.setSelectionRange(...selection);}
   else if(actionFocus&&focusMessage){
    const row=main.querySelector('[data-message-id="'+CSS.escape(focusMessage)+'"]');
    (row?.querySelector('[data-message-action="'+CSS.escape(actionFocus)+'"]:not([hidden] *)')??row?.querySelector('.ch-message-more'))?.focus({preventScroll:true});
   }
   else if(reactionFocus&&focusMessage){
    const row=main.querySelector('[data-message-id="'+CSS.escape(focusMessage)+'"]');
    (row?.querySelector('[data-reaction-focus="'+CSS.escape(reactionFocus)+'"]:not([hidden] *)')??row?.querySelector('.ch-react-trigger'))?.focus({preventScroll:true});
   }
   else if(active?.isConnected&&(heldComposer?.contains(active)||active===activePlayback))active.focus({preventScroll:true});
  }
  async function jumpToHistoryRefresh(id,messageId){
   if(current!==id||!display||!historyView)return;
   historyView={...historyView,messages:historyView.messages.map(m=>m.id===messageId?{...m,body:null,deleted:true}:m.reply?.id===messageId?{...m,reply:{id:messageId,deleted:true}}:m)};
   renderThread(display);
  }
  const addPerson=t=>async()=>{
   let people=[];try{people=(await request('/api/chat?people=1','GET')).people;}catch(e){return fail(e);}
   const have=new Set(t.members.map(m=>m.uid));people=people.filter(p=>!have.has(p.uid));
   dialog('Add a person',(body,status,close)=>{
    if(!people.length){body.append(node('p','No one else to add.'));return;}
    const search=node('input','','ch-search');search.type='search';search.placeholder='Search people…';search.setAttribute('aria-label','Search people');
    const list=node('div','','ws-stack');
    const render=(q='')=>{
     list.replaceChildren();
     const items=q?people.filter(p=>(p.name||'').toLowerCase().includes(q)):people;
     if(!items.length){list.append(node('p','No matching people.','ch-empty'));return;}
     for(const p of items){const b=node('button','','ch-row');b.type='button';b.append(communityAvatar(p.name,p.avatar),node('strong',p.name));b.addEventListener('click',async()=>{try{await request('/api/chat','POST',{action:'add',id:t.id,uid:p.uid});status.textContent='Invited.';close();await paintThread(true);}catch(e){status.textContent=e.message;}});list.append(b);}
    };
    search.addEventListener('input',()=>render(search.value.trim().toLowerCase()));
    body.append(search,list);render();
   });
  };
  async function download(m){const d=await request('/api/chat?file='+encodeURIComponent(m.file_id),'GET');return {d,blob:fromBase64(d.data,d.type)};}
  function fileCard(m){
   const box=node('div','','ch-file');box.append(node('strong',m.file_name),node('small',size(m.file_size)));
   if(!m.file_ready){box.append(node('small','Removed after 30 days','ch-deleted'));return box;}
   const a=node('div','','ch-head-acts');
   if(m.file_mime.startsWith('image/')||m.file_mime==='application/pdf')a.append(iconBtn('','View','',async()=>{try{const {blob}=await download(m);window.open(URL.createObjectURL(blob),'_blank','noopener');}catch(e){fail(e);}},'ch-pill'));
   a.append(iconBtn('','Download','',async()=>{try{const {d,blob}=await download(m);const l=node('a');l.href=URL.createObjectURL(blob);l.download=d.name;l.click();setTimeout(()=>URL.revokeObjectURL(l.href),4000);}catch(e){fail(e);}},'ch-pill'));
   box.append(a);return box;
  }
  function voiceCard(m){
   const existing=players.get(String(m.id));if(existing)return existing.box;
   const box=node('div','','ch-file');box.classList.add('ll-voice-host','ch-voice-card');
   const label=node('strong','Voice message'),duration=node('small',(m.seconds||0)+' s');
   box.append(label,duration);
   if(!m.file_ready){box.append(node('small','Removed after 30 days','ch-deleted'));return box;}
   const glow=createVoiceGlow();
   let audio,url,events,unwatch,loading=false,disposed=false;
   function resetPlayer(){
    events?.abort();events=null;unwatch?.();unwatch=null;
    if(audio){
     if(activePlayback===audio)activePlayback=null;
     audio.pause();audio.removeAttribute('src');audio.load();audio=null;
    }
    if(url){URL.revokeObjectURL(url);url=null;}
    glow.reset();
   }
   function dispose(){
    disposed=true;resetPlayer();glow.dispose();
   }
   players.set(String(m.id),{box,file:m.file_id,dispose,carry:()=>loading||Boolean(audio&&activePlayback===audio)});
   const play=iconBtn('','Play','Play voice message',async()=>{
    if(play.disabled||disposed)return;
    play.disabled=true;loading=true;
    try{
     const {blob}=await download(m);
     if(disposed||!box.isConnected)return;
     const player=audio=node('audio');player.controls=true;
     player.setAttribute('aria-label','Voice message audio');
     url=URL.createObjectURL(blob);player.src=url;
     events=new AbortController();
     const opts={signal:events.signal};
     const idle=()=>{if(activePlayback===player)activePlayback=null;if(!unwatch)glow.setState('idle');};
     player.addEventListener('play',()=>{
      if(activePlayback&&activePlayback!==player)activePlayback.pause();
      activePlayback=player;if(!unwatch)glow.setState('speaking');
     },opts);
     player.addEventListener('pause',idle,opts);
     player.addEventListener('ended',idle,opts);
     player.addEventListener('error',()=>{
      resetPlayer();play.disabled=false;box.replaceChildren(label,duration,play,glow.element);
      say('Couldn’t play the voice message. Try again.',true);
     },opts);
     box.replaceChildren(label,duration,player,glow.element);
     try {unwatch=glow.watchAudio(player,{blob});} catch { /* Native playback controls and the static glow still work. */ }
     void player.play().catch(()=>{if(audio===player)idle();});
    }catch(e){if(!disposed&&box.isConnected)fail(e);}
    finally{loading=false;if(!audio)play.disabled=false;}
   },'ch-pill');
   box.append(play,glow.element);
   return box;
  }

  /* ---------- composer ---------- */
  function refreshComposer(id){
   if(current!==id||pageEnded)return;
   const form=main.querySelector('.ch-compose');
   if(form) syncComposer(form);
  }
  function updateRequestAllowance(form, value){
   const hint=form.querySelector('.ch-request-note');
   if(!hint)return;
   const known=Number.isSafeInteger(value)&&value>=0;
   form.toggleAttribute('data-request-exhausted',known&&value===0);
   const detail=!known?'Until they accept, only a limited number of text messages can be sent.'
     :value===0?'No text messages left. Wait for them to accept before sending more.'
     :value===1?'1 text message left before they accept.'
     :value+' text messages left before they accept.';
   const message=detail+' Photos, files, links and voice notes unlock when they accept.';
   if(hint.textContent!==message)hint.textContent=message;
  }
  function syncComposer(form){
   const text=form.querySelector('.ch-input');
   const attach=form.querySelector('[data-chat-control=attach]');
   const camera=form.querySelector('[data-chat-control=camera]');
   const mic=form.querySelector('[data-chat-control=mic]');
   const send=form.querySelector('.ch-send');
   const hasText=Boolean(text.value.trim());
   const busy=sends.has(form.dataset.chatId);
   const capture=recording?.form===form?recording:null;
   const mediaDisabled=busy||Boolean(capture)||form.hasAttribute('data-media-pending');
   attach.disabled=camera.disabled=mediaDisabled;
   function show(button, visible) {
    if(!button)return;
    const wasHidden=button.hidden;
    button.hidden=!visible;
    if(visible&&wasHidden)revealComposerGlyph(button);
   }
   show(camera,!hasText&&!capture);
   const exhausted=form.hasAttribute('data-request-exhausted');
   text.readOnly=busy||exhausted;
   if(exhausted)text.placeholder='Waiting for acceptance…';
   else if(text.placeholder==='Waiting for acceptance…')text.placeholder='Type your message…';
   show(send,(hasText||form.hasAttribute('data-media-pending'))&&!capture);
   send.disabled=busy||exhausted||!hasText||send.hidden;
   if(mic){
    show(mic,!hasText||Boolean(capture));
    mic.disabled=capture?!capture.ready:mediaDisabled;
   }
  }
  function composer(t,draft,other){
   const pendingDirect=t.kind==='direct'&&other?.status==='request';
   const form=node('form','','ch-compose ll-voice-host');
   form.dataset.chatId=String(t.id);
   form.toggleAttribute('data-media-pending',pendingDirect);
   const glow=composerGlow=createVoiceGlow();
   const meter=node('div','','ch-voice-meter');
   meter.hidden=true;
   const duration=node('span','0:00','ch-voice-time');duration.setAttribute('role','timer');
   duration.setAttribute('aria-label','Recording duration');duration.setAttribute('aria-live','off');
   meter.append(node('span','Recording','ch-voice-label'),duration,node('span','/ 2:00','ch-voice-limit'));
   const text=node('textarea','','ch-input');text.rows=2;text.maxLength=2000;text.value=draft;text.placeholder='Type your message…';text.setAttribute('aria-label','Message');
   const file=node('input');file.type='file';file.accept=FILE_TYPES;file.hidden=true;
   const photo=node('input');photo.type='file';photo.accept=CAMERA_TYPES;photo.hidden=true;
   // On touch devices this is a capture hint, not a separate camera or upload path.
   if(matchMedia('(pointer: coarse)').matches)photo.setAttribute('capture','environment');
   const attach=iconBtn('attach','',pendingDirect?'Files can be sent once they accept':'Attach file (up to 3 MB)',()=>file.click(),'ch-ibtn');
   const camera=iconBtn('camera','',pendingDirect?'Photos can be sent once they accept':photo.hasAttribute('capture')?'Take or choose a photo':'Choose a photo',()=>photo.click(),'ch-ibtn');
   const mic=navigator.mediaDevices?.getUserMedia&&window.MediaRecorder?iconBtn('mic','',pendingDirect?'Voice notes can be sent once they accept':'Record voice message',()=>toggleRecord(mic,t,glow,{form,meter,duration,text}),'ch-ibtn'):null;
   const send=node('button','','ch-send');send.type='submit';send.title='Send message';send.setAttribute('aria-label','Send message');send.append(svg('send'));
   const tools=node('div','','ch-compose-tools');tools.append(attach,camera);if(mic)tools.append(mic);tools.append(send);
   const reply=t.repliesEnabled?replies.get(t.id):null;
   if(reply){
    const preview=node('div','','ch-reply-draft');const quoted=node('span');
    const mine=t.members.some(member=>member.you&&member.uid===reply.sender_id);
    quoted.append(node('strong',mine?'Replying to yourself':'Replying to '+reply.sender),node('small',excerpt(reply)));
    preview.append(quoted,iconBtn('close','','Close reply preview',()=>{if(recording)return;replies.delete(t.id);renderThread(t);main.querySelector('.ch-input')?.focus();},'ch-ibtn ch-reply-close'));
    form.append(preview);
   }
   const stamp=createUploadStamp({compact:true});attachmentStamps.set(form,stamp);
   if(attachmentFeedback?.chatId===t.id)paintAttachment(form,attachmentFeedback.state);
   const row=node('div','','ch-compose-row');row.append(text,tools,file,photo);form.append(stamp.root);
   if(pendingDirect){
    const hint=node('p','','ch-request-note');
    hint.id='chat-request-next-step';
    hint.setAttribute('role','status');
    text.setAttribute('aria-describedby',hint.id);
    form.append(hint);
    updateRequestAllowance(form,t.requestRemaining);
   }
   form.append(meter,row,glow.element);
   syncComposer(form);
   text.addEventListener('input',()=>{
    if(attachmentFeedback?.chatId===t.id&&attachmentFeedback.state.phase==='uploaded')showAttachment(t.id,null);
    if(text.value)drafts.set(t.id,text.value);else drafts.delete(t.id);syncComposer(form);
   });
   text.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}});
   const sent=async(sentReply, confirmedId)=>{
    drafts.delete(t.id);text.value='';paintRows();
    if(sentReply&&replies.get(t.id)?.id===sentReply.id)replies.delete(t.id);
    if(current===t.id){
     historyView=null;searchOpen=false;say('');await paintThread(true);
     if(current===t.id&&!pageEnded){
      confirmChatMessage(main,confirmedId);
      const log=main.querySelector('.ch-log');if(log)log.scrollTop=log.scrollHeight;
      main.querySelector('.ch-input')?.focus({preventScroll:true});
     }
    }
    void refreshList();
   };
   form.addEventListener('submit',async e=>{
    e.preventDefault();const body=text.value.trim();
    if(!body||form.hasAttribute('data-request-exhausted')||sends.has(t.id)||recording||current!==t.id||pageEnded)return;
    sends.add(t.id);syncComposer(form);
    try{
     const result=await request('/api/chat','POST',{action:'send',id:t.id,body,...(reply?{replyTo:reply.id}:{})});
     if(pendingDirect&&current===t.id&&Number.isSafeInteger(result?.requestRemaining)&&result.requestRemaining>=0){
      if(display?.id===t.id)display.requestRemaining=result.requestRemaining;
      updateRequestAllowance(form,result.requestRemaining);
      syncComposer(form);
     }
     await sent(reply,result?.id);
    }catch(err){
     if(current===t.id){
      fail(err);
      if(pendingDirect&&err.status===403)void paintThread(true);
     }
    }
    finally{sends.delete(t.id);refreshComposer(t.id);}
   });
   async function sendAttachment(input,photoOnly){
    const f=input.files[0];input.value='';
    if(!f||sends.has(t.id)||recording||current!==t.id||pageEnded)return;
    // Incoming messages can replace the composer while the OS picker is open.
    // Only send if the same permitted conversation is still displayed.
    const activeForm=main.querySelector('.ch-compose');
    if(!activeForm||activeForm.dataset.chatId!==t.id||activeForm.hasAttribute('data-media-pending'))return;
    const rules=photoOnly?PHOTO_RULES:FILE_RULES;
    const invalid=photoOnly&&!isChatPhoto(f)?'This isn’t a supported photo format.':
     uploadFileProblem(f,{accept:photoOnly?'*':FILE_POLICY,maxBytes:MAX_FILE});
    if(invalid){say('');showAttachment(t.id,{phase:'rejected',file:f,title:'Attachment rejected',detail:invalid,rules});return;}
    showAttachment(t.id,{phase:'accepted',file:f,title:'Attachment accepted',detail:'Preparing to send.'});
    const caption=activeForm.querySelector('.ch-input').value.trim();
    const attachmentReply=t.repliesEnabled?replies.get(t.id):null;
    sends.add(t.id);syncComposer(activeForm);
    try{
     say('');
     const data=await toBase64(f);
     if(pageEnded||!page.isConnected||current!==t.id)return;
     showAttachment(t.id,{phase:'uploading',file:f,title:photoOnly?'Sending photo…':'Sending file…'});
     const result=await request('/api/chat','POST',{action:'send',id:t.id,kind:'file',name:f.name,data,body:caption,...(attachmentReply?{replyTo:attachmentReply.id}:{})});
     showAttachment(t.id,{phase:'uploaded',file:f,title:'Attachment sent'});
     await sent(attachmentReply,result?.id);
    }catch(err){
     if(current!==t.id)return;
     if([400,413,415,422].includes(err?.status))showAttachment(t.id,{phase:'rejected',file:f,title:'Attachment rejected',detail:err.message,rules});
     else showAttachment(t.id,{phase:'failed',file:f,title:'Attachment not sent',detail:err?.message||'Try sending this file again.'});
    }
    finally{sends.delete(t.id);refreshComposer(t.id);}
   }
   file.addEventListener('change',()=>void sendAttachment(file,false));
   photo.addEventListener('change',()=>void sendAttachment(photo,true));
   return form;
  }
  async function toggleRecord(micButton,t,glow,{form,meter,duration,text}){
   if(recording){if(recording.form===form)recording.stop();return;}
   if(sends.has(t.id)||pageEnded||current!==t.id||micButton.hidden||micButton.disabled)return;
   const idlePlaceholder=text.placeholder;
   let stream,rec,timer,tick,removed,started=0,elapsed=0,stopping=false;
   const mediaEvents=new AbortController();
   const chunks=[];
   const label=(value)=>{micButton.title=value;micButton.setAttribute('aria-label',value);};
   const active=()=>!pageEnded&&current===t.id&&page.isConnected&&micButton.isConnected;
   const updateDuration=()=>{
    const total=Math.min(MAX_VOICE_SECONDS,Math.floor((performance.now()-started)/1000));
    const value=Math.floor(total/60)+':'+String(total%60).padStart(2,'0');
    if(duration.textContent!==value)duration.textContent=value;
   };
   const release=()=>{
    clearTimeout(timer);clearInterval(tick);meter.hidden=true;removed?.disconnect();mediaEvents.abort();stopTracks(stream);stream=null;
    if(recording!==capture)return;
    recording=null;
    text.placeholder=idlePlaceholder;
    micButton.replaceChildren(svg('mic'));micButton.classList.remove('is-rec');
    label('Record voice message');syncComposer(form);
   };
   const cancel=(message)=>{
    const show=recording===capture&&active();
    if(rec){
     rec.ondataavailable=rec.onstop=rec.onerror=null;
     if(rec.state!=='inactive')try{rec.stop();}catch{/* Already ending. */}
    }
    release();glow.reset();
    if(show&&message)say(message,true);
   };
   const capture={form,ready:false,cancel,stop(){
    if(!rec||stopping||rec.state!=='recording')return;
    stopping=true;elapsed=performance.now()-started;capture.ready=false;syncComposer(form);clearTimeout(timer);clearInterval(tick);meter.hidden=true;
    glow.reset();glow.setState('thinking');
    try{rec.stop();}catch{cancel('Couldn’t finish the voice recording. Try again.');return;}
    mediaEvents.abort();stopTracks(stream);stream=null;
   }};
   recording=capture;text.placeholder='';syncComposer(form);
   say('Waiting for microphone access…');
   if(typeof MutationObserver==='function'){
    removed=new MutationObserver(()=>{if(!page.isConnected||!micButton.isConnected)cancel();});
    removed.observe(document.body,{childList:true,subtree:true});
   }
   try{stream=await navigator.mediaDevices.getUserMedia({audio:true});}
   catch(error){
    if(recording===capture)cancel(error?.name==='NotAllowedError'||error?.name==='SecurityError'
     ? 'Microphone access wasn’t granted. Allow it in your browser and try again.'
     : error?.name==='NotFoundError' ? 'No microphone was found. Connect one and try again.'
     : error?.name==='NotReadableError' ? 'The microphone is unavailable. Close other apps using it and try again.'
     : 'Couldn’t open the microphone. Check that it’s connected and try again.');
    return;
   }
   if(recording!==capture||!active()){stopTracks(stream);stream=null;if(recording===capture)cancel();return;}
   const reply=t.repliesEnabled?replies.get(t.id):null;
   try{
    rec=new MediaRecorder(stream,{audioBitsPerSecond:48_000});
    rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    rec.onerror=()=>cancel('Couldn’t record this voice message. Check your microphone and try again.');
    for(const track of stream.getTracks())track.addEventListener('ended',()=>cancel('Your microphone disconnected. Record the voice message again.'),{signal:mediaEvents.signal});
    rec.onstop=async()=>{
     if(recording!==capture)return;
     const blob=new Blob(chunks,{type:rec.mimeType||'audio/webm'});
     const seconds=Math.max(1,Math.min(MAX_VOICE_SECONDS,Math.round(elapsed/1000)));
     if(!stopping||!active()||!blob.size){
      cancel(active()?'No audio was recorded. Check your microphone and try again.':undefined);return;
     }
     if(elapsed<MIN_VOICE_MS){cancel('That recording was too short to send. Record for at least a second and try again.');return;}
     if(blob.size>MAX_VOICE_BYTES){cancel('That recording exceeds 1.5 MB. Try a shorter voice message.');return;}
     // Stop uploads only once, but never clear another conversation’s text draft.
     sends.add(t.id);release();
     let attemptedSend=false;
     try{
      say('Sending voice message…');
      const encoded=await toBase64(blob);
      if(pageEnded||!page.isConnected)return;
      attemptedSend=true;
      await request('/api/chat','POST',{action:'send',id:t.id,kind:'voice',name:'voice-message',
       seconds,data:encoded,...(reply?{replyTo:reply.id}:{})});
      if(reply&&replies.get(t.id)?.id===reply.id)replies.delete(t.id);
      if(current===t.id&&!pageEnded){say('Voice message sent.');historyView=null;searchOpen=false;await paintThread(true);}
      if(!pageEnded)void refreshList();
     }catch(err){
      if(current===t.id&&!pageEnded&&page.isConnected){
       if(attemptedSend&&(err?.attemptedWrite||err?.name==='TimeoutError'||err instanceof TypeError||err?.status>=500))
        say('Couldn’t confirm the voice message was sent. Check this chat before recording it again.',true);
       else fail(err);
      }
     }
     finally{
      sends.delete(t.id);glow.reset();
      refreshComposer(t.id);
     }
    };
    rec.start(250);started=performance.now();
   }catch{cancel('Couldn’t start recording. Try again or check your microphone permissions.');return;}
   micButton.replaceChildren(svg('stop'));micButton.classList.add('is-rec');
   label('Stop recording and send');capture.ready=true;syncComposer(form);
   try{glow.setStream(stream);}catch{/* Recording works without a visual analyser. */}
   glow.setState('listening');meter.hidden=false;updateDuration();
   tick=setInterval(updateDuration,200);timer=setTimeout(capture.stop,MAX_VOICE_SECONDS*1000);
   say('Recording… click stop to send (max 2 min).');
  }

  paintList();
  main.append(node('p','Select a conversation or start a new one.','ch-empty'));
  const deep=new URLSearchParams(location.search).get('chat');if(deep&&chats.some(c=>c.id===deep))void open(deep);
  const listTimer=setInterval(()=>{if(!page.isConnected){clearInterval(listTimer);endVoicePage();return;}if(!document.hidden&&!current)void refreshList();},8000);
  const pingTimer=setInterval(()=>{if(!page.isConnected){clearInterval(pingTimer);return;}if(!document.hidden)void request('/api/chat','POST',{action:'ping'}).catch(()=>{});},25000);
 }};
