import { bindPostDraftPreview, postDraftPreviewMarkup } from './draft-preview.js';
import {communityAvatar} from '../../pages/profile-picture.js';
import {encodeUpload,filePreview} from './media.js';
import './general-composer.css';

const modeLabels={post:'Post',blog:'Blog',question:'Ask other traders'};
const headings={post:'Create a post',blog:'Write a blog',question:'Ask other traders'};
const descriptions={post:'Share one useful idea, observation or lesson.',blog:'Share a longer lesson about your process or routine.',question:'Ask a clear question and give people enough context to answer.'};
const verbs={post:'Publish post',blog:'Publish blog',question:'Ask community'};
const topics=['General','Trading process','Risk management','Journaling','Mindset','Tools','Markets'];
const paths={
  post:'M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6m-10 2 1-4 8-8 3 3-8 8-4 1z',
  blog:'M5 4h13a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1zm0 12h15M8 8h8m-8 4h5',
  question:'M21 11.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0zM10 9a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 3.5m0 3h.01',
  photo:'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4M15 8h.01',
  video:'M4 5h16v14H4zM10 9l5 3-5 3z',
  document:'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6m-6 3h6',
};
const icon=key=>`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
const tabsMarkup=Object.keys(modeLabels).map(mode=>`<button class="btn btn-secondary" type="button" role="tab" id="community-compose-tab-${mode}" aria-controls="community-compose-${mode}" aria-selected="false" tabindex="-1" data-gc-mode="${mode}">${icon(mode)}${modeLabels[mode]}</button>`).join('');
const footer=mode=>`<footer class="gc-footer"><p class="gc-audience">Visible to signed-in LedgerLine members.</p><div class="gc-form-actions"><button type="button" class="btn btn-secondary" data-gc-close>Cancel</button><button type="submit" class="btn btn-primary">${verbs[mode]}</button></div></footer>`;
const upload=(fileClass,label,kind)=>`<div class="gc-upload" data-gc-upload hidden><label class="${fileClass}">${icon(kind)}<span>${label}</span><input type="file" data-gc-file="${kind}"></label><div class="gc-preview" data-gc-preview></div><div class="gc-upload-caption"><p role="status" data-gc-media-status></p><button type="button" class="btn btn-ghost" data-gc-remove hidden>Remove attachment</button></div></div>`;
const tabPanel=(mode,fields)=>`<section id="community-compose-${mode}" role="tabpanel" aria-labelledby="community-compose-tab-${mode}" data-gc-panel="${mode}" hidden><form class="ws-form gc-form"><div class="gc-form-fields">${fields}${postDraftPreviewMarkup}<p class="gc-feedback" data-gc-feedback role="status"></p></div>${footer(mode)}</form></section>`;

export const communityComposerStrip=`<section class="n-out ws-card gc-strip" data-gc-strip aria-labelledby="gc-strip-title">
  <h2 id="gc-strip-title" class="sr-only">Contribute to the community</h2>
  <div class="gc-starter"><span data-gc-avatar></span><button class="btn btn-secondary" type="button" data-gc-open="post" aria-haspopup="dialog">Start a post, write a blog, or ask a question…</button></div>
  <div class="gc-shortcuts">${Object.keys(modeLabels).map(mode=>`<button class="btn btn-ghost" type="button" data-gc-open="${mode}" aria-haspopup="dialog">${icon(mode)}${modeLabels[mode]}</button>`).join('')}</div>
  <p class="gc-audience" data-gc-strip-note>Visible to signed-in LedgerLine members.</p>
