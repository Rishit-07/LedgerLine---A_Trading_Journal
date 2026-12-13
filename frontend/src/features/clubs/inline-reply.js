import { createUploadStamp, uploadFileProblem } from '../../components/upload-stamp.js';
import { node, button } from '../../pages/workspace-ui.js';
import { encodeUpload, fileProblem, uploadAccept } from './media.js';

export function inlineReply({parentName, maxLength, canAttach, cancel, publish, done, initialBody=null}){
  const editing=initialBody!==null;
  const form=node('form','','n-in general-reply-form inline-discussion-form');
  const label=node('label',editing?'Edit your reply':parentName?'Replying to '+parentName:'Your reply');
  const field=node('textarea');
  field.name='body';field.required=true;field.maxLength=maxLength;field.rows=3;field.placeholder='Add your perspective…';
  field.dataset.generalReplyBody='';
  if(editing)field.value=initialBody;
  label.append(field);
  const tools=node('div','','inline-discussion-tools');
  const status=node('p','','general-inline-status');status.setAttribute('role','status');
  let file=null,kind=null;
  const stamp=canAttach?createUploadStamp({compact:true}):null;
  const inputs=[];
  if(canAttach){
    const chosen=node('div','','inline-file-selection');chosen.hidden=true;
    const fileName=node('span');
    const remove=button('Remove attachment',()=>{
      file=kind=null;chosen.hidden=true;inputs.forEach(input=>input.value='');status.textContent='';stamp.clear();
      tools.querySelector('button').focus();
    });
    chosen.append(fileName,remove);
    for(const [type,title] of [['photo','Add image'],['document','Add PDF']]){
      const pick=node('input');pick.type='file';pick.accept=uploadAccept(type);pick.hidden=true;inputs.push(pick);
      const choose=button(title,()=>pick.click());
      pick.onchange=()=>{
        const next=pick.files[0];pick.value='';
        if(!next)return;
        const problem=fileProblem(next,type);
        status.textContent='';
        if(problem){
          const maxBytes=(type==='document'?3:2)*1024*1024;
          const detail=uploadFileProblem(next,{accept:uploadAccept(type),maxBytes})||problem;
          stamp.show({phase:'rejected',file:next,title:'Attachment rejected',detail,rules:problem});
        }else{
          file=next;kind=type;fileName.textContent=file.name;chosen.hidden=false;
          stamp.show({phase:'accepted',file,title:'Attachment accepted',detail:'Ready to post with your reply.'});
        }
      };
      tools.append(choose,pick);
    }
    form.append(label,tools,stamp.root,chosen);
  }else form.append(label,tools);
  const dismiss=button('Cancel',cancel);
  const send=node('button',editing?'Save changes':'Post reply','btn btn-primary');send.type='submit';
  tools.append(dismiss,send);form.append(status);
  form.onsubmit=async event=>{
    event.preventDefault();
    if(send.disabled)return;
    const body=field.value.trim();
    if(!body){status.textContent=editing?'Enter text before saving.':'Write a reply before posting.';field.focus();return;}
    field.readOnly=true;Array.from(form.querySelectorAll('button')).forEach(control=>control.disabled=true);
    status.textContent=editing?'Saving reply…':'Posting reply…';
    try{
      const attachment=file?{mediaKind:kind,media:await encodeUpload(file,kind),...(kind==='document'?{fileName:file.name}:{})}:{};
      if(file)stamp.show({phase:'uploading',file,title:'Posting attachment…'});
      await publish({body,...attachment});
      if(file)stamp.show({phase:'uploaded',file,title:'Attachment posted'});
    }catch(error){
      if(file)stamp.show({phase:'accepted',file,title:'Attachment retained',detail:'Posting wasn’t confirmed. Your attachment is still selected.'});
      status.textContent=error?.message||(editing?'Couldn’t save the reply. Try again.':'Couldn’t post that reply. Try again.');
      return;
    }finally{
      field.readOnly=false;Array.from(form.querySelectorAll('button')).forEach(control=>control.disabled=false);
    }
    done();
  };
  return form;
}


const editWindow=15*60*1000;
export function replyEditControl({reply,slot,maxLength,publish,done,announce,makeButton=button}){
  const deadline=Date.parse(reply.createdAt)+editWindow;
  if(!(deadline>Date.now()))return null;
  const control=makeButton('Edit reply',()=>{
    if(!(deadline>Date.now())){
      control.hidden=true;announce('The 15-minute editing window has closed.');return;
    }
    if(!slot.firstElementChild){
      const form=inlineReply({initialBody:reply.body,maxLength,canAttach:false,
        cancel:()=>{form.remove();control.setAttribute('aria-expanded','false');control.focus();},
        publish:async payload=>{
          if(!(deadline>Date.now()))throw Error('The 15-minute editing window has closed.');
          return publish(payload.body);
        },
        done:()=>{form.remove();control.setAttribute('aria-expanded','false');done();}
      });
      slot.append(form);
    }
    control.setAttribute('aria-expanded','true');slot.firstElementChild.elements.body.focus();
  });
  control.setAttribute('aria-expanded','false');
  // Do not retain an old card until its deadline when the feed is redrawn.
  if(typeof WeakRef==='function'){
    const weak=new WeakRef(control);
    setTimeout(()=>{const item=weak.deref();if(item)item.hidden=true;},Math.max(0,deadline-Date.now())+10);
  }
  return control;
}
