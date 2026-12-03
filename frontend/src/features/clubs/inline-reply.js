import { node, button } from '../../pages/workspace-ui.js';
import { encodeUpload, fileProblem, uploadAccept } from './media.js';

export function inlineReply({parentName, maxLength, canAttach, cancel, publish, done}){
  const form=node('form','','n-in general-reply-form inline-discussion-form');
  const label=node('label',parentName?'Replying to '+parentName:'Your reply');
  const field=node('textarea');
  field.name='body';field.required=true;field.maxLength=maxLength;field.rows=3;field.placeholder='Add your perspective…';
  field.dataset.generalReplyBody='';
  label.append(field);
  const tools=node('div','','inline-discussion-tools');
  const status=node('p','','general-inline-status');status.setAttribute('role','status');
  let file=null,kind=null;
  const inputs=[];
  if(canAttach){
    const chosen=node('div','','inline-file-selection');chosen.hidden=true;
    const fileName=node('span');
    const remove=button('Remove attachment',()=>{
      file=kind=null;chosen.hidden=true;inputs.forEach(input=>input.value='');status.textContent='';
      tools.querySelector('button').focus();
    });
    chosen.append(fileName,remove);
    for(const [type,title] of [['photo','Add image'],['document','Add PDF']]){
      const pick=node('input');pick.type='file';pick.accept=uploadAccept(type);pick.hidden=true;inputs.push(pick);
      const choose=button(title,()=>pick.click());
      pick.onchange=()=>{
        const next=pick.files[0];pick.value='';
        if(!next)return;
        const problem=fileProblem(next,type);status.textContent=problem;
        if(!problem){file=next;kind=type;fileName.textContent=file.name;chosen.hidden=false;}
      };
      tools.append(choose,pick);
    }
    form.append(label,tools,chosen);
  }else form.append(label,tools);
  const dismiss=button('Cancel',cancel);
  const send=node('button','Post reply','btn btn-primary');send.type='submit';
  tools.append(dismiss,send);form.append(status);
  form.onsubmit=async event=>{
    event.preventDefault();
    if(send.disabled)return;
    const body=field.value.trim();
    if(!body){status.textContent='Write a reply before posting.';field.focus();return;}
    field.readOnly=true;Array.from(form.querySelectorAll('button')).forEach(control=>control.disabled=true);
    status.textContent='Posting reply…';
    try{
      const attachment=file?{mediaKind:kind,media:await encodeUpload(file,kind),...(kind==='document'?{fileName:file.name}:{})}:{};
      await publish({body,...attachment});
    }catch(error){
      status.textContent=error?.message||'Couldn’t post that reply. Try again.';
      return;
    }finally{
      field.readOnly=false;Array.from(form.querySelectorAll('button')).forEach(control=>control.disabled=false);
    }
    done();
  };
  return form;
}
