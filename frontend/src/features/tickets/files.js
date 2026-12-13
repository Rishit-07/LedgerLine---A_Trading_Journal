import {createUploadStamp,uploadFileProblem} from '../../components/upload-stamp.js';
import { sendTicketAttachments } from './attachment-recovery.js';
import {node,button} from '../../pages/workspace-ui.js';

const MAX=3*1024*1024,KINDS='.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,image/*,application/pdf,text/plain';
const POLICY='.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain';
const RULES='Use PNG, JPEG, GIF, WebP, PDF or TXT up to 3 MB each.';
const size=n=>n<1024*1024?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
const when=v=>new Date(v).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});
const toBase64=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]||'');r.onerror=()=>reject(new Error('Could not read '+file.name+'.'));r.readAsDataURL(file);});

/* A chooser keeps interrupted attachments in memory independently of the native input. */
export function filePicker(request, initial = {}) {
 const wrap=node('div','','ws-stack'),input=node('input');input.type='file';input.multiple=true;input.accept=KINDS;
 input.dataset.fileStampManaged='';
 const stamp=createUploadStamp({compact:true});
 const label=node('label','','ws-stack');label.append(node('span','Attach images, a PDF or a text file (optional, up to 3 MB each)'),input);
 const note=node('small');note.setAttribute('role','status');
 let selected = [...(initial.files ?? [])], uncertain = initial.uncertain === true;
 const clear=button('Remove selected attachments',()=>{selected=[];uncertain=false;stamp.clear();paint();});
 wrap.append(label,stamp.root,note,clear);
 const selectionLabel=files=>files.length===1?files[0]:`${files.length} attachments`;
 const showSelection=()=>stamp.show({phase:'accepted',file:selectionLabel(selected),title:selected.length===1?'Attachment accepted':'Attachments accepted',detail:uncertain?'Check the ticket before retrying.':'Ready to add to the ticket.'});
 function paint(){
  clear.hidden=!selected.length;
  note.textContent=selected.length
   ? 'Selected: ' + selected.map(f=>f.name).join(', ') + (uncertain ? '. Review the attachments already on the ticket before retrying.' : '.')
   : '';
 }
 input.addEventListener('file-picker-rejected',({detail})=>{
  stamp.show({phase:'rejected',file:detail?.file,title:'Attachment rejected',detail:detail?.reason,rules:RULES});
 });
 input.addEventListener('change',()=>{
  const files=[...input.files];
  input.value='';
  if(!files.length)return;
  const problems=files.map(file=>[file,uploadFileProblem(file,{accept:POLICY,maxBytes:MAX})]);
  const accepted=problems.filter(([,problem])=>!problem).map(([file])=>file);
  const rejected=problems.filter(([,problem])=>problem);
  if(accepted.length){selected=accepted;uncertain=false;}
  if(rejected.length){
   const [file,detail]=rejected[0];
   stamp.show({phase:'rejected',file,title:rejected.length===1?'Attachment rejected':`${rejected.length} attachments rejected`,detail,rules:RULES});
  }else if(selected.length)showSelection();
  paint();
 });
 if(selected.length)showSelection();
 paint();
 return {el:wrap,has:()=>selected.length>0, draft:()=>({ files:[...selected],uncertain }),
  async upload(ticket){
   input.disabled=clear.disabled=true;
   try {
    const picked=selected.slice();
    if(picked.length&&navigator.onLine!==false)stamp.show({phase:'uploading',file:selectionLabel(picked),title:'Attaching files…'});
    const result=await sendTicketAttachments(picked,{
      maxBytes:MAX,isOnline:()=>navigator.onLine!==false,read:toBase64,
      write:(file,data)=>request('/api/ticket-files','POST',{ticket,name:file.name,data}),
    });
    selected=result.kept;uncertain=result.uncertain;paint();
    if(picked.length&&!result.failed.length)stamp.show({phase:'uploaded',file:selectionLabel(picked),title:picked.length===1?'Attachment added':'Attachments added'});
    else if(selected.length)showSelection();
    else if(result.failed.length)stamp.show({phase:'rejected',file:selectionLabel(picked),title:'Some attachments couldn’t be added',detail:result.failed[0],rules:RULES});
    return result.failed;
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
