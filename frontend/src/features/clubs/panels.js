import {bindClubImages,clubImageDialog} from './club-image.js';
import { bindPostDraftPreview, postDraftPreviewMarkup } from './draft-preview.js';
import { playClubReveal } from './motion.js';
import {communityAvatar} from '../../pages/profile-picture.js';
import {node,button,submit} from '../../pages/workspace-ui.js';
import {attachment,encodeUpload,filePreview,showCover} from './media.js';

export const postTools=`<div class="club-post-tools" data-club-post-tools hidden>
  <div class="club-post-start"><span data-club-post-avatar></span><button class="btn btn-secondary" type="button" data-post-format="text">Start a post</button></div>
  <div class="club-post-kinds" aria-label="Post formats">
    <button class="btn btn-secondary" type="button" data-post-format="photo"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m4 17 5-5 3 3 3-4 5 6"/></svg>Photo</button>
    <button class="btn btn-secondary" type="button" data-post-format="video"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="m10 8 6 4-6 4z"/></svg>Video</button>
    <button class="btn btn-secondary" type="button" data-post-format="article"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM8 9h8M8 12h8M8 15h5"/></svg>Article</button>
  </div>
  <p class="club-tools-note" data-club-tools-note></p>
</div>`;

export const dialogs=`<dialog class="n-out club-dialog" aria-labelledby="club-post-dialog-title" data-club-post-dialog>
  <header class="club-dialog-head"><div><p class="club-kicker">Clubs</p><h2 id="club-post-dialog-title">Create a post</h2></div><button class="btn btn-secondary" type="button" data-dialog-close>Close</button></header>
  <form class="ws-form" data-club-post-form>
    <div class="club-dialog-body">
      <label>Post to club<select name="club" required></select></label>
      <label data-article-title hidden>Article title<input name="title" maxlength="100"></label>
      <label><span data-club-post-body-label>Post text</span><textarea name="body" rows="5" maxlength="600" required></textarea></label>
      ${postDraftPreviewMarkup}
      <section class="club-upload" data-post-upload hidden>
        <label><span data-post-upload-label>Choose attachment</span><input type="file" data-post-file></label>
        <div class="club-upload-preview" data-post-preview></div><p class="club-dialog-message" role="status" data-post-file-status></p>
      </section>
      <p class="club-tools-note" data-club-post-audience></p>
      <p class="club-dialog-message" role="status" data-post-status></p>
    </div>
    <footer class="club-dialog-foot"><button type="button" class="btn btn-secondary" data-dialog-close>Cancel</button><button class="btn btn-primary">Publish post</button></footer>
  </form>
</dialog>
<dialog class="n-out club-dialog" aria-labelledby="club-banner-dialog-title" data-club-banner-dialog>
  <header class="club-dialog-head"><div><p class="club-kicker">Club settings</p><h2 id="club-banner-dialog-title">Club banner</h2></div><button class="btn btn-secondary" type="button" data-dialog-close>Close</button></header>
  <form class="ws-form" data-club-banner-form>
    <div class="club-dialog-body"><p>Choose a wide JPEG, PNG or WebP image under 2 MB. It appears at the top of this club.</p>
      <div class="club-upload"><label>Choose banner<input type="file" data-edit-banner-file required></label><div class="club-cover club-upload-preview" data-edit-banner-preview></div><p class="club-dialog-message" role="status" data-edit-banner-file-status></p></div>
      <p class="club-dialog-message" role="status" data-banner-status></p>
    </div>
    <footer class="club-dialog-foot"><button type="button" class="btn btn-secondary" data-remove-banner>Remove banner</button><button class="btn btn-primary">Save banner</button></footer>
  </form>
</dialog>`;

