import {mentorCameraMessage} from './camera-message.js';
import {fields,steps,mentorEvidenceProblem,mentorFieldApplies,sectionError,termsVersion} from '../../../../src/config/mentor-form.js';
import {node,button as workspaceButton} from '../../pages/workspace-ui.js';
import {mentorDecisionCard} from './mentor-decision-card.js';
import {nudgeMentorDecision} from './mentor-decision-nudge.js';
import {setRequired,requireAny} from '../../controls.js';
import {createFileUpload} from '../../components/file-upload.js';
import {createUploadStamp,describeUploadRules,uploadFileProblem} from '../../components/upload-stamp.js';
import '../../components/billing-ready.css';
import '../../pages/onboarding.css';
import './application.css';
const path='/api/mentor-verification';
function field2(text,control){const l=node('label');l.append(node('span',text+' '),control);return l;}
const actionIcons={
 'Reapply with changes':'edit','Open camera':'camera','Take photo':'camera','Take live photo':'camera',
 'Cancel camera':'close','Remove photo':'trash','Remove':'trash','Back':'back','Save and continue':'check',
 'Submit for review':'send','Withdraw and delete application':'trash','Back to Mentorship':'back',
 'Browse Spaces':'compass','Terms and conditions':'file','Verify with our provider':'next',
};
function actionIcon(el,label){el.dataset.buttonIcon=actionIcons[label];return el;}
function button(label,callback){return actionIcon(workspaceButton(label,callback),label);}
function link(label,href){const a=actionIcon(node('a',label,'btn btn-secondary'),label);a.href=href;return a;}
export const application={title:'Verify you teach',description:'Apply for human review before unlocking your mentor plan.',endpoint:path,content:'<section class="mentor-application"></section>',bind(page,{data,request,signal}){
 const root=page.querySelector('.mentor-application');let step=data.step??0,stream,photo=data.photo,editing=false,epoch=0,savedLivePhoto=null,savingLivePhoto=false;
 const url=new URL(location.href), retryFromNotice=url.searchParams.get('retry')==='1';
 if(retryFromNotice){
  url.searchParams.delete('retry');
  history.replaceState(history.state,'',url);
  if(['rejected','needs_info'].includes(data.status)&&!(Date.parse(data.retry_at)>Date.now())){editing=true;step=0;}
 }
 const retry=()=>{editing=true;step=0;draw(1);};
 function stop(){epoch++;stream?.getTracks().forEach(t=>t.stop());stream=null;}
 if(signal?.aborted)return;
 window.addEventListener('pagehide',stop,{once:true,signal});
 signal?.addEventListener('abort',stop,{once:true});
 async function startCamera(video, capture, status, required) {
  stop();
  const ticket=epoch;
  video.srcObject=null;video.hidden=capture.hidden=true;
  status.textContent='';
  try {
   const camera=await navigator.mediaDevices?.getUserMedia?.({video:{facingMode:'user'},audio:false});
   if(!camera)throw new TypeError('Camera unavailable');
   if(epoch!==ticket||!video.isConnected){camera.getTracks().forEach(track=>track.stop());return;}
   stream=camera;
   video.srcObject=camera;video.hidden=false;await video.play();
   if(epoch!==ticket||!video.isConnected)return;
   capture.hidden=false;
  } catch(error) {
   if(epoch!==ticket||!video.isConnected)return;
   stop();video.srcObject=null;video.hidden=capture.hidden=true;
   status.textContent=mentorCameraMessage(error,required);
  }
 }
 function draw(direction=0){
  stop();root.replaceChildren();const status=node('p');status.setAttribute('role','status');
  const retryDate=data.retry_at?new Date(data.retry_at):null;
  const cooling=Boolean(retryDate && retryDate.getTime()>Date.now());
  const showStatus=!editing&&(cooling||['pending','needs_info','rejected','approved','revoked'].includes(data.status));
  root.classList.toggle('mentor-status-card',showStatus);
  root.classList.toggle('mentor-status-pending',showStatus&&data.status==='pending');
  const decisionStatus=showStatus&&['approved','rejected','needs_info'].includes(data.status);
  root.classList.toggle('mentor-decision-inline',decisionStatus);
  if(decisionStatus)root.append(mentorDecisionCard(data,{onRetry:retry}));
  else if(showStatus){
   if(data.status==='pending'){
     const tick=node('span','','mentor-review-tick');
     tick.setAttribute('aria-hidden','true');
     tick.innerHTML='<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
     root.append(tick);
   }
   const heading=node('h2',({pending:'Submitted for review',revoked:'Verification revoked'})[data.status]??'Verification cooldown');
   root.append(heading);
   if(direction){heading.tabIndex=-1;heading.focus({preventScroll:true});}
   if(data.status==='pending')root.append(node('p','We received your application. You don’t need to submit it again. We’ll email you when the reviewer makes a decision.'));
   else if(data.reviewer_note && data.status==='revoked'){
    const note=node('div','','mentor-review-note');
    note.append(node('h3','Reviewer’s note'),node('p',data.reviewer_note));
    root.append(note);
   }
   if(cooling){
    const notice=node('p','You can apply again after ','mentor-review-cooldown');
    const date=node('time',new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(retryDate));
    date.dateTime=retryDate.toISOString();notice.append(date,'.');root.append(notice);
   }
   const actions=node('div','','mentor-outcome-actions');
   if(!cooling&&data.status==='revoked'){
    const update=button('Reapply with changes',retry);
    update.className='btn btn-primary';actions.append(update);
   }
   if(data.status==='pending'&&data.auto_verification_url){
    try{
     const url=new URL(data.auto_verification_url);
     if(url.protocol==='https:'){
      const verify=link('Verify with our provider',url.href);
      verify.className='btn btn-primary';verify.referrerPolicy='no-referrer';
      root.append(node('p','You can use our verification provider for a faster decision, or wait for manual review. The provider opens its own page.'));
      actions.append(verify);
     }
    }catch{/* Manual review is still available. */}
   }
   actions.append(link('Back to Mentorship','/mentorship'));
   actions.append(link('Browse Spaces','/spaces'));
   root.append(actions);
  }else{
   const tracker=node('ol','','onboarding-progress mentor-progress');
   tracker.setAttribute('aria-label','Verification steps');
   tracker.style.setProperty('--onboarding-progress',(100*step/(steps.length-1))+'%');
   steps.forEach((label,i)=>{
    const item=node('li');
    if(i===step)item.setAttribute('aria-current','step');
    if(i<step)item.className='is-complete';
    const number=node('span',i<step?'✓':String(i+1),i===step?'n-in':'n-out');
    number.setAttribute('aria-hidden','true');
    item.append(number,label);
    tracker.append(item);
   });
   const form=node('form','','ws-form n-out mentor-step');
   form.dataset.direction=direction<0?'back':'next';
   const head=node('header','','mentor-step-head');
   const title=node('h2',steps[step]);
   title.tabIndex=-1;
   head.append(node('small','Step '+(step+1)+' of '+steps.length),title);
   form.append(head);
   root.append(tracker,form);
   if(!step){
    head.append(node('p','Verified account · '+data.email),node('p','Reviewers can see this application. Students can see your display name, photo, topics, bio and verified badge.'));
   }
   const group=node('div','','mentor-fields');form.append(group);
   const getters={};
   for(const [key,label,type,limit] of fields[step]){
    const wrap=node(type==='multi'?'fieldset':'label');group.append(wrap);wrap.dataset.field=key;wrap.dataset.kind=type;
    if(type==='multi'){
     wrap.append(node('legend',label));
     for(const choice of limit){const l=node('label'),i=node('input');i.type='checkbox';i.value=choice;i.checked=data[key]?.includes(choice)??false;l.append(i,' '+choice);wrap.append(l);}
     getters[key]=()=>[...wrap.querySelectorAll(':checked')].map(i=>i.value);continue;
    }
    wrap.append(label);const el=node(type==='boolean'?'select':['textarea','links'].includes(type)?'textarea':'input','','n-in');wrap.append(el);
    if(type==='boolean'){for(const [v,l] of [['','Choose'],['yes','Yes'],['no','No']])el.append(new Option(l,v));el.value=data[key]==null?'':data[key]?'yes':'no';getters[key]=()=>el.value===''?null:el.value==='yes';}
    else if(type==='check'){el.type='checkbox';el.checked=!!data[key];getters[key]=()=>el.checked;}
    else{
     if(el.tagName==='INPUT')el.type=['url','number','tel'].includes(type)?type:'text';
     if(['text','tel','textarea','url'].includes(type))el.maxLength=limit;
     if(type==='links')el.placeholder='One link per line';if(type==='list')el.placeholder='Languages, separated by commas';
     el.value=Array.isArray(data[key])?data[key].join(type==='links'?'\n':', '):data[key]??'';
     getters[key]=()=>type==='number'?(el.value===''?null:Number(el.value)):['links','list'].includes(type)?el.value.split(type==='links'?/\s+/:/,/).map(x=>x.trim()).filter(Boolean):el.value.trim();
    }

   }
   // Required fields match sectionError(): each one is marked, glows red when empty and blocks Save and continue.
   const control=key=>form.querySelector('[data-field='+key+'] :is(input,textarea,select)');
   const need=(key,message,min)=>{const el=control(key);if(!el)return;el.dataset.requiredMessage=message;if(min)el.minLength=min;};
   const anyOf=(key,message)=>{const wrap=form.querySelector('[data-field='+key+']');if(wrap)requireAny(wrap,message);};
   if(step===0){
    need('full_name','Add your full name before saving');
    need('display_name','Add the name students will see');
    need('phone','Add your phone number');
    need('country','Add your country');
    need('city','Add your city');
   }
   if(step===1){
    anyOf('topics','Choose at least one topic');
    anyOf('markets','Choose at least one market');
    anyOf('levels','Choose at least one student level');
    need('languages','Add the languages you teach');
    need('bio','Describe your trading and teaching experience',50);
    need('other_topic','Name your other topic');
   }
   if(step===2){
    need('evidence_links','Add at least one link to your teaching');
    need('sample_link','Add a sample lesson or syllabus link');
    need('certifications','Add your certifications');
    need('past_students_self_reported','Add your number of past students');
   }
   if(step===3){
    need('sebi_registered','Choose Yes or No');
    need('education_only_ack','Confirm you will teach education only');
    need('sebi_reg_number','Add your registration number');
    need('sebi_verify_url','Add the link where your registration can be verified');
   }
   if(step===4){
    for(const box of form.querySelectorAll('[data-field=promises] input')){
     box.dataset.requiredMessage='Accept this promise to submit';
     setRequired(box,true);
    }
   }

   /* Conditional fields participate in browser validation only while applicable. */
   const syncFields=()=>{
    const answers={topics:getters.topics?.(),sebi_registered:getters.sebi_registered?.()};
    for(const wrap of group.children){
     const applies=mentorFieldApplies(wrap.dataset.field,answers);
     wrap.hidden=!applies;
     for(const input of wrap.querySelectorAll('input,select,textarea')){
      input.disabled=!applies;
      if(wrap.dataset.kind!=='multi')setRequired(input,applies);
     }
    }
   };
   form.addEventListener('change',syncFields);
   syncFields();
   if(!step){
    const preview=node('img','','mentor-photo');preview.alt='Your profile photo';preview.hidden=!photo;if(photo)preview.src='data:image/jpeg;base64,'+photo;
    const video=node('video','','mentor-photo');video.muted=true;video.playsInline=true;video.hidden=true;
    const store=source=>{const canvas=document.createElement('canvas'),w=source.videoWidth||source.naturalWidth,h=source.videoHeight||source.naturalHeight;if(!w||!h)throw Error('Wait for the camera image.');const scale=Math.min(1,720/Math.max(w,h));canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);preview.src=canvas.toDataURL('image/jpeg',.84);photo=preview.src.split(',')[1];preview.hidden=false;};
    const capture=button('Take photo',()=>{try{store(video);stop();video.hidden=capture.hidden=true;}catch(e){status.textContent=e.message;}});capture.hidden=true;
    const start=button('Open camera',()=>startCamera(video,capture,status,false));
    const accept='image/jpeg,image/png,image/webp',maxSize=5*1024*1024;
    const file=node('input');file.type='file';file.accept=accept;
    const photos=node('div','','mentor-photo-section');
    const photoActions=node('div','','ws-actions');
    let photoAttempt=0;
    const uploader=createFileUpload({input:file,label:'Profile photo (required)',accept,maxSize,maxFiles:1,onFilesChange:files=>{
     const ticket=++photoAttempt,blob=files[0];if(!blob)return;
     const url=URL.createObjectURL(blob);
     void (async()=>{
      try{const im=new Image();im.src=url;await im.decode();if(ticket===photoAttempt&&photos.isConnected)store(im);}
      catch{if(ticket===photoAttempt&&photos.isConnected)uploader.setFeedback({phase:'rejected',file:blob,detail:'Unable to read that photo. Choose another image.',rules:describeUploadRules(accept,maxSize)});}
      finally{URL.revokeObjectURL(url);}
     })();
    }});
    form.append(photos);photos.append(uploader.root,preview,video,photoActions);photoActions.append(start,capture,button('Remove photo',()=>{stop();uploader.clear();video.hidden=capture.hidden=true;photo=null;preview.hidden=true;preview.removeAttribute('src');}));
   }
   if(step===2){
    // Proof for the human reviewer: a photo taken with the camera right now, and up to 3 document images. Each saves as soon as it is added.
    const box=node('div','','mentor-photo-section mentor-live-photo'),shown=node('p','','mentor-photo-status');
    shown.setAttribute('role','status');
    const tips=node('ul','','mentor-photo-tips');
    for(const tip of ['Face a light source. Avoid a bright window behind you.','Hold the camera at eye level and center your whole face.','Take off sunglasses or anything covering your face. Keep still so the photo is sharp.'])tips.append(node('li',tip));
    const preview=node('img','','mentor-photo');preview.alt='Your saved verification photo';preview.hidden=true;
    const live=node('video','','mentor-photo');live.muted=true;live.playsInline=true;live.hidden=true;
    live.setAttribute('aria-label','Live camera preview');
    const actions=node('div','','mentor-photo-actions');
    let opening=false,previewUnavailable=false,cameraAttempt=0;
    const showPreview=()=>{
     if(savedLivePhoto && /^\/9j\/[A-Za-z0-9+/=]+$/.test(savedLivePhoto))preview.src='data:image/jpeg;base64,'+savedLivePhoto;
     else preview.removeAttribute('src');
     preview.hidden=!preview.hasAttribute('src')||!live.hidden;
    };
    const paintLive=(message='')=>{
     const cameraLabel=data.live_photo?'Retake photo':'Open camera';
     if(openCam.textContent!==cameraLabel)openCam.textContent=cameraLabel;
     openCam.hidden=opening||!live.hidden;
     openCam.disabled=savingLivePhoto;
     cancel.hidden=!opening&&live.hidden;
     showPreview();
     shown.textContent=message||(data.live_photo
      ? (previewUnavailable?'Photo saved. The preview couldn’t load. You can still continue or retake it.':'Live photo saved for review.')
      : 'No live photo yet.');
    };
    const closeCamera=()=>{
     opening=false;cameraAttempt++;stop();live.srcObject=null;live.hidden=shoot.hidden=true;paintLive();
    };
    const shoot=button('Take live photo',async()=>{
     if(savingLivePhoto)return;
     if(!live.videoWidth||!live.videoHeight){shown.textContent='Wait for the camera image.';return;}
     let captured;
     try{
      const canvas=document.createElement('canvas'),scale=Math.min(1,720/Math.max(live.videoWidth,live.videoHeight));
      canvas.width=Math.max(1,Math.round(live.videoWidth*scale));canvas.height=Math.max(1,Math.round(live.videoHeight*scale));
      canvas.getContext('2d').drawImage(live,0,0,canvas.width,canvas.height);
      captured=canvas.toDataURL('image/jpeg',.84).split(',')[1];
      if(!captured)throw Error();
     }catch{shown.textContent='Couldn’t capture that photo. Try again.';return;}
     savingLivePhoto=true;closeCamera();paintLive('Saving your photo…');
     let message='';
     try{
      await request(path,'POST',{action:'live_photo',photo:captured});
      data.live_photo=true;savedLivePhoto=captured;previewUnavailable=false;
     }catch{message='Couldn’t confirm the new photo was saved. Retake it to try again.';}
     finally{
      savingLivePhoto=false;
      if(box.isConnected){paintLive(message);openCam.focus({preventScroll:true});}
     }
    });shoot.hidden=true;shoot.className='btn btn-primary';
    const openCam=button('Open camera',async()=>{
     const attempt=++cameraAttempt;
     opening=true;paintLive('Opening camera…');
     await startCamera(live,shoot,shown,true);
     if(!box.isConnected||attempt!==cameraAttempt||signal?.aborted)return;
     opening=false;
     const message=shown.textContent;
     paintLive(live.hidden?message:'Center your face, then take the photo.');
     (live.hidden?openCam:shoot).focus({preventScroll:true});
    });openCam.className='btn mentor-camera-open';
    const cancel=button('Cancel camera',()=>{closeCamera();openCam.focus({preventScroll:true});});
    cancel.className='btn btn-secondary';
    preview.addEventListener('error',()=>{
     savedLivePhoto=null;previewUnavailable=true;paintLive();
    });
    actions.append(openCam,shoot,cancel);
    const tipsTitle=node('p');tipsTitle.append(node('strong','For a clear photo'));
    const guidance=node('div','','mentor-photo-guidance');guidance.append(tipsTitle,tips);
    box.append(node('h3','Live verification photo (required)'),node('p','Take this with your camera. A LedgerLine reviewer compares it with your documents. This is not a face scan, and you can’t upload a gallery photo here.'),guidance,preview,live,shown,actions);
    paintLive();
    if(data.live_photo&&!savedLivePhoto){
     void request(path+'?preview=live-photo','GET').then(result=>{
      if(!box.isConnected||savedLivePhoto)return;
      savedLivePhoto=result.live_photo_preview;previewUnavailable=!savedLivePhoto;
      if(!opening&&live.hidden&&!savingLivePhoto)paintLive();
     }).catch(()=>{
      if(!box.isConnected||savedLivePhoto)return;
      previewUnavailable=true;
      if(!opening&&live.hidden&&!savingLivePhoto)paintLive();
     });
    }
    const list=node('div','','mentor-documents'),kind=node('select','','n-in'),label=node('input','','n-in'),pick=node('input');
    for(const [v,l] of [['id','Photo ID (required)'],['certificate','Teaching proof (required)'],['other','Additional document (optional)']])kind.append(new Option(l,v));
    label.maxLength=80;label.placeholder='Short label, for example “Course certificate”';label.setAttribute('aria-label','Document label');
    const documentAccept='image/jpeg,image/png,image/webp',documentMax=8*1024*1024;
    const docStamp=createUploadStamp({compact:true}),docRules=describeUploadRules(documentAccept,documentMax);
    pick.type='file';pick.accept=documentAccept;pick.setAttribute('aria-label','Document image');
    pick.dataset.fileStampManaged='';pick.dataset.uploadMaxBytes=String(documentMax);
    pick.addEventListener('file-picker-rejected',({detail})=>docStamp.show({phase:'rejected',file:detail.file,detail:detail.reason,rules:docRules}));
    const paintDocs=()=>{list.replaceChildren();for(const d of data.documents??[]){const row=node('p',({certificate:'Teaching proof',id:'Photo ID',other:'Additional document'})[d.kind]+(d.label?' · '+d.label:'')+' ');row.append(button('Remove',async()=>{try{const r=await request(path,'POST',{action:'remove_document',id:d.id});data.documents=r.documents;paintDocs();}catch(e){status.textContent=e.message;}}));list.append(row);}pick.disabled=(data.documents??[]).length>=3;};
    pick.onchange=async()=>{const file=pick.files[0];if(!file)return;
     const problem=uploadFileProblem(file,{accept:documentAccept,maxBytes:documentMax,allowEmpty:true});
     if(problem){docStamp.show({phase:'rejected',file,detail:problem,rules:docRules});pick.value='';return;}
     pick.disabled=true;
     const url=URL.createObjectURL(file);
     let sending=false;
     try{
      const img=new Image();img.src=url;await img.decode();
      const canvas=document.createElement('canvas'),scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
      canvas.width=Math.round(img.naturalWidth*scale);canvas.height=Math.round(img.naturalHeight*scale);canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      sending=true;docStamp.show({phase:'uploading',file,detail:'Uploading privately for the reviewer.'});
      const r=await request(path,'POST',{action:'add_document',kind:kind.value,label:label.value,image:canvas.toDataURL('image/jpeg',.82).split(',')[1]});
      data.documents=r.documents;label.value='';paintDocs();status.textContent='';
      docStamp.show({phase:'uploaded',file,detail:'Document saved for the reviewer.'});
     }catch(e){docStamp.show({phase:sending?'failed':'rejected',file,title:sending?'Upload not confirmed':'Unreadable image',detail:sending?e.message||'The upload couldn’t be confirmed. Check the document list before retrying.':'This image could not be read. Choose another file.',rules:docRules});}
     finally{URL.revokeObjectURL(url);pick.value='';pick.disabled=(data.documents??[]).length>=3;}};
    const docs=node('div','','mentor-photo-section');
    docs.append(node('h3','Required documents'),node('p','Upload one photo ID and one proof of teaching, such as a certificate or a course record. A third document is optional. Only LedgerLine reviewers can see these documents. Cover unrelated details while keeping your name and photo or teaching evidence visible.'),list,field2('Type',kind),field2('Label (optional)',label),field2('Image',pick),docStamp.root);
    paintDocs();
    form.append(box,docs);
   }
   if(step===4)form.append(link('Terms and conditions','/terms'),node('p','Mentor code · Teach for education only. Do not promise returns, provide trading calls, or sell signals. Version '+termsVersion));
   const actions=node('footer','','mentor-step-actions');form.append(status,actions);
   if(step)actions.append(button('Back',()=>{if(step===2&&savingLivePhoto){status.textContent='Wait for your photo to finish saving.';return;}Object.assign(data,Object.fromEntries(Object.entries(getters).map(([k,get])=>[k,get()])));step--;draw(-1);}));
   const nextLabel=step===4?'Submit for review':'Save and continue';
   const next=actionIcon(node('button',nextLabel,'btn btn-primary'),nextLabel);
   next.type='submit';actions.append(next);
   form.onsubmit=async e=>{e.preventDefault();if(step===2&&savingLivePhoto){status.textContent='Wait for your photo to finish saving.';return;}const values=Object.fromEntries(Object.entries(getters).map(([k,get])=>[k,get()]));if(step===3){if(values.sebi_registered)values.education_only_ack=false;else values.sebi_reg_number=values.sebi_verify_url='';}const problem=sectionError(values,step)||(!step&&!photo?'Take or upload a profile photo.':'')||((step===2||step===4)?mentorEvidenceProblem({...data,photo}):'');if(problem){status.textContent=problem;return;}const last=step===4;next.disabled=true;for(const control of actions.children)control.disabled=true;
    try{const result=await request(path,'POST',{action:last?'submit':'save',step,values,...(!step?{photo:photo??null}:{})});Object.assign(data,values);if(last){data.status='pending';data.reviewer_note='';data.retry_at=null;data.auto_verification_url=result?.auto_verification_url??null;editing=false;}else step++;draw(1);}
    catch(e){status.textContent=e.message;for(const control of actions.children)control.disabled=false;}
   };
   if(direction) {title.focus({preventScroll:true});tracker.scrollIntoView({block:'nearest',behavior:'instant'});}
  }
  if(data.status!=='pending'&&(data.status!=='draft'||data.id)){
   const tools=node('div','','mentor-application-tools'), error=node('p','','mentor-withdraw-error');
   error.setAttribute('role','status');
   const withdraw=button('Withdraw and delete application',async()=>{
    if(!confirm('Delete your verification data and revoke mentor access?'))return;
    withdraw.disabled=true;error.textContent='';
    try{await request(path,'POST',{action:'withdraw'});location.assign('/spaces');}
    catch(e){error.textContent=e.message;withdraw.disabled=false;}
   });
   withdraw.className='btn btn-danger';tools.append(withdraw,error);root.prepend(tools);
  }
  if(!status.isConnected)root.append(status);
 }
 draw();
 if(!editing&&['approved','rejected','needs_info'].includes(data.status))nudgeMentorDecision(page,{request,signal,onRetry:retry});
}};

