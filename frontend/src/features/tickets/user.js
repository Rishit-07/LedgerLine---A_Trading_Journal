import {node,button} from '../../pages/workspace-ui.js';
import './user.css';
import {filePicker,fileList} from './files.js';
import {writeNeedsConfirmation} from './attachment-recovery.js';
const path='/api/tickets';
const when=(value)=>new Date(value).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});
const labels={open:'Open',in_progress:'In progress',resolved:'Resolved'};
const nextStep=(t,last)=>t.status==='resolved'?'Closed. Reply if you still need help.':last?.author==='admin'?'Support has replied. Check their message.':last?.author==='user'?'You sent the last reply.':'Open with Ledgerline Support.';
const focusHeading=(root)=>{const h=root.querySelector('h2');h.tabIndex=-1;h.focus();};
export const ticketsPage={title:'My tickets',description:'Follow your support requests and reply to the team.',endpoint:path,
 content:'<section class="n-out ws-card ws-stack" data-tickets></section>',
 bind(page,{data,request}){
  const root=page.querySelector('[data-tickets]'),msg=node('p');msg.setAttribute('role','status');
  const contact=()=>{const p=node('p','For further queries write to ');const a=node('a',data.inbox);a.href='mailto:'+data.inbox;p.append(a,' and quote your ticket reference.');return p;};
  function list(items, restoreId){
   root.replaceChildren(node('h2','Your support tickets'));
   const actions=node('div','','btn-row');
   actions.append(button('New ticket',compose));
   const help=node('a','Help center','btn btn-secondary');help.href='/support';actions.append(help);
   root.append(actions);
   if(!items.length)root.append(node('p','You have no tickets yet.'));
   for(const t of items){
    const record=button('',()=>thread(t.id).catch(e=>{msg.textContent=e.message;}));
    record.id='support-ticket-'+t.id;
    record.classList.add('ticket-list-record');
    record.append(node('strong',t.subject),node('small',`${t.ref} · ${labels[t.status]??t.status} · Updated ${when(t.updated_at)}`));
    root.append(record);
   }
   root.append(contact(),msg);
   if(restoreId){const target=document.getElementById('support-ticket-'+restoreId);if(target)target.focus();else focusHeading(root);}
  }
  function field(label,control){const wrap=node('label','','ws-stack');wrap.append(node('span',label),control);return wrap;}
  function compose(){
   const topic=node('select','','n-in');for(const t of ['Bug','Billing','Feature idea','Data request','Grievance'])topic.append(new Option(({Bug:'Technical issue',Billing:'Billing and subscriptions',Grievance:'Account, safety or appeal'})[t]??t,t));
   const priority=node('select','','n-in');for(const t of ['Low','Normal','Urgent'])priority.append(new Option(({Bug:'Technical issue',Billing:'Billing and subscriptions',Grievance:'Account, safety or appeal'})[t]??t,t));priority.value='Normal';
   const subject=node('input','','n-in');subject.maxLength=100;subject.required=true;
   const message=node('textarea','','n-in');message.maxLength=1200;message.required=true;message.rows=6;
   const form=node('form','','ws-stack'),row=node('div','','btn-row'),status=node('p'),picker=filePicker(request);status.setAttribute('role','status');
   const send=node('button','Create ticket','btn btn-primary');send.type='submit';
   const back=button('Cancel',async()=>{data=await request(path,'GET');list(data.items);});
   row.append(send,back);
   let createdId, uncertainCreate=false;
   async function openCreatedTicket() {
    await thread(createdId,picker.draft());
   }
   form.append(field('Topic',topic),field('Priority',priority),field('Subject',subject),field('What happened?',message),picker.el,row,status);
   form.addEventListener('submit',async e=>{
    e.preventDefault();
    if (send.disabled) return;
    if (uncertainCreate) {
      status.textContent='Check whether the ticket appears in your ticket list before submitting again. This form will not create another copy.';
      return;
    }
    if (!subject.value.trim() || !message.value.trim()) {status.textContent='Enter a subject and a message.';return;}
    send.disabled=true;
    status.textContent=createdId?'Opening your ticket…':'Creating your ticket…';
    try{
     if (!createdId) {
      const made=await request(path,'POST',{action:'create',topic:topic.value,priority:priority.value,subject:subject.value,message:message.value});
      createdId=made.id;
      const failed=picker.has()?await picker.upload(createdId):[];
      if(failed.length)msg.textContent='Ticket created. Not attached: '+failed.join('; ');
     }
     await openCreatedTicket();
    }catch(err){
     if (createdId) {
      send.textContent='Open created ticket';
      status.textContent='Ticket created. Reconnect and open it without creating a duplicate. Selected attachments stay here.';
     } else if (writeNeedsConfirmation(err)) {
      uncertainCreate=true;
      status.textContent='LedgerLine couldn’t confirm whether the ticket was created. Reconnect and check your ticket list before starting another.';
     } else status.textContent=err.message;
    } finally {send.disabled=false;}
   });
   root.replaceChildren(node('h2','New ticket'),node('p','Your account email is used for replies. Replies also appear here.'),form);
   subject.focus();
  }
  async function thread(id, pending={}, replyDraft=''){
   const {ticket:t,messages,files}=await request(path+'?id='+encodeURIComponent(id),'GET');
   root.replaceChildren(button('Back to tickets',async()=>{try{data=await request(path,'GET');list(data.items,id);}catch(err){msg.textContent=err.message;}}),node('h2',`${t.ref} · ${t.subject}`),node('p',`${t.topic} · ${t.priority} priority · ${labels[t.status]}`));
   root.append(node('p',nextStep(t,messages.at(-1))));
   for(const m of messages){const item=node('div','','n-in ws-stat');item.append(node('strong',m.author==='admin'?'Ledgerline Support':'You'),node('small',when(m.created_at)),node('p',m.body));root.append(item);}
   root.append(fileList(files,request,{admin:'Ledgerline Support',user:'You'}));
   if(t.status==='resolved'&&t.solved==null){
    const ask=node('div','','btn-row');
    const answer=async(solved)=>{try{await request(path,'POST',{action:'feedback',id,solved});await thread(id);msg.textContent=solved?'Thanks. Glad it is fixed.':'Thanks. We reopened this ticket.';}catch(err){msg.textContent=err.message;}};
    ask.append(node('strong','Did this fix it?'),button('Yes, fixed',()=>answer(true)),button('No, still broken',()=>answer(false)));
    root.append(ask);
   }
   const form=node('form','','ws-stack'),box=node('textarea','','n-in'),picker=filePicker(request,pending);box.maxLength=1200;box.placeholder=t.status==='resolved'?'Still need help? Reply to reopen this ticket':'Write a reply';box.setAttribute('aria-label','Reply');
   box.value=replyDraft;
   const send=node('button','Send reply','btn btn-primary');send.type='submit';
   const refresh=button('Refresh messages and attachments',async()=>{
    if(send.disabled)return;
    try{await thread(id,picker.draft(),box.value);}catch(err){msg.textContent=err.message;}
   });
   form.append(field('Your reply',box),picker.el,send,refresh);
   let unconfirmedReply=false;
   if (pending.uncertain) msg.textContent='An upload may already have reached the ticket. Check the attachment list before retrying the selected files.';
   form.addEventListener('submit',async e=>{
    e.preventDefault();if(send.disabled||(!box.value.trim()&&!picker.has()))return;
    if(unconfirmedReply && box.value.trim()){
     msg.textContent='Check the ticket for your previous reply before resending it. Clear the reply field to send attachments only.';
     return;
    }
    if(picker.has()&&picker.draft().uncertain&&
       !confirm('Check the attachments already on this ticket before retrying. Upload the still-selected files now?'))return;
    send.disabled=refresh.disabled=true;
    let replySent=false;
    try {
     if(box.value.trim()){
      await request(path,'POST',{id,body:box.value});
      replySent=true;box.value='';
     }
     const failed=picker.has()?await picker.upload(id):[];
     if(failed.length)msg.textContent=(replySent?'Reply sent. ':'')+'Not attached: '+failed.join('; ');
     await thread(id,picker.draft());
     if(!failed.length)msg.textContent=replySent?'Reply sent.':'Attachments saved.';
    }catch(err){
     if(!replySent && box.value.trim() && writeNeedsConfirmation(err))unconfirmedReply=true;
     msg.textContent=replySent?'Reply sent. Reconnect to refresh this ticket; any interrupted attachments are still selected.'
       : unconfirmedReply?'LedgerLine couldn’t confirm your reply. Check the ticket before resending.'
       : err.message;
    } finally {send.disabled=refresh.disabled=false;}
   });
   root.append(form,contact(),msg);
   focusHeading(root);
  }
  list(data.items);
  const followUp=new URLSearchParams(location.search).get('ticket');
  if(/^\d{1,15}$/.test(followUp??''))void thread(followUp).catch(e=>{msg.textContent=e.message;});
 }};