export function bindClubPanels(page,request){
  page.insertAdjacentHTML('beforeend',clubImageDialog);
  const images=bindClubImages(page,request);
  const pick=q=>page.querySelector(q),post=pick('[data-club-post-dialog]'),banner=pick('[data-club-banner-dialog]');
  const postForm=pick('[data-club-post-form]'),bannerForm=pick('[data-club-banner-form]');
  const postInput=pick('[data-post-file]'),bannerInput=pick('[data-edit-banner-file]');
  const bannerPreview=filePreview(bannerInput,pick('[data-edit-banner-preview]'),pick('[data-edit-banner-file-status]'),'photo','Selected club banner preview');
  const srcFor=id=>'/api/clubs?'+new URLSearchParams({banner:id});
  const postStatus=pick('[data-post-status]'),bannerStatus=pick('[data-banner-status]');
  let state,format='text',targetGroup=null,postPreview=null,rasterRequest,lastCoverVersion=0;
  bindPostDraftPreview(postForm,{hashtags:false});
  const paintPostAudience=()=>{
    const group=state?.data.groups?.find(item=>item.id===postForm.elements.club.value);
    pick('[data-club-post-audience]').textContent=group?.visibility==='public'
      ?'Signed-in people can read this public post before joining.'
      :'Only approved club members can see this post.';
  };
  postForm.elements.club.addEventListener('change',paintPostAudience);

  function dialogClose(dialog){
    const busy=()=>dialog.querySelector('form').hasAttribute('aria-busy');
    for(const close of dialog.querySelectorAll('[data-dialog-close]'))close.onclick=()=>{if(!busy())dialog.close();};
    dialog.addEventListener('cancel',event=>{if(busy())event.preventDefault();});
  }
  dialogClose(post);dialogClose(banner);
  post.addEventListener('close',()=>{postForm.reset();postPreview?.clear();postStatus.textContent='';});
  banner.addEventListener('close',()=>{bannerForm.reset();bannerPreview.clear();bannerStatus.textContent='';});

  function joined(){return (state.data.groups??[]).filter(g=>g.joined&&!g.readOnly);}
  function openPost(next,trigger){
    if(next!=='text'&&!state.data.mediaEnabled)return;
    const groups=joined();if(!groups.length)return;
    format=next;
    postForm.reset();postStatus.textContent='';
    const media=next==='photo'||next==='video',article=next==='article';
    const forCurrent=trigger.closest('[data-room]')&&state.group;
    postForm.elements.club.replaceChildren(...groups.map(g=>new Option(g.name,g.id)));
    if(forCurrent)postForm.elements.club.value=forCurrent.id;
    paintPostAudience();
    pick('#club-post-dialog-title').textContent={text:'Start a post',photo:'Share a photo',video:'Share a video',article:'Write an article'}[next];
    pick('[data-article-title]').hidden=!article;
    postForm.elements.title.required=article;
    pick('[data-club-post-body-label]').textContent=article?'Article body':media?'Caption':'Post text';
    const body=postForm.elements.body;body.maxLength=article?4000:600;body.required=!media;
    body.placeholder=article?'Share the context, the process, and what you learned.':'Share a reflection, question, or routine.';
    pick('[data-post-upload]').hidden=!media;
    postPreview?.clear();
    if(media){
      // Reuse one native file input, without stacking change/reset handlers between dialog openings.
      pick('[data-post-upload-label]').textContent=next==='photo'?'Choose photo (up to 2 MB)':'Choose video (up to 3 MB)';
    }
    pick('[data-post-file-status]').textContent='';
    postInput.setCustomValidity('');
    post.showModal();
    void playClubReveal([post]);
    (article?postForm.elements.title:body).focus();
  }
  const photoPreview=filePreview(postInput,pick('[data-post-preview]'),pick('[data-post-file-status]'),'photo','Selected photo preview');
  const mp=pick('[data-post-preview]');
  // The picker uses one explicit format; photo/video validation and previews must not overlap.
  const videoInput=postInput.cloneNode();
  postInput.after(videoInput);
  videoInput.removeAttribute('data-post-file');
  const videoPreview=filePreview(videoInput,mp,pick('[data-post-file-status]'),'video','Selected video preview');
  for(const trigger of page.querySelectorAll('[data-post-format]'))trigger.onclick=()=>{
    const next=trigger.dataset.postFormat;
    postPreview=next==='video'?videoPreview:photoPreview;
    postInput.hidden=next==='video';videoInput.hidden=next!=='video';
    videoInput.required=next==='video';postInput.required=next==='photo';
    openPost(next,trigger);
  };
  postForm.addEventListener('submit',e=>submit(e,postStatus,async values=>{
    const g=joined().find(item=>item.id===values.club);
    if(!g)throw Error('Choose a club you can post to.');
    const current=state,mode=format,body=values.body.trim();
    if(!body&&mode!=='photo'&&mode!=='video')throw Error(mode==='article'?'Write the article before publishing.':'Add post text before publishing.');
    const payload={action:'discussion',id:g.id,body};
    if(current.data.mediaEnabled)payload.format=mode;
    if(mode==='article')payload.title=values.title.trim();
    if(mode==='photo'||mode==='video')payload.media=await encodeUpload((mode==='photo'?postInput:videoInput).files[0],mode);
    await current.update(payload);
    post.close();current.render();current.say('Post published.');
    return '';
  }));

  function openBanner(group){
    targetGroup=group;bannerForm.reset();bannerStatus.textContent='';
    pick('[data-remove-banner]').hidden=!group.banner;
    banner.showModal();void playClubReveal([banner]);bannerInput.focus();
  }
  async function saveBanner(value){
    const group=targetGroup,current=state;
    if(!group?.owner||!current.data.mediaEnabled)throw Error('Only this club’s host can change its banner.');
    await current.update({action:'banner',id:group.id,banner:value});
    rasterRequest=undefined;
    bannerCache.delete(group.id);
    banner.close();current.render();current.say(value?'Club banner updated.':'Club banner removed.');
    pick('[data-edit-club-banner]').focus();
    return '';
  }
  bannerForm.addEventListener('submit',e=>submit(e,bannerStatus,async()=>saveBanner(await encodeUpload(bannerInput.files[0],'photo'))));
  pick('[data-remove-banner]').onclick=async event=>{
    if(bannerForm.hasAttribute('aria-busy'))return;
    const btn=event.currentTarget;btn.disabled=true;bannerForm.setAttribute('aria-busy','true');bannerStatus.textContent='Removing banner…';
    try{await saveBanner(null);}catch(error){bannerStatus.textContent=error.message;}
    finally{btn.disabled=false;bannerForm.removeAttribute('aria-busy');}
  };

  const bannerCache=new Map();
  const directoryRasters=new WeakMap();
  function loadDirectoryBanner(cover,group){
    if(!cover.isConnected)return;
    let pending=bannerCache.get(group.id);
    if(!pending){
      if(bannerCache.size>=8)bannerCache.delete(bannerCache.keys().next().value);
      pending=request(srcFor(group.id),'GET');
      bannerCache.set(group.id,pending);
      pending.catch(()=>bannerCache.delete(group.id));
    }
    void pending.then(result=>{if(cover.isConnected)showCover(cover,result);}).catch(()=>{});
  }
  const observeDirectory=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(!target.isConnected){observeDirectory.unobserve(target);continue;}
      if(!isIntersecting)continue;
      observeDirectory.unobserve(target);
      loadDirectoryBanner(target,directoryRasters.get(target));
    }
  },{rootMargin:'80px'}):null;
  if(observeDirectory)window.addEventListener('pagehide',()=>observeDirectory.disconnect(),{once:true});
  return {
    decorateImage:images.decorate,
    decorateCover(cover,group){
      if(!group.banner)return;
      const raster=node('div','','club-card-raster');raster.setAttribute('aria-hidden','true');
      cover.prepend(raster);
      if(observeDirectory){directoryRasters.set(raster,group);observeDirectory.observe(raster);}
      else queueMicrotask(()=>loadDirectoryBanner(raster,group));
    },
    paint(next){
      state=next;images.paint(state);
      const viewer=state.data.viewer??{},name=viewer.name||page.querySelector('[data-account-name]')?.textContent?.trim()||'Your LedgerLine profile';
      for(const avatar of page.querySelectorAll('[data-club-post-avatar], [data-club-home-avatar]')) avatar.replaceChildren(communityAvatar(name,viewer.avatar));
      pick('[data-club-home-name]').textContent=name;
      const numberJoined=(state.data.groups??[]).filter(group=>group.joined).length;
      pick('[data-club-home-count]').textContent=numberJoined+' '+(numberJoined===1?'club joined':'clubs joined');
      const mine=pick('[data-club-home-mine]');mine.replaceChildren();
      for(const group of (state.data.groups??[]).filter(g=>g.joined).slice(0,4))mine.append(button(group.name,()=>state.openClub(group)));
      const suggestions=pick('[data-club-home-discover]');suggestions.replaceChildren();
      for(const group of (state.data.groups??[]).filter(g=>!g.joined&&g.visibility==='public').slice(0,3)){
        const row=node('li'),caption=node('div');
        caption.append(button(group.name,()=>state.openClub(group)),node('small','Public · '+group.members+' '+(group.members===1?'member':'members')));
        row.append(communityAvatar(group.name),caption);suggestions.append(row);
      }
      pick('[data-club-home-discover-empty]').hidden=Boolean(suggestions.children.length);
      for(const tools of page.querySelectorAll('[data-club-post-tools]')){
        tools.hidden=!['Feed','Forum'].includes(state.view)||!state.group?.joined||state.group.readOnly;
        const available=joined().length>0;
        tools.querySelector('[data-post-format="text"]').disabled=!available;
        tools.querySelector('[data-post-format="text"]').textContent=available?'Start a post':'Join a club to post';
        tools.querySelector('.club-post-kinds').hidden=!state.data.mediaEnabled;
        for(const b of tools.querySelectorAll('.club-post-kinds button'))b.disabled=!available;
        tools.querySelector('[data-club-tools-note]').textContent=available&&!state.data.mediaEnabled?'Text posts are available now. Media and articles are not enabled yet.':'';
      }

      const edit=pick('[data-edit-club-banner]');
      edit.hidden=!(state.group?.owner&&state.data.mediaEnabled&&['Feed','Forum','Challenges','Members'].includes(state.view));
      edit.onclick=()=>{if(state.group?.owner)openBanner(state.group);};
      const cover=pick('[data-club-live-cover]'),key=state.group?.banner?state.group.id:null;
      if(rasterRequest!==key){
        rasterRequest=key;cover.replaceChildren();const version=++lastCoverVersion;
        if(key)void request(srcFor(key),'GET').then(result=>{
          if(version===lastCoverVersion&&cover.isConnected)showCover(cover,result);
        }).catch(()=>{if(version===lastCoverVersion)rasterRequest=undefined;});
      }
    },
    decorate(card,t){
      if(['photo','video'].includes(t.format)&&t.mediaType)card.append(attachment(request,t));
    }
  };
}
