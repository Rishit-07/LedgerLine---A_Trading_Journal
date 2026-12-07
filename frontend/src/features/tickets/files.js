import { sendTicketAttachments } from './attachment-recovery.js';
import {node,button} from '../../pages/workspace-ui.js';

const MAX=3*1024*1024,KINDS='.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,image/*,application/pdf,text/plain';
const size=n=>n<1024*1024?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
const when=v=>new Date(v).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});
const toBase64=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]||'');r.onerror=()=>reject(new Error('Could not read '+file.name+'.'));r.readAsDataURL(file);});

/* A chooser keeps interrupted attachments in memory independently of the native input. */
export function filePicker(request, initial = {}) {
 const wrap=node('div','','ws-stack'),input=node('input');input.type='file';input.multiple=true;input.accept=KINDS;
 const label=node('label','','ws-stack');label.append(node('span','Attach images, a PDF or a text file (optional, up to 3 MB each)'),input);
 const note=node('small');note.setAttribute('role','status');
 let selected = [...(initial.files ?? [])], uncertain = initial.uncertain === true;
 const clear=button('Remove selected attachments',()=>{selected=[];uncertain=false;paint();});
 wrap.append(label,note,clear);
 function paint(){
  clear.hidden=!selected.length;
  note.textContent=selected.length
   ? 'Selected: ' + selected.map(f=>f.name).join(', ') + (uncertain ? '. Review the attachments already on the ticket before retrying.' : '.')
   : '';
 }
 input.addEventListener('change',()=>{
  if(input.files.length){selected=[...input.files];uncertain=false;}
  input.value='';paint();
 });
 paint();
 return {el:wrap,has:()=>selected.length>0, draft:()=>({ files:[...selected],uncertain }),
  async upload(ticket){
   input.disabled=clear.disabled=true;
   try {
    const result=await sendTicketAttachments(selected,{
      maxBytes:MAX,isOnline:()=>navigator.onLine!==false,read:toBase64,
      write:(file,data)=>request('/api/ticket-files','POST',{ticket,name:file.name,data}),
    });
    selected=result.kept;uncertain=result.uncertain;paint();return result.failed;
   } finally {input.disabled=clear.disabled=false;}
  }};
}

/* The files on a ticket, newest last. `who` names the author labels for the viewer. */
export function fileList(files,request,who){
 const box=node('div','','ws-stack');if(!files?.length)return box;
 box.append(node('h3','Attachments'));
 for(const f of files){
  const row=node('div','','n-in ws-stat');
  row.append(node('strong',f.name),node('small',(f.author==='admin'?who.admin:who.user)+' · '+size(f.size)+' · '+when(f.created_at)));
  const get=async()=>{const d=await request('/api/ticket-files?id='+encodeURIComponent(f.id),'GET');const bytes=Uint8Array.from(atob(d.data),c=>c.charCodeAt(0));return {d,url:URL.createObjectURL(new Blob([bytes],{type:d.type}))};};
  const actions=node('div','','btn-row');
  if(f.mime.startsWith('image/')||f.mime==='application/pdf')actions.append(button('View',async()=>{const {url}=await get().catch(()=>({}));if(url)window.open(url,'_blank','noopener');}));
  actions.append(button('Download',async()=>{const {d,url}=await get().catch(()=>({}));if(!url)return;const a=node('a');a.href=url;a.download=d.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),4000);}));
  row.append(actions);box.append(row);
 }
 return box;
}