</section>`;

export const communityComposerDialog=`<dialog class="gc-dialog n-out" data-gc-dialog data-motion-grow aria-labelledby="gc-dialog-title" aria-describedby="gc-dialog-description">
  <header class="gc-dialog-head"><span class="gc-dialog-emblem" data-gc-emblem>${icon('post')}</span><div><h2 id="gc-dialog-title">Create a post</h2><p id="gc-dialog-description">${descriptions.post}</p></div><button type="button" class="btn btn-secondary" data-gc-close>Close</button></header>
  <div class="gc-tabs" role="tablist" aria-label="Community post format">${tabsMarkup}</div>
  <div class="gc-author"><span data-gc-avatar></span><div><strong data-gc-author-name>LedgerLine member</strong><p class="gc-audience">Posting to the LedgerLine community, not to a club.</p></div></div>
  ${tabPanel('post',`<label>Post text<textarea name="body" required maxlength="4000" rows="5" placeholder="What did you learn that another trader could use?"></textarea></label>
    <p class="gc-count" data-gc-count></p><div class="gc-attach-actions" data-gc-media-choice hidden><button class="btn btn-secondary" type="button" data-gc-pick="photo">${icon('photo')} Add photo</button><button class="btn btn-secondary" type="button" data-gc-pick="video">${icon('video')} Add video</button><button class="btn btn-secondary" type="button" data-gc-pick="document">${icon('document')} Add PDF</button></div>
    ${upload('sr-only','Choose photo','photo')}${upload('sr-only','Choose video','video')}${upload('sr-only','Choose PDF','document')}`)}
  ${tabPanel('blog',` ${upload('gc-dropzone','Add a 16:9 cover image (optional)','photo')}
    <label>Headline<input name="title" required maxlength="120" placeholder="e.g. What changed when I reviewed every trade" /></label>
    <label>Subtitle <span>(optional)</span><input name="subtitle" maxlength="200" placeholder="Summarize the main takeaway in one sentence" /></label>
    <label>Article content<textarea name="body" required maxlength="16000" rows="7" placeholder="Describe the context, the steps you took, and what you learned."></textarea></label><p class="gc-count" data-gc-count></p>`)}
  ${tabPanel('question',`<label>What’s your question?<input name="title" required maxlength="120" placeholder="e.g. How do you review losing trades without hindsight bias?" /></label>
    <label>Background and context<textarea name="body" required maxlength="4000" rows="5" placeholder="What have you tried? What are you trying to improve?"></textarea></label>
    <fieldset class="gc-topics"><legend>Question topic</legend>${topics.map((topic,i)=>`<label><input type="radio" name="topic" value="${topic}" ${i===0?'checked':''} /><span>${topic}</span></label>`).join('')}</fieldset>
    <p class="gc-tip">Tip: Include the goal and any relevant constraints. Leave out account or trade details you’d rather keep private.</p>`)}
