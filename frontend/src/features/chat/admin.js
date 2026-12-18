import {node,button} from '../../pages/workspace-ui.js';
import {reportAccessControls} from '../admin/report-access.js';
import {queueGrid} from '../admin/queue.js';
import {chips, rememberListFocus, restoreListFocus} from '../admin/ui.js';

const path='/api/chat-admin';
const selected=()=>new URLSearchParams(location.search).get('report');
const when=v=>new Date(v).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});
const reasons={spam:'Spam',harassment:'Harassment','broker-promotion':'Broker or signals promotion','profit-claims':'Profit claims',other:'Something else'};
const link=(label,href)=>{const a=node('a',label);a.href=href;return a;};

export const chatAdminPage={
 title:'Message reports',description:'Review reported messages and chats.',endpoint:path,
 initialEndpoint:()=>selected()?path+'?report='+encodeURIComponent(selected()):path,
 content:'<section class="n-out ws-card ws-stack" data-chat-admin></section>',
 bind(page,{data,request}){
  const root=page.querySelector('[data-chat-admin]'),msg=node('p');msg.setAttribute('role','status');
  const reportId=selected(),endpoint=chatAdminPage.initialEndpoint();
  let filter=reportId?'all':'open',busy=false;
  const draw=(outcome)=>{
   const active=rememberListFocus(root);
   root.replaceChildren(node('h2','Message reports'),node('p','Single-message reports show only the selected message. Chat reports show a short excerpt.'));
   if(reportId)root.append(link('Back to all reports','/admin/chat'));
   else root.append(chips([['open','Open'],['all','All']],filter,v=>{filter=v;draw();}));
   const items=data.reports.filter(r=>filter==='all'||r.status==='open');
   if(!items.length)root.append(node('p',reportId?'This report is no longer available.':'No reports here.'));
   root.append(queueGrid(items,r=>{
    const card=node('div','','n-in ws-stat');
    const scope=r.message_id?'Message':'Chat';
    card.append(node('strong',`#${r.id} · ${scope} · ${reasons[r.reason]||r.reason}`),
     node('small',`${when(r.created_at)} · ${r.status}`),
     node('p',`${r.reporter||'A member'} reported ${r.reported_id?r.reported:'a conversation'}`));
    if(r.note)card.append(node('p','Note: '+r.note));
    if(r.reported_id)card.append(node('small',`Reported before: ${r.prior_against} other report${r.prior_against===1?'':'s'}, ${r.prior_actioned} acted on. Reporter has filed ${r.reporter_total} other report${r.reporter_total===1?'':'s'}, ${r.reporter_dismissed} dismissed.`));
    const log=node('ul');
    for(const m of r.excerpt||[])log.append(node('li',`${m.body||'['+m.kind+']'} (${when(m.created_at)})`));
    card.append(log);
    const act=async(body,ask)=>{
     if(busy||(ask&&!confirm(ask)))return;
     busy=true;
     try{
      const result=await request(path,'POST',{id:r.id,...body});
      if(!root.isConnected)return;
      data=await request(endpoint,'GET');
      draw(result.existing?'A private ticket already exists. Open it to follow up.':result.ticket?'Follow-up sent in My tickets.':'Report updated.');
      if(!root.contains(document.activeElement))root.querySelector('[aria-pressed="true"], a')?.focus();
     }catch(e){msg.textContent=e.message;}
     finally{busy=false;}
    };
    if(r.status==='open'){
     const row=node('div','','btn-row');
     row.append(button('Dismiss report',()=>act({action:'dismiss'})),
      button('Resolve without removal',()=>act({action:'resolve'})));
     if(r.can_remove)row.append(button('Hide message for everyone',()=>act({action:'remove'},'Hide this message from the conversation and close the report? It can be restored from this report unless the sender unsends it.')));
     if(r.reported_id)row.append(button('Block DMs for reporter and close',()=>act({action:'block'},'Prevent these two accounts from DMing each other and close the report?')));
     card.append(row);
    }
    else card.append(button('Reopen report',()=>act({action:'reopen'},'Reopen this report for review? This does not restore removed messages or change account access.')));
    if(r.can_restore)card.append(button('Restore hidden message',()=>act({action:'restore_message'},'Restore this message to the conversation? This will not override anyone’s Delete for me choice.')));
    if(r.reported_id)card.append(reportAccessControls(act));
    if(r.reported_id)card.append(link('Review account access: ban, suspend, disable or restore','/admin/users?uid='+encodeURIComponent(r.reported_id)+'&report='+encodeURIComponent(r.id)));
    const contacts=node('div','','btn-row');
    for(const [role,label] of [['reporter','reporter'],['reported','reported user']]){
     if(role==='reported'&&!r.reported_id)continue;
     const ticket=r.contacts?.[role];
     if(ticket){contacts.append(link('Open private ticket with '+label,'/admin/tickets?ticket='+encodeURIComponent(ticket)));continue;}
     contacts.append(button('Contact '+label,()=>{
      if(card.querySelector('form'))return;
      const form=node('form','','ws-stack'),field=node('textarea','','n-in'),labelEl=node('label','Private message to '+label,'ws-stack');
      field.rows=4;field.required=true;field.maxLength=1200;
      const send=node('button','Send to My tickets','btn btn-primary');send.type='submit';
      labelEl.append(field);
      form.append(labelEl,node('p','This opens a private, replyable support ticket. Don’t include private report evidence or identify the reporter.'),send,button('Cancel',()=>form.remove()));
      card.append(form);field.focus();
      form.addEventListener('submit',e=>{e.preventDefault();if(field.value.trim())void act({action:'contact',recipient:role,body:field.value.trim()},'Send this private support message to the '+label+'?');});
     }));
    }
    card.append(contacts);
    return card;
   }));
   root.append(msg);
   msg.textContent=outcome??`${items.length} reports shown.`;
   restoreListFocus(root,active);
  };
  draw();
 }
};
