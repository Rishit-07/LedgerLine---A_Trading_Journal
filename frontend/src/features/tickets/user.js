import {node,button} from '../../pages/workspace-ui.js';
import './user.css';
import {filePicker,fileList} from './files.js';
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
   const topic=node('select','','n-in');for(const t of ['Bug','Billing','Feature idea','Data request','Grievance'])topic.append(new Option(t,t));
   const priority=node('select','','n-in');for(const t of ['Low','Normal','Urgent'])priority.append(new Option(t,t));priority.value='Normal';
   const subject=node('input','','n-in');subject.maxLength=100;subject.required=true;
   const message=node('textarea','','n-in');message.maxLength=1200;message.required=true;message.rows=6;
   const form=node('form','','ws-stack'),row=node('div','','btn-row'),status=node('p'),picker=filePicker(request);status.setAttribute('role','status');
   const send=node('button','Create ticket','btn btn-primary');send.type='submit';
   const back=button('Cancel',async()=>{data=await request(path,'GET');list(data.items);});
   row.append(send,back);
   form.append(field('Topic',topic),field('Priority',priority),field('Subject',subject),field('What happened?',message),picker.el,row,status);
   form.addEventListener('submit',async e=>{e.preventDefault();if(!subject.value.trim()||!message.value.trim()){status.textContent='Enter a subject and a message.';return;}
    send.disabled=true;status.textContent='Creating your ticket…';
    try{const made=await request(path,'POST',{action:'create',topic:topic.value,priority:priority.value,subject:subject.value,message:message.value});const failed=picker.has()?await picker.upload(made.id):[];await thread(made.id);if(failed.length)msg.textContent='Ticket created. These files were not attached: '+failed.join('; ');}
    catch(err){status.textContent=err.message;send.disabled=false;}});
   root.replaceChildren(node('h2','New ticket'),node('p','Your account email is used for replies. Replies also appear here.'),form);
   subject.focus();
  }
  async function thread(id){
   const {ticket:t,messages,files}=await request(path+'?id='+encodeURIComponent(id),'GET');
   root.replaceChildren(button('Back to tickets',async()=>{try{data=await request(path,'GET');list(data.items,id);}catch(err){msg.textContent=err.message;}}),node('h2',`${t.ref} · ${t.subject}`),node('p',`${t.topic} · ${t.priority} priority · ${labels[t.status]}`));
   root.append(node('p',nextStep(t,messages.at(-1))));
   for(const m of messages){const item=node('div','','n-in ws-stat');item.append(node('strong',m.author==='admin'?'Ledgerline Support':'You'),node('small',when(m.created_at)),node('p',m.body));root.append(item);}
   root.append(fileList(files,request,{admin:'Ledgerline Support',user:'You'}));
   const form=node('form','','ws-stack'),box=node('textarea','','n-in'),picker=filePicker(request);box.maxLength=1200;box.required=true;box.placeholder=t.status==='resolved'?'Still need help? Reply to reopen this ticket':'Write a reply';box.setAttribute('aria-label','Reply');
   const send=node('button','Send reply','btn btn-primary');send.type='submit';form.append(field('Your reply',box),picker.el,send);
   form.addEventListener('submit',async e=>{e.preventDefault();if(!box.value.trim()&&!picker.has())return;send.disabled=true;try{let failed=[];if(box.value.trim())await request(path,'POST',{id,body:box.value});if(picker.has())failed=await picker.upload(id);await thread(id);if(failed.length)msg.textContent='Not attached: '+failed.join('; ');}catch(err){msg.textContent=err.message;send.disabled=false;}});
   root.append(form,contact(),msg);
   focusHeading(root);
  }
  list(data.items);
 }};
