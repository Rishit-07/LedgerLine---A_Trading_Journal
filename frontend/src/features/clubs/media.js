import {node,button} from '../../pages/workspace-ui.js';
import {createUploadStamp,describeUploadRules,uploadFileProblem} from '../../components/upload-stamp.js';

const previewStamps = new WeakMap();

const photoTypes=['image/jpeg','image/png','image/webp'];
const videoTypes=['video/mp4','video/webm'];
const documentTypes=['application/pdf'];
const typesFor=kind=>kind==='video'?videoTypes:kind==='document'?documentTypes:photoTypes;
const bytesFor=kind=>(kind==='clubImage'?.5:kind==='video'||kind==='document'?3:2)*1024*1024;
export const uploadAccept=kind=>typesFor(kind).join(',');
const hintFor=kind=>kind==='clubImage'?'Choose a JPEG, PNG or WebP up to 512 KB.':kind==='video'?'Choose an MP4 or WebM under 3 MB.':kind==='document'?'Choose a PDF under 3 MB.':'Choose a JPEG, PNG or WebP under 2 MB.';

export function fileProblem(file,kind){
  if(!file||!typesFor(kind).includes(file.type)||!file.size||file.size>bytesFor(kind))return hintFor(kind);
  return '';
}

export async function encodeUpload(file,kind){
  const problem=fileProblem(file,kind);if(problem)throw Error(problem);
  const bytes=new Uint8Array(await file.arrayBuffer());let binary='';
  for(let at=0;at<bytes.length;at+=32768)binary+=String.fromCharCode(...bytes.subarray(at,at+32768));
  return btoa(binary);
}

function mediaElement(kind,url,alt){
  const tag=node(kind==='video'?'video':'img');
  if(kind==='video'){tag.controls=true;tag.preload='metadata';tag.playsInline=true;tag.setAttribute('aria-label',alt);}
  else {tag.alt=alt;tag.decoding='async';}
  tag.src=url;return tag;
}

// Local adaptations of Origin UI's dialog preview/removal and ReUI's cover-upload pattern.
export function filePreview(input,preview,status,kind,alt){
  let previous='';
  let stamp=previewStamps.get(status);
  if(!stamp){stamp=createUploadStamp({compact:true});previewStamps.set(status,stamp);status.after(stamp.root);}
  const rules=describeUploadRules(uploadAccept(kind),bytesFor(kind));
  const clear=()=>{if(previous)URL.revokeObjectURL(previous);previous='';preview.replaceChildren();stamp.clear();};
  const paint=()=>{
    clear();input.setCustomValidity('');status.textContent='';
    const file=input.files[0];if(!file)return;
    const problem=fileProblem(file,kind);
    if(problem){
      input.setCustomValidity(problem);
      stamp.show({phase:'rejected',file,detail:uploadFileProblem(file,{accept:uploadAccept(kind),maxBytes:bytesFor(kind)})||problem,rules});
      return;
    }
    stamp.show({phase:'accepted',file,detail:'Ready to attach. Not uploaded yet.'});
    if(kind==='document')return;
    previous=URL.createObjectURL(file);preview.append(mediaElement(kind,previous,alt));
  };
  input.accept=uploadAccept(kind);
  input.dataset.fileStampManaged='';
  input.dataset.uploadMaxBytes=String(bytesFor(kind));
  input.addEventListener('file-picker-rejected',({detail})=>stamp.show({phase:'rejected',file:detail.file,detail:detail.reason,rules}));
  input.addEventListener('change',paint);
  input.form?.addEventListener('reset',()=>queueMicrotask(paint));
  return {clear,paint};
}

function checkedSource(result,kind){
  const data=typeof result?.data==='string'?result.data.replace(/\s+/g,''):null;
  if(!typesFor(kind).includes(result?.type)||typeof data!=='string'||!data.length||data.length>Math.ceil(bytesFor(kind)/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))throw Error('The attachment is unavailable.');
  return `data:${result.type};base64,${data}`;
}

export function showClubImage(container,result){
  container.replaceChildren(mediaElement('photo',checkedSource(result,'clubImage'),''));
}

export function showCover(container,result){
  container.replaceChildren(mediaElement('photo',checkedSource(result,'photo'),''));
}

export function attachment(request,t){
  const kind=t.format==='video'?'video':'photo';
  const wrapper=node('div','','club-attachment');
  const status=node('p','','club-dialog-message');status.setAttribute('role','status');
  const open=button(kind==='video'?'Load video':'Show photo',async()=>{
    open.disabled=true;status.textContent='Loading attachment…';
    try{
      const payload=await request('/api/clubs?'+new URLSearchParams({media:t.id,id:t.groupId}),'GET');
      const item=mediaElement(kind,checkedSource(payload,kind),kind==='video'?'Club post video':'Photo attached to this club post');
      wrapper.replaceChildren(item,status);status.textContent='';
      if(kind==='video')item.focus();
      else {item.tabIndex=-1;item.focus();}
    }catch{status.textContent='Could not load the attachment. Try again.';open.disabled=false;}
  });
  wrapper.append(open,status);return wrapper;
}

export function renderReplyAttachment(item,load){
  const documentFile=item.mediaType==='application/pdf';
  const kind=documentFile?'document':'photo';
  const name=(item.fileName||'document.pdf').replace(/[^\w .()+-]/g,'')||'document.pdf';
  const wrapper=node('div','','general-attachment');
  const status=node('p','','general-inline-status');status.setAttribute('role','status');
  const open=button(documentFile?'Download '+name:'Show image',async()=>{
    open.disabled=true;status.textContent='Loading attachment…';
    try{
      const payload=await load(),src=checkedSource(payload,kind);
      if(!wrapper.isConnected)return;
      if(documentFile){
        const bytes=Uint8Array.from(atob(src.split(',')[1]),ch=>ch.charCodeAt(0));
        const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
        const link=node('a');link.href=url;link.download=name;
        document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
        status.textContent='Download started.';open.disabled=false;
      }else{
        const image=mediaElement(kind,src,'Image attached to this reply');
        image.tabIndex=-1;wrapper.replaceChildren(image);image.focus();
      }
    }catch{
      status.textContent='Could not load the attachment. Try again.';open.disabled=false;
    }
  });
  open.classList.add('general-feed-action');wrapper.append(open,status);return wrapper;
}
