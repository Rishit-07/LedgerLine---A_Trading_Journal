import {node,button} from '../../pages/workspace-ui.js';
import {filePicker,fileList} from './files.js';
import {contextPanel} from './admin-context.js';
import {SAVED_REPLIES,replyFor,suggestReply,waitingLabel} from './replies.js';
import {writeNeedsConfirmation} from './attachment-recovery.js';
import {queueCard,queueGrid} from '../admin/queue.js';
import {chips, focusHeading, rememberListFocus, restoreListFocus} from '../admin/ui.js';
const path='/api/ticket-admin';
const when=(value)=>new Date(value).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});
const labels={open:'Open',in_progress:'In progress',resolved:'Resolved'};
export const ticketAdminPage={title:'Ticket queue',description:'Answer and resolve support tickets.',endpoint:path,
 content:'<section class="n-out ws-card ws-stack" data-ticket-admin></section>',
 bind(page,{data,request}){
  const root=page.querySelector('[data-ticket-admin]'),msg=node('p');msg.setAttribute('role','status');
  const params=new URLSearchParams(location.search);
  let filter=['open','in_progress','resolved'].includes(params.get('status'))?params.get('status'):'';
  let priority=params.get('priority')==='Urgent'?'urgent':params.get('routine')==='1'?'routine':'';
  let generation=0;
  async function summary(){
   const box=node('details','','ws-stat');box.append(node('summary','Problem dashboard, last 30 days'));
   try{
    const d=await request(path+'?summary=1','GET');
    const list=(title,rows,fmt)=>{box.append(node('strong',title));if(!rows.length)box.append(node('p','Nothing yet.'));for(const r of rows)box.append(node('p',fmt(r)));};
    list('Pages people report problems on',d.pages,r=>`${r.page} · ${r.n} tickets${r.open?` (${r.open} unresolved)`:''}`);
    list('Failing requests seen in reports',d.failing,r=>`${r.call} · ${r.n}`);
    list('Topics',d.topics,r=>`${r.topic} · ${r.n}`);
    box.append(node('p',`First reply takes ${d.firstReplyHours==null?'no data yet':d.firstReplyHours+' h on average'}. Customers who answered "did this fix it?": ${d.feedback.fixed} yes, ${d.feedback.not_fixed} no.`));
   }catch{box.append(node('p','The dashboard could not be loaded.'));}
   return box;
  }
  async function queue(){
   const run=++generation, next=await request(path+(filter?'?status='+filter:''),'GET');
   if(run!==generation)return;
   const dashboard=await summary();
   const active=rememberListFocus(root);
   data=next;
   root.replaceChildren(node('h2','Support tickets'));
   const bar=chips([['','All'],['open','Open'],['in_progress','In progress'],['resolved','Resolved']].map(([value,label])=>[value,label+(value?` (${data.counts[value]??0})`:'')]),filter,v=>{filter=v;priority='';queue().catch(e=>{msg.textContent=e.message;});});
   root.append(bar);
   if(!filter&&!priority)root.append(dashboard);
   if(priority){
    const clear=button('Clear priority filter',()=>{priority='';queue().then(()=>root.querySelector('[aria-pressed="true"]')?.focus()).catch(e=>{msg.textContent=e.message;});});
    root.append(node('p',priority==='urgent'?'Showing unresolved urgent tickets.':'Showing open tickets without urgent priority.'),clear);
   }
   const items=data.items.filter(t=>priority==='urgent'?t.status!=='resolved'&&t.priority==='Urgent':priority==='routine'?t.priority!=='Urgent':true);
   if(!items.length)root.append(node('p','No tickets match these filters.'));
   root.append(queueGrid(items,t=>{const wait=waitingLabel(t);const card=queueCard(t.subject,`${labels[t.status]} · ${t.priority}${wait?' · '+wait.text:''}`,`${t.ref} · ${t.topic} · ${t.email||'In-app only'}${t.member?'':' (visitor)'} · ${when(t.updated_at??t.created_at)}`,()=>open(t.id).catch(e=>{msg.textContent=e.message;}));card.id='admin-ticket-'+t.id;return card;}));
   root.append(msg);
   msg.textContent=`${items.length} tickets shown.`;
   restoreListFocus(root,active);
  }
  async function open(id,pending={},replyDraft=''){
   const run=++generation;
   const {ticket:t,messages,files,context}=await request(path+'?id='+encodeURIComponent(id),'GET');
   if(run!==generation)return;
   root.replaceChildren(button('Back to queue',()=>queue().then(()=>{const previous=document.getElementById('admin-ticket-'+id);if(previous)previous.focus();else focusHeading(root);}).catch(e=>{msg.textContent=e.message;})),node('h2',`${t.ref} · ${t.subject}`),
    node('p',`${t.email||'In-app only'}${t.member?'':' (visitor, no account)'} · ${t.topic} · ${t.priority} priority · ${labels[t.status]} · opened ${when(t.created_at)}`));
   for(const m of messages){const item=node('div','','n-in ws-stat');item.append(node('strong',m.author==='admin'?'Support':'Customer'),node('small',when(m.created_at)),node('p',m.body));root.append(item);}
   if(t.solved===false)root.append(node('p','The customer said this was not fixed after it was resolved.'));
   const details=node('details'),entries=Object.entries(t.diagnostics??{});details.append(node('summary','System details ('+entries.length+')'));
   if(!entries.length)details.append(node('p','The customer did not share technical details.'));
   for(const [k,v] of entries)details.append(node('p',k+': '+(Array.isArray(v)?(v.join(' | ')||'none'):v)));
   root.append(details,contextPanel(context,t,request,(text)=>{msg.textContent=text;},()=>open(id).catch(e=>{msg.textContent=e.message;})),fileList(files,request,{admin:'Support',user:'Customer'}));
   const picker=filePicker(request,pending),box=node('textarea','','n-in');box.maxLength=2000;box.placeholder=t.email?'Reply by email and in My tickets':'Reply privately in My tickets';box.setAttribute('aria-label','Reply');
   const actions=node('div','','btn-row');
   const tools=node('div','','btn-row'),saved=node('select','','n-in');saved.setAttribute('aria-label','Saved replies');
   saved.append(new Option('Insert a saved reply…',''));for(const [label] of SAVED_REPLIES)saved.append(new Option(label,label));
   const first=(context?.account?.name||'').split(' ')[0];
   saved.addEventListener('change',()=>{if(saved.value&&(!box.value.trim()||confirm('Replace what you have written?')))box.value=replyFor(saved.value,first).slice(0,2000);saved.value='';});
   tools.append(saved);
   const tip=suggestReply(context,t);
   if(tip){tools.append(button('Use suggested reply',()=>{if(!box.value.trim()||confirm('Replace what you have written?'))box.value=tip.text.slice(0,2000);}));}
   root.append(...(tip?[node('p','Suggestion: '+tip.why)]:[]),tools,box,picker.el,actions,msg);
   box.value=replyDraft;
   let busy=false,unconfirmed=false;
   const act=async(body)=>{
    if(busy)return;
    if(body && unconfirmed){msg.textContent='Check the ticket for the previous change before sending again.';return;}
    if(picker.has() && picker.draft().uncertain &&
       !confirm('Check the attachments already on this ticket before retrying. Upload the still-selected files now?'))return;
    busy=true;actions.inert=true;
    let saved=false;
    try{
     const r=body ? await request(path,'POST',{id,...body}) : {};
     saved=!!body;if(body?.action==='reply')box.value='';
     const failed=picker.has()?await picker.upload(id):[];
     msg.textContent=(r.emailed===false?'Saved. The email could not be sent; contact them directly.':'Saved.')+
      (failed.length?' Not attached: '+failed.join('; '):'');
     await open(id,picker.draft(),box.value);
    }catch(e){
     if(body && !saved && writeNeedsConfirmation(e)) unconfirmed=true;
     msg.textContent=saved?'Change saved. Refresh the ticket after reconnecting. Selected attachments stay here.'
      :unconfirmed?'LedgerLine couldn’t confirm the change. Refresh the ticket before resending.':e.message;
    }finally{busy=false;actions.inert=false;}
   };
   const reply=node('button','Send reply','btn btn-primary');reply.type='button';
   reply.addEventListener('click',()=>{if(!box.value.trim()){msg.textContent='Write a reply first.';return;}act({action:'reply',body:box.value});});
   const solve=node('button','Reply and resolve','btn btn-secondary');solve.type='button';
   solve.addEventListener('click',()=>{if(!box.value.trim()){msg.textContent='Write a reply first.';return;}if(confirm('Send this reply and resolve '+t.ref+'?'))act({action:'reply',body:box.value,status:'resolved'});});
   actions.append(reply,solve,button('Upload selected attachments',()=>picker.has()
    ?act(null)
    :void(msg.textContent='Select an attachment first.')),
    button('Refresh messages and attachments',()=>open(id,picker.draft(),box.value).catch(e=>{msg.textContent=e.message;})));
   focusHeading(root);
   if(t.status==='resolved')actions.append(button('Reopen',()=>act({action:'status',status:'open'})));
   else{actions.append(button('Mark resolved',()=>{if(confirm('Resolve '+t.ref+' without a reply?'))act({action:'status',status:'resolved'});}));if(t.status==='open')actions.append(button('Mark in progress',()=>act({action:'status',status:'in_progress'})));}
  }
  const ticket=params.get('ticket');
  const initial=/^\d{1,15}$/.test(ticket??'')?open(ticket):queue();
  initial.catch(e=>{msg.textContent=e.message;root.append(msg);});
 }};
