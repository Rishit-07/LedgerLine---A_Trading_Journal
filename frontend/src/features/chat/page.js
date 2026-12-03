import {node} from '../../pages/workspace-ui.js';
import {communityAvatar} from '../../pages/profile-picture.js';
import './page.css';

const MAX_FILE=3*1024*1024,MAX_VOICE_SECONDS=120;
const FILE_TYPES='.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv,.docx,.xlsx,.pptx,image/*,application/pdf,text/plain';
const size=n=>n<1024*1024?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
const clock=v=>new Date(v).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'});
const dayLabel=v=>new Date(v).toLocaleDateString('en-IN',{dateStyle:'medium'});
const toBase64=blob=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]||'');r.onerror=()=>reject(new Error('Could not read that file.'));r.readAsDataURL(blob);});
const fromBase64=(b64,type)=>new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],{type});

const ICONS={
 chat:'<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6M9 10h6"/>',
 group:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
 pin:'<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
 bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
 bellOff:'<path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/>',
 dots:'<circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none"/>',
 attach:'<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
 mic:'<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
 stop:'<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
 send:'<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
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
function statusDot(active){
 const d=node('span','','ch-dot'+(active?' is-on':''));
 d.title=active?'Active now':'Offline';
 d.setAttribute('aria-label',active?'Active now':'Offline');
 return d;
}

export const messagesPage={title:'Messages',description:'',endpoint:'/api/chat',
 content:'<div class="ch" data-chat></div>',
 bind(page,{data,request}){
  const root=page.querySelector('[data-chat]');
  let chats=data.chats,current=null,threadSig='',polling=null,recording=null,filter='all',query='',infoOpen=false;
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

  /* ---------- list ---------- */
  function paintList(){
   const activeEl=document.activeElement;
   const keepFocus=activeEl?.classList?.contains('ch-search');
   side.replaceChildren();
   const head=node('div','','ch-side-head');
   head.append(node('h2','Inbox'));
   const actions=node('div','','ch-head-acts');
   actions.append(iconBtn('chat','Chat','New direct chat',openNew,'ch-pill'),iconBtn('group','Group','New group chat',openGroup,'ch-pill'));
   head.append(actions);
   const search=node('input','','ch-search');search.type='search';search.placeholder='Search chats…';search.value=query;search.setAttribute('aria-label','Search chats');
   search.addEventListener('input',()=>{query=search.value.trim().toLowerCase();paintRows();});
   const tabs=node('div','','ch-tabs');
   const reqCount=chats.filter(c=>c.status==='request').length;
   for(const [k,lbl] of [['all','All'],['requests','Requests'+(reqCount?' ('+reqCount+')':'')],['groups','Groups']]){
    const tab=node('button',lbl,'ch-tab'+(filter===k?' is-on':''));tab.type='button';
    tab.addEventListener('click',()=>{filter=k;paintList();});
    tabs.append(tab);
   }
   const list=node('div','','ch-list');
   side.append(head,search,tabs,list);
   paintRows(list);
   if(keepFocus)search.focus();
  }
  function paintRows(target=side.querySelector('.ch-list')){
   if(!target)return;
   target.replaceChildren();
   const items=chats.filter(c=>{
    if(filter==='requests'&&c.status!=='request')return false;
    if(filter==='groups'&&c.kind!=='group')return false;
    if(query&&!(c.title||'').toLowerCase().includes(query)&&!(c.preview||'').toLowerCase().includes(query))return false;
    return true;
   });
   if(!items.length){target.append(node('p',chats.length?'No matching chats.':'No chats yet. Start one with Chat.','ch-empty'));return;}
   for(const c of items)target.append(row(c));
  }
  function row(c){
   const r=node('button','','ch-row'+(current===c.id?' ch-on':''));r.type='button';
   r.append(communityAvatar(c.title,c.avatar));
   const t=node('span','','ch-row-text');
   const top=node('span','','ch-row-top');
   const nameWrap=node('span','','ch-name-wrap');
   nameWrap.append(node('strong',(c.pinned_at?'📌 ':'')+(c.title||'Chat')));
   if(c.kind==='direct')nameWrap.append(statusDot(c.active));
   top.append(nameWrap);
   if(c.unread)top.append(node('span',String(c.unread),'ch-badge'));
   t.append(top,node('small',c.status==='request'?'Wants to chat':(c.preview||'No messages yet')));
   r.append(t);
   r.addEventListener('click',()=>open(c.id));return r;
  }
  async function refreshList(){try{const r=await request('/api/chat','GET');chats=r.chats;paintList();dispatchEvent(new CustomEvent('ledgerline:chat-unread',{detail:r.unread}));}catch{}}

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
   dialog('Report this chat',(body,status)=>{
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
   if(current!==id)showDetails(false,{focus:false});
   current=id;threadSig='';paintList();
   history.replaceState(null,'','/messages?chat='+encodeURIComponent(id));
   await paintThread(true);
   clearInterval(polling);polling=setInterval(()=>{if(!page.isConnected){clearInterval(polling);return;}if(!document.hidden){void paintThread(false);void refreshList();}},4000);
  }
  async function act(action,extra={},done){try{await request('/api/chat','POST',{action,id:current,...extra});if(done)say(done);await refreshList();await paintThread(true);}catch(e){fail(e);}}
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
   settings.append(iconBtn('flag','Report chat','',()=>openReport({id:current}),'ch-act-row'));
   if(other)settings.append(iconBtn('block','Block '+other.name,'',()=>{if(confirm('Block '+other.name+'? You will not be able to message each other.'))act('block',{uid:other.uid},'Blocked.').then(()=>{current=null;infoOpen=false;infoPane.hidden=true;main.replaceChildren(node('p','Select a conversation or start a new one.','ch-empty'));refreshList();});},'ch-act-row is-danger'));
   if(t.kind==='group')settings.append(iconBtn('leave','Leave group','',()=>{if(confirm('Leave this group?'))act('leave').then(()=>{current=null;infoOpen=false;infoPane.hidden=true;main.replaceChildren(node('p','Select a conversation or start a new one.','ch-empty'));refreshList();});},'ch-act-row is-danger'));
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
   const chatId=current;if(!chatId)return;
   let t;try{t=await request('/api/chat?id='+encodeURIComponent(chatId),'GET');}catch(e){if(current!==chatId)return;main.replaceChildren(node('p',e.message,'ch-empty'));showDetails(false,{focus:false});current=null;paintList();return;}
   if(current!==chatId)return;
   const sig=t.status+'|'+t.title+'|'+t.members.map(m=>m.uid+m.status+(m.active?'1':'0')).join()+'|'+t.messages.map(m=>m.id+(m.deleted?'x':'')).join();
   if(!force&&(sig===threadSig||recording))return;threadSig=sig;
   const stick=main.querySelector('.ch-log')?main.querySelector('.ch-log').scrollHeight-main.querySelector('.ch-log').scrollTop-main.querySelector('.ch-log').clientHeight<80:true;
   const active=document.activeElement;
   const focusWasInDetails=infoPane.contains(active);
   const detailControl=focusWasInDetails?active.dataset.chatControl:null;
   const focusWasOnTrigger=main.contains(active)&&active.dataset.chatControl==='dots';
   const draft=main.querySelector('.ch-input')?.value??'';
   main.replaceChildren();
   const head=node('div','','ch-head'),left=node('div','','ch-head-left'),info=node('div','','ch-head-text');
   const other=t.kind==='direct'?t.members.find(m=>!m.you):null;
   const titleWrap=node('div','','ch-name-wrap');
   titleWrap.append(node('h2',t.title));
   if(other)titleWrap.append(statusDot(other.active));
   info.append(titleWrap,node('small',t.kind==='group'?t.members.filter(m=>m.status==='active').length+' people'+(t.members.some(m=>m.status==='request')?' · '+t.members.filter(m=>m.status==='request').length+' invited':''):(other?.active?'Active now':'Offline')));
   left.append(communityAvatar(t.title,t.avatar),info);
   const menu=node('div','','ch-head-acts');
   const mine=chats.find(c=>c.id===current)||{};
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
    a.append(iconBtn('','Accept','',()=>act('accept'),'ch-pill is-primary'),iconBtn('','Decline','',()=>act('decline').then(()=>{current=null;infoOpen=false;infoPane.hidden=true;main.replaceChildren(node('p','Select a conversation or start a new one.','ch-empty'));refreshList();}),'ch-pill'),iconBtn('flag','Block & report','',()=>openReport({id:current}),'ch-pill'));
    b.append(a);main.append(b);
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
    const foot=node('div','','ch-foot');
    foot.append(node('small',clock(m.created_at),'ch-time'));
    if(mineMsg&&!m.deleted)foot.append(iconBtn('','Delete','',()=>act('delete_message',{message:m.id}),'ch-del'));
    else if(!mineMsg&&!m.deleted)foot.append(iconBtn('','Report','',()=>openReport({id:current},m.id),'ch-del'));
    card.append(foot);bubble.append(card);log.append(bubble);
   }
   if(!t.messages.length)log.append(node('p','No messages yet. Say hello.','ch-empty'));
   main.append(log);
   if(t.status==='active')main.append(composer(t,draft,other));
   if(stick)log.scrollTop=log.scrollHeight;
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
   const box=node('div','','ch-file');box.append(node('strong','Voice message'),node('small',(m.seconds||0)+' s'));
   if(!m.file_ready){box.append(node('small','Removed after 30 days','ch-deleted'));return box;}
   box.append(iconBtn('','Play','',async()=>{try{const {blob}=await download(m);const audio=node('audio');audio.controls=true;audio.src=URL.createObjectURL(blob);box.replaceChildren(node('strong','Voice message'),audio);void audio.play().catch(()=>{});}catch(e){fail(e);}},'ch-pill'));
   return box;
  }

  /* ---------- composer ---------- */
  function composer(t,draft,other){
   const pendingDirect=t.kind==='direct'&&other?.status==='request';
   const form=node('form','','ch-compose');
   const text=node('input','','ch-input');text.type='text';text.maxLength=2000;text.value=draft;text.placeholder='Type your message…';text.setAttribute('aria-label','Message');
   const file=node('input');file.type='file';file.accept=FILE_TYPES;file.hidden=true;
   const attach=iconBtn('attach','',pendingDirect?'Files can be sent once they accept':'Attach file (up to 3 MB)',()=>file.click(),'ch-ibtn');
   if(pendingDirect)attach.disabled=true;
   const mic=navigator.mediaDevices&&window.MediaRecorder?iconBtn('mic','',pendingDirect?'Voice notes can be sent once they accept':'Record voice message',()=>toggleRecord(mic,send,t),'ch-ibtn'):null;
   if(mic&&pendingDirect)mic.disabled=true;
   const send=node('button','','ch-send');send.type='submit';send.title='Send message';send.setAttribute('aria-label','Send message');send.append(svg('send'));
   const tools=node('div','','ch-compose-tools');tools.append(attach);if(mic)tools.append(mic);tools.append(send);
   form.append(text,tools,file);
   form.addEventListener('submit',async e=>{e.preventDefault();const body=text.value.trim();if(!body)return;send.disabled=true;
    try{await request('/api/chat','POST',{action:'send',id:t.id,body});text.value='';say('');await paintThread(true);void refreshList();}catch(err){fail(err);}finally{send.disabled=false;text.focus();}});
   file.addEventListener('change',async()=>{const f=file.files[0];file.value='';if(!f)return;if(f.size>MAX_FILE)return say(f.name+' is over 3 MB.',true);
    try{say('Sending file…');await request('/api/chat','POST',{action:'send',id:t.id,kind:'file',name:f.name,data:await toBase64(f),body:text.value.trim()});text.value='';say('');await paintThread(true);void refreshList();}catch(err){fail(err);}});
   return form;
  }
  async function toggleRecord(micButton,send,t){
   if(recording){recording.stop();return;}
   let stream;try{stream=await navigator.mediaDevices.getUserMedia({audio:true});}catch{return say('Microphone access was blocked. Allow it in your browser to send voice messages.',true);}
   const rec=new MediaRecorder(stream),chunks=[];const started=Date.now();
   recording=rec;micButton.replaceChildren(svg('stop'));micButton.classList.add('is-rec');send.disabled=true;
   const timer=setTimeout(()=>rec.stop(),MAX_VOICE_SECONDS*1000);
   rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
   rec.onstop=async()=>{clearTimeout(timer);stream.getTracks().forEach(x=>x.stop());recording=null;micButton.replaceChildren(svg('mic'));micButton.classList.remove('is-rec');send.disabled=false;
    const blob=new Blob(chunks,{type:rec.mimeType||'audio/webm'});if(!blob.size)return say('No audio was recorded.',true);
    try{say('Sending voice message…');await request('/api/chat','POST',{action:'send',id:t.id,kind:'voice',name:'voice-message',seconds:Math.max(1,Math.round((Date.now()-started)/1000)),data:await toBase64(blob)});say('');await paintThread(true);void refreshList();}catch(err){fail(err);}};
   rec.start(250);say('Recording… click stop to send (max 2 min).');
  }

  paintList();
  main.append(node('p','Select a conversation or start a new one.','ch-empty'));
  const deep=new URLSearchParams(location.search).get('chat');if(deep&&chats.some(c=>c.id===deep))void open(deep);
  const listTimer=setInterval(()=>{if(!page.isConnected){clearInterval(listTimer);return;}if(!document.hidden&&!current)void refreshList();},8000);
  const pingTimer=setInterval(()=>{if(!page.isConnected){clearInterval(pingTimer);return;}if(!document.hidden)void request('/api/chat','POST',{action:'ping'}).catch(()=>{});},25000);
 }};
