import {node,button} from '../../pages/workspace-ui.js';
import {queueGrid} from '../admin/queue.js';
import {chips, rememberListFocus, restoreListFocus} from '../admin/ui.js';
const path='/api/chat-admin';
const when=(v)=>new Date(v).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});
const reasons={spam:'Spam',harassment:'Harassment',unsafe:'Unsafe or off-limits content',other:'Other'};
export const chatAdminPage={title:'Message reports',description:'Review reported chats.',endpoint:path,
 content:'<section class="n-out ws-card ws-stack" data-chat-admin></section>',
 bind(page,{data,request}){
  const root=page.querySelector('[data-chat-admin]'),msg=node('p');msg.setAttribute('role','status');
  let filter='open';
  const draw=(outcome)=>{
   const active=rememberListFocus(root);
   root.replaceChildren(node('h2','Reported chats'),node('p','Each report keeps a copy of the last messages in that chat. Only these copies are shown here.'));
   const bar=chips([['open','Open'],['all','All']],filter,v=>{filter=v;draw();});
   root.append(bar);
   const items=data.reports.filter(r=>filter==='all'||r.status==='open');
   if(!items.length)root.append(node('p','No reports here.'));
   root.append(queueGrid(items,r=>{
    const card=node('div','','n-in ws-stat');
    card.append(node('strong',`${reasons[r.reason]||r.reason}: ${r.reporter||'A member'} reported ${r.reported||'a chat'}`),node('small',`${when(r.created_at)} · ${r.status}`));
    if(r.note)card.append(node('p','Note: '+r.note));
    const log=node('ul');
    for(const m of (r.excerpt||[])){log.append(node('li',(m.kind&&m.kind!=='text'?'['+m.kind+'] ':'')+(m.body||'')+'  ('+when(m.created_at)+')'));}
    card.append(log);
    if(r.status==='open'){
     const act=async(body,ask)=>{if(ask&&!confirm(ask))return;try{await request(path,'POST',{id:r.id,...body});data=await request(path,'GET');draw('Report updated.'); if(!root.contains(document.activeElement))root.querySelector('[aria-pressed="true"]')?.focus();}catch(e){msg.textContent=e.message;}};
     const row=node('div','','btn-row');
     row.append(button('Dismiss report',()=>act({status:'dismissed'})));
     row.append(button('Record action taken',()=>act({status:'actioned'})));
     if(r.reported_id)row.append(button('Block for reporter and close',()=>act({status:'actioned',block:true},'Block this person for the reporter, and close the report?')));
     card.append(row);
    }
    return card;
   }));
   root.append(msg);
   msg.textContent=outcome??`${items.length} reports shown.`;
   restoreListFocus(root,active);
  };
  draw();
 }};