</dialog>`;

export function bindCommunityComposer(page,{request,onPublished}){
  const strip=page.querySelector('[data-gc-strip]'),dialog=page.querySelector('[data-gc-dialog]');
  const panels=[...dialog.querySelectorAll('[data-gc-panel]')],tabs=[...dialog.querySelectorAll('[data-gc-mode]')];
  const openers=[...strip.querySelectorAll('[data-gc-open]')];
  let kind='post',busy=false,enabled=false,mediaEnabled=false,socialEnabled=false,trigger;
  const fileGroups=new Map();
  for(const panel of panels)bindPostDraftPreview(panel.querySelector('form'),{hashtags:false});

  for(const input of dialog.querySelectorAll('[data-gc-file]')){
    const group=input.closest('[data-gc-upload]'),format=input.dataset.gcFile;
    const preview=group.querySelector('[data-gc-preview]'),remove=group.querySelector('[data-gc-remove]');
    const controller=filePreview(input,preview,group.querySelector('[data-gc-media-status]'),format,format==='photo'?'Selected image preview':format==='video'?'Selected video preview':'Selected document');
    fileGroups.set(input,{group,controller,remove});
    input.addEventListener('change',()=>{
      remove.hidden=!input.files.length;
      if(input.files.length)group.hidden=false;
      if(input.files.length && input.form.closest('[data-gc-panel]').dataset.gcPanel==='post'){
        for(const other of input.form.querySelectorAll('[data-gc-file]')){
          if(other===input)continue;
          other.value='';const item=fileGroups.get(other);
          item.controller.paint();item.remove.hidden=true;item.group.hidden=true;
        }
      }else if(!input.files.length && input.form.closest('[data-gc-panel]').dataset.gcPanel==='post')group.hidden=true;
    });
    remove.addEventListener('click',()=>{
      input.value='';controller.paint();remove.hidden=true;
      if(input.form.closest('[data-gc-panel]').dataset.gcPanel==='post'){
        group.hidden=true;input.form.querySelector('[data-gc-pick="'+format+'"]')?.focus();
      }else input.focus();
    });
  }

  function paintAvailability(){
    for(const opener of openers)opener.disabled=!enabled;
    strip.querySelector('[data-gc-strip-note]').textContent=enabled?'Visible to signed-in LedgerLine members.':'Community posting is unavailable until the feed loads.';
    const blog=dialog.querySelector('[data-gc-panel=blog] [data-gc-upload]');
    blog.hidden=!mediaEnabled;
    dialog.querySelector('[data-gc-media-choice]').hidden=!mediaEnabled;
    const docPick=dialog.querySelector('[data-gc-pick=document]');if(docPick)docPick.hidden=!socialEnabled;
    for(const [input,{group}] of fileGroups){
      input.disabled=!mediaEnabled;
      if(input.closest('[data-gc-panel]').dataset.gcPanel==='post')group.hidden=!mediaEnabled||!input.files.length;
    }
    for(const publish of dialog.querySelectorAll('[type=submit]'))publish.disabled=!enabled||busy;
  }

  function show(mode,moveFocus=false){
    kind=Object.hasOwn(modeLabels,mode)?mode:'post';
    dialog.querySelector('#gc-dialog-title').textContent=headings[kind];
    dialog.querySelector('#gc-dialog-description').textContent=descriptions[kind];
    dialog.querySelector('[data-gc-emblem]').innerHTML=icon(kind);
    for(const tab of tabs){
      const active=tab.dataset.gcMode===kind;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;
    }
    for(const panel of panels)panel.hidden=panel.dataset.gcPanel!==kind;
    if(moveFocus)tabs.find(tab=>tab.dataset.gcMode===kind)?.focus();
  }
  const currentPanel=()=>panels.find(panel=>panel.dataset.gcPanel===kind);
  function openComposer(mode='post',opener=document.activeElement){
    if(!enabled||busy)return;
    show(mode);
    if(!dialog.open){trigger=opener;dialog.showModal();}
    currentPanel()?.querySelector('[name=title],[name=body]')?.focus();
  }

  function closeComposer(){
    if(dialog.open&&!busy)dialog.close();
  }
  for(const opener of openers)opener.onclick=()=>openComposer(opener.dataset.gcOpen,opener);
  for(const close of dialog.querySelectorAll('[data-gc-close]'))close.onclick=closeComposer;
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  dialog.addEventListener('close',()=>{if(trigger?.isConnected)trigger.focus({preventScroll:true});});
  tabs.forEach((tab,index)=>{
    tab.onclick=()=>{if(!busy)show(tab.dataset.gcMode);};
    tab.addEventListener('keydown',event=>{
      const next={ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1}[event.key];
      if(busy||!Number.isInteger(next)||event.altKey||event.metaKey||event.ctrlKey)return;
      event.preventDefault();show(tabs[next].dataset.gcMode,true);
    });
  });
  for(const picker of dialog.querySelectorAll('[data-gc-pick]')){
    picker.onclick=()=>{if(!busy&&mediaEnabled)picker.form.querySelector('[data-gc-file="'+picker.dataset.gcPick+'"]').click();};
  }

  for(const panel of panels){
    const mode=panel.dataset.gcPanel,form=panel.querySelector('form'),status=form.querySelector('[data-gc-feedback]'),bodyInput=form.elements.body,count=form.querySelector('[data-gc-count]');
    const countText=()=>{if(count)count.textContent=mode==='blog'?(bodyInput.value.trim()?bodyInput.value.trim().split(/\s+/u).length:0)+' words · '+bodyInput.value.length+'/'+bodyInput.maxLength+' characters':bodyInput.value.length+'/'+bodyInput.maxLength+' characters';};
    countText();
    form.addEventListener('input',()=>{countText();if(!busy)status.textContent='';});
    form.addEventListener('reset',()=>queueMicrotask(countText));
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(!enabled||busy)return;
      const publish=event.submitter??form.querySelector('[type=submit]');
      const values=new FormData(form),body=String(values.get('body')??'').trim(),title=String(values.get('title')??'').trim();
      if(mode!=='post'&&!title){status.textContent='Enter a title.';form.elements.title.focus();return;}
      if(!body){status.textContent={post:'Write some post text before publishing.',blog:'Write the blog before publishing.',question:'Add some background so traders can answer your question.'}[mode];bodyInput.focus();return;}
      busy=true;publish.disabled=true;form.setAttribute('aria-busy','true');status.textContent='Publishing…';
      let id;
      try{
        const payload={action:'publish',kind:mode,body};
        if(title)payload.title=title;
        const subtitle=String(values.get('subtitle')??'').trim();
        if(subtitle)payload.subtitle=subtitle;
        if(values.get('topic'))payload.topic=values.get('topic');
        const file=mediaEnabled&&[...form.querySelectorAll('[data-gc-file]')].find(input=>input.files.length);
        if(file){payload.mediaKind=file.dataset.gcFile;payload.media=await encodeUpload(file.files[0],payload.mediaKind);if(payload.mediaKind==='document')payload.fileName=file.files[0].name;}
        const result=await request('/api/community-feed','POST',payload);
        id=result?.id;
      }catch(error){
        status.textContent=error?.message||'Could not publish. Your draft is still here. Try again.';
        return;
      }finally{
        busy=false;publish.disabled=false;form.removeAttribute('aria-busy');
      }
      form.reset();
      for(const input of form.querySelectorAll('[data-gc-file]')){
        const {group,remove,controller}=fileGroups.get(input);
        controller.paint();remove.hidden=true;if(mode==='post')group.hidden=true;
      }
      status.textContent='';dialog.close();onPublished?.(id);
    });
  }

  paintAvailability();
  return {
    openComposer,closeComposer,
    setAvailability(options){
      enabled=Boolean(options?.enabled);
      mediaEnabled=enabled&&Boolean(options?.mediaEnabled);
      socialEnabled=mediaEnabled&&Boolean(options?.socialEnabled);
      paintAvailability();
    },
    setViewer(name,avatar){
      const caption=name||'LedgerLine member';
      for(const host of page.querySelectorAll('[data-gc-avatar]'))host.replaceChildren(communityAvatar(caption,avatar));
      dialog.querySelector('[data-gc-author-name]').textContent=caption;
    },
  };
}
