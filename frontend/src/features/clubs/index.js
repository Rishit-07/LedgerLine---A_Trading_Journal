import { bindMyPosts, myPostsMarkup } from './my-posts.js';
import { bindClubPresence } from './presence.js';
import { bindClubInvite, clubInviteMarkup } from './invite-card.js';
import { watchClubViews } from './motion.js';
import { clubLocationPicker } from './location-picker.js';
import { clubLeaderboard } from './leaderboard.js';
import { bindRoom } from '../community/room.js';
import { dialogs, postTools, bindClubPanels } from './panels.js';
import { bindGeneralFeed } from './general-feed.js';
import { bindCommunityComposer, communityComposerDialog, communityComposerStrip } from './general-composer.js';
import { bindClubMemberPreviews, clubAvatarStack } from './member-identity.js';
import { clubGovernancePanel } from './governance.js';
import { encodeUpload, filePreview } from './media.js';
import { submit } from '../../pages/workspace-ui.js';
import './clubs.css';

const createPanel = `<section class="n-out ws-card community-create club-create" data-create hidden>
  <div class="club-cover" data-create-banner-preview></div>
  <header class="ws-section-head club-create-head"><div><p class="club-kicker">Build a community</p><h2>Create a club</h2>
    <p>Give your club a clear focus and choose who can find or join it.</p></div><button type="button" class="btn btn-secondary" data-close-create>Back to my clubs</button></header>
  <form class="ws-form club-create-form" data-club-form>
    <ol class="club-steps" aria-label="Create club steps">
      <li data-create-indicator="0"><b>1</b> Identity</li><li data-create-indicator="1"><b>2</b> Access</li><li data-create-indicator="2"><b>3</b> Cover</li>
    </ol>
    <section class="club-create-step" data-create-step="0" aria-labelledby="club-identity-step">
      <h3 id="club-identity-step" tabindex="-1">Name and describe your club</h3>
      <label>Club name<input name="name" required maxlength="60" placeholder="e.g. Disciplined Traders"></label>
      <label>About<textarea name="description" required maxlength="400" rows="3" placeholder="What habits or ideas will members work on together?"></textarea></label>
      <fieldset class="club-create-location" aria-describedby="club-location-note">
        <legend>Club location <span>(optional)</span></legend>
        <div class="club-create-access">
          <div><label for="club-country">Country or territory</label><select id="club-country" data-club-country disabled><option value="">Global</option></select></div>
          <div><label for="club-region">Region, state or province</label><select id="club-region" data-club-region disabled><option value="">Select a country or territory</option></select></div>
        </div>
        <p class="club-tools-note" id="club-location-note" data-club-location-note role="status">Global is the default.</p>
        <button class="btn btn-secondary" type="button" data-club-location-retry hidden>Retry loading countries</button>
      </fieldset>
    </section>
    <section class="club-create-step" data-create-step="1" aria-labelledby="club-access-title" hidden>
      <h3 id="club-access-title" tabindex="-1">Choose who can find and join</h3>
      <label for="club-visibility">Visibility<select id="club-visibility" name="visibility"><option value="public">Public · instant join</option><option value="private">Private · approval required</option></select></label>
      <div class="club-access-summary n-in"><h4>Access summary</h4><p data-club-access-summary></p></div>
    </section>
    <section class="club-create-step" data-create-step="2" aria-labelledby="club-cover-step" hidden>
      <h3 id="club-cover-step" tabindex="-1">Finish with a cover</h3>
      <p>Use the LedgerLine cover shown above, or personalize it with your own image.</p>
      <fieldset class="club-create-banner" data-create-club-image-option hidden>
        <legend>Club image <span>(optional)</span></legend>
        <label>Choose club image<input type="file" data-create-club-image-file></label>
        <p>Choose a JPEG, PNG or WebP up to 512 KB. The image is cropped to a square.</p>
        <div class="club-image-preview" data-create-club-image-preview></div>
        <p class="club-dialog-message" role="status" data-create-club-image-status></p>
      </fieldset>
      <fieldset class="club-create-banner" data-create-banner-option hidden>
        <legend>Club banner <span>(optional)</span></legend>
        <label>Choose banner<input type="file" data-create-banner-file></label>
        <p>Use a wide JPEG, PNG or WebP image under 2 MB.</p><p class="club-dialog-message" role="status" data-create-banner-status></p>
      </fieldset>
      <p class="club-tools-note" data-create-default-cover hidden>The default cover is available. Uploads are not enabled yet.</p>
    </section>
    <div class="club-create-actions"><button type="button" class="btn btn-secondary" data-step-back hidden>Previous</button><button class="btn btn-primary" data-next-create>Continue</button></div>
  </form>
</section>`;

const directory = `<section class="club-directory" data-directory aria-labelledby="club-discovery-heading">
  <header class="n-out ws-card club-discovery">
    <div><p class="club-kicker">Trading community</p><h2 id="club-discovery-heading">Find your club</h2>
    <p>Compare routines, reflect on decisions, and build better habits with other traders.</p></div>
    <button type="button" class="btn btn-primary" data-start>Create a club</button>
  </header>
  <header class="club-directory-title"><div><p class="club-kicker" data-club-directory-kicker></p><h3 data-club-directory-title>Find your club</h3></div><small data-club-directory-count></small></header>
  <div class="club-directory-controls">
    <div class="community-list-head club-search">
      <label>Find a club<input type="search" class="n-in" data-club-search placeholder="Name or location"></label>
      <label>Reach<select class="n-in" data-reach><option>All</option><option>Global</option><option>Local</option></select></label>
    </div>
    <form class="ws-form club-code-form" data-code-form>
      <label>Join with code<input name="code" required autocomplete="off" placeholder="Paste invite code"></label>
      <button class="btn btn-secondary">Continue</button>
    </form>
  </div>
  <div class="community-grid club-directory-grid" data-clubs></div>
</section>`;

const home = `<section class="club-home" data-club-home aria-label="Clubs home">
  <aside class="club-home-profile" aria-label="Your profile and clubs">
    <section class="n-out ws-card club-profile-card">
      <div class="club-cover"></div><div class="club-profile-body"><div data-club-home-avatar></div>
      <h2 data-club-home-name></h2><p data-club-home-count></p><a class="btn btn-secondary" href="/profile">View profile</a></div>
    </section>
    <nav class="n-out ws-card club-context club-shortcuts" aria-label="Community shortcuts"><h3>Community shortcuts</h3>
      <div class="club-shortcut-list">${[['My posts','my-posts','M5 4h14v16H5zM9 9h6M9 13h6M9 17h3'],['Saved discussions','saved','M6 4h12v16l-6-4-6 4z'],['Following','following','M16 19v-1a4 4 0 0 0-8 0v1M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 8v6M22 11h-6'],['Popular','popular','M4 17l5-5 4 4 7-8M15 8h5v5'],['My communities','mine','M4 20v-1a5 5 0 0 1 10 0v1M9 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM16 5.5a3.5 3.5 0 0 1 0 6.5M20 20v-1a5 5 0 0 0-3-4.6'],['Explore clubs','discover','M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4'],['Create a club','create','M12 5v14M5 12h14'],['Leaderboard','leaderboard','M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3']].map(([label,key,path])=>`<button type="button" class="btn btn-secondary" data-club-shortcut="${key}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>${label}</button>`).join('')}</div></nav>
    <section class="n-out ws-card club-context"><h3>Your clubs</h3><div class="club-home-shortcuts" data-club-home-mine></div><button class="btn btn-secondary" type="button" data-club-go-mine>View my clubs</button></section>
  </aside>
  <section class="club-home-main" aria-labelledby="club-home-feed-title">
    ${communityComposerStrip}
    <section class="club-stream"><header class="club-stream-head" data-gc-stream-title><h2 id="club-home-feed-title" tabindex="-1">Community feed</h2><small>For all LedgerLine members</small></header>
      <div data-community-feed></div></section>
  </section>
  <aside class="club-home-aside" aria-label="Club discovery and guidance">
    <section class="n-out ws-card club-context"><p class="club-kicker">Trading community</p><h3>Discover clubs</h3>
      <ul class="club-discover-list" data-club-home-discover></ul><p data-club-home-discover-empty>No new public clubs to show right now.</p>
      <button class="btn btn-secondary" type="button" data-club-go-discover>Browse clubs</button>
      <button class="btn btn-primary" type="button" data-club-go-create>Create a club</button></section>
    <section class="n-out ws-card club-context club-leaderboard-shortcut"><p class="club-kicker">Community standing</p><h3>Club leaderboard</h3><p>See who’s starting discussions and replying to other members.</p><button class="btn btn-secondary" type="button" data-club-go-leaderboard>Open leaderboard</button></section>
    <section class="n-out ws-card club-context"><h3>House rules</h3><p>Share how you plan, trade and review. Keep tips, trade calls and paid signals out of the discussion.</p></section>
  </aside>
</section>`;

const room = `<section class="club-room" data-room aria-labelledby="club-room-heading" hidden>
  <header class="n-out ws-card club-hero">
    <div class="club-cover" data-club-live-cover aria-hidden="true"></div>
    <div class="club-hero-top"><button class="btn btn-secondary" type="button" data-club-room-directory>All clubs</button><span class="club-hero-tag">Club community</span></div>
    <div class="club-identity">
      <div class="club-mark" data-club-mark aria-hidden="true"></div>
      <div class="club-head-row">
        <div class="club-head-copy"><p class="club-kicker">Club</p><h2 id="club-room-heading" data-room-title tabindex="-1"></h2>
          <div class="club-identity-tags" data-club-identity-tags></div><p class="club-meta" data-club-meta></p><div class="club-about" data-room-about></div><div class="club-header-members" data-club-header-members></div></div>
        <div class="club-room-actions"><div class="club-join-actions" data-club-join-actions></div><div class="club-switch"><label for="club-switch">Your clubs</label><select id="club-switch" data-room-select class="n-in"></select></div>
        <button class="btn btn-secondary" type="button" data-edit-club-banner hidden>Edit banner</button>
        <button class="btn btn-secondary" type="button" data-edit-club-image hidden>Edit club image</button></div>
      </div>
    </div>
    <nav class="community-tabs club-room-nav" data-room-tabs aria-label="Club sections"></nav>
  </header>
  <div class="club-layout">
    <div class="club-primary">
      <section class="club-leaderboard-wrap" aria-label="Club leaderboard" data-club-leaderboard hidden></section>
      <section class="n-out ws-card club-compose" data-compose aria-labelledby="club-compose-title">
        <p class="club-kicker">Contribute</p><h3 id="club-compose-title" data-compose-title></h3>
        ${postTools}
        <form class="ws-form" data-topic-form>
          <label><span data-text-label>Post text</span><textarea name="body" maxlength="600" rows="3" required></textarea></label>
          <button class="btn btn-primary">Post</button>
        </form>
        <p data-compose-note></p>
      </section>
      <section class="club-stream" data-club-room-stream aria-labelledby="club-stream-title">
        <header class="club-stream-head"><h3 id="club-stream-title" data-club-stream-title>Club feed</h3><small data-club-stream-note></small></header>
        <div class="ws-stack club-topics" data-topics></div>
      </section>
    </div>
    <aside class="club-aside" aria-label="Club information">
      <nav class="n-out ws-card club-context club-shortcuts" aria-label="Club shortcuts"><h3>Club shortcuts</h3>
        <div class="club-shortcut-list">${[['Feed','M5 4h14v16H5zM9 9h6M9 13h6M9 17h3'],['Forum','M20 12a8 8 0 0 1-8 7.5 8.7 8.7 0 0 1-3.5-.8L4 20l1.1-4.2A7.4 7.4 0 0 1 4 12a8 8 0 0 1 16 0z'],['Challenges','M5 21V4M5 4h12l-2 4 2 4H5'],['Leaderboard','M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z'],['Members','M4 20v-1a5 5 0 0 1 10 0v1M9 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM20 20v-1a5 5 0 0 0-3-4.6']].map(([label,path])=>`<button type="button" class="btn btn-secondary" data-club-room-shortcut="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>${label}</button>`).join('')}</div></nav>
      <section class="n-out ws-card club-context" data-club-context hidden></section>
      <section class="n-out ws-card club-context club-events" data-club-events hidden><h3>Club events</h3><div data-club-events-list></div></section>
      <section class="n-out ws-card club-context">
        <h3>Club rules</h3><div data-club-room-rules></div>
      </section>
    </aside>
  </div>
</section>`;

export const clubs = {
  title:'Clubs',
  description:'Find your people and build a better trading process together.',
  endpoint:'/api/clubs',
  content:`<div class="clubs-hub">
    <nav class="community-tabs club-directory-nav" data-tabs aria-label="Clubs"></nav>
    <p class="club-status" role="status" data-club-status></p>
    ${home}${directory}${myPostsMarkup}${room}${createPanel}${dialogs}${communityComposerDialog}${clubInviteMarkup}
  </div>`,
  bind(page,context) {
    const roomPanels=bindClubPanels(page,context.request);
    const memberPreviews=bindClubMemberPreviews(context.request);
    const presence=bindClubPresence(page,{request:context.request,viewerUid:context.uid,signal:context.signal});
    const myPosts=bindMyPosts(page.querySelector('[data-club-my-posts]'),{request:context.request});
    const pick=selector=>page.querySelector(selector);
    const press=(root,text)=>[...root.querySelectorAll('button')].find(item=>item.textContent.trim().startsWith(text))?.click();
    page.addEventListener('click',event=>{
      const key=event.target.closest('[data-club-shortcut]')?.dataset.clubShortcut;
      if(key){
        const feedFilter={saved:'Saved',following:'Following',popular:'Popular'}[key];
        if(feedFilter)press(pick('[data-community-feed]'),feedFilter);
        else if(key==='my-posts')press(pick('[data-tabs]'),'My posts');
        else pick('[data-club-go-'+key+']')?.click();
        return;
      }
      const view=event.target.closest('[data-club-room-shortcut]')?.dataset.clubRoomShortcut;
      if(view)press(pick('[data-room-tabs]'),view);
    },{signal:context.signal});
    const postId=value=>/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(String(value))?String(value):null;
    let selectedThread=null,homeActive=false,followDirty=false;
    window.addEventListener('ledgerline:author-follow',event=>{if(event.detail?.club)followDirty=true;},{signal:context.signal});
    function showThread(id,updateAddress){
      selectedThread=id;
      pick('[data-gc-strip]').hidden=Boolean(id);
      pick('[data-gc-stream-title]').hidden=Boolean(id);
      if(updateAddress){
        const target=new URL(location.href);target.pathname='/clubs';target.hash='';
        if(id)target.searchParams.set('post',id);else target.searchParams.delete('post');
        if(location.pathname+location.search!==target.pathname+target.search)window.history.pushState(null,'',target.pathname+target.search);
      }
    }
    const composer=bindCommunityComposer(page,{request:context.request,onPublished(id){
      pick('[data-club-status]').textContent='Published to the community.';
      if(homeActive&&postId(id)){
        showThread(id,true);void feed.openThread(id,{notify:false});
      }else void feed.refresh();
    }});
    const feed=bindGeneralFeed({host:pick('[data-community-feed]'),request:context.request,
      openComposer:composer.openComposer,onAvailability:composer.setAvailability,
      onThreadChange:id=>showThread(id,true)});
    const panels={...roomPanels,shareInvite:bindClubInvite(page),memberPreviews,avatarStack:clubAvatarStack,governancePanel:clubGovernancePanel,leaderboard:group=>clubLeaderboard({group,request:context.request}),
      paint(state){
        roomPanels.paint(state);
        presence.update(state.group?.joined?state.group:null);
        myPosts.update(state.view==='My posts');
        const viewer=state.data.viewer??{};
        composer.setViewer(viewer.name||pick('[data-account-name]')?.textContent?.trim(),viewer.avatar);
        homeActive=state.view==='Home';
        if(!homeActive){composer.closeComposer();return;}
        const id=postId(new URLSearchParams(location.search).get('post'));
        if(id!==selectedThread){
          showThread(id,false);
          if(id)void feed.openThread(id,{notify:false});
          else void feed.leaveThread({notify:false});
        }else if(followDirty){followDirty=false;void feed.refresh();}
        else void feed.render();
      }};
    window.addEventListener('pagehide',event=>{if(!event.persisted)feed.destroy();},{once:true,signal:context.signal});
    context.signal?.addEventListener('abort',()=>feed.destroy(),{once:true});
    bindRoom(page,context,{
      label:'club',plural:'clubs',title:'Clubs',hostLabel:'Host',goals:'Challenges',clubFeed:true,clubUI:panels,
      views:['Home','Discover','My clubs','My posts','Create','Feed','Forum','Challenges','Leaderboard','Members','Requests'],
      bindCreate({form,status,data,update,created}) {
        const location=clubLocationPicker(form);
        const banner=form.querySelector('[data-create-banner-file]'),option=form.querySelector('[data-create-banner-option]');
        filePreview(banner,page.querySelector('[data-create-banner-preview]'),form.querySelector('[data-create-banner-status]'),'photo','Selected club banner preview');
        const image=form.querySelector('[data-create-club-image-file]'),imageOption=form.querySelector('[data-create-club-image-option]');
        filePreview(image,form.querySelector('[data-create-club-image-preview]'),form.querySelector('[data-create-club-image-status]'),'clubImage','Selected club image preview');
        const steps=[...form.querySelectorAll('[data-create-step]')];
        const indicators=[...form.querySelectorAll('[data-create-indicator]')];
        const next=form.querySelector('[data-next-create]'),back=form.querySelector('[data-step-back]');
        let step=0;
        const go=(position,focus=false)=>{
          step=position;
          steps.forEach((pane,index)=>{pane.hidden=index!==step;indicators[index].toggleAttribute('data-done',index<step);if(index===step)indicators[index].setAttribute('aria-current','step');else indicators[index].removeAttribute('aria-current');});
          back.hidden=step===0;next.textContent=step===steps.length-1?'Create club':'Continue';
          if(focus)steps[step].querySelector('h3').focus();
        };
        const sync=()=>{
          void location.ensure();
          const publicClub=form.elements.visibility.value==='public';
          form.querySelector('[data-club-access-summary]').textContent=publicClub
            ?'Listed in Discover. People can read public discussions and join instantly to participate.'
            :'Unlisted. Share an invitation so people can request to join. Only approved members can read or post.';
          option.hidden=!data.mediaEnabled;imageOption.hidden=!data.clubImagesEnabled;
          form.querySelector('[data-create-default-cover]').hidden=Boolean(data.mediaEnabled);
        };
        back.onclick=()=>go(step-1,true);
        form.addEventListener('change',sync);
        form.addEventListener('reset',()=>queueMicrotask(()=>{go(0);sync();}));
        form.noValidate=true;
        form.onsubmit=e=>{
          e.preventDefault();
          const invalid=[...steps[step].querySelectorAll('input,textarea,select')].find(field=>!field.validity.valid);
          if(invalid){invalid.reportValidity();return;}
          if(step<steps.length-1){go(step+1,true);return;}
          return submit(e,status,async values=>{
            const payload={...values,location:location.value(),joinMode:values.visibility==='private'?'request':'open',action:'create'};
            if(data.mediaEnabled&&banner.files[0])payload.banner=await encodeUpload(banner.files[0],'photo');
            if(data.clubImagesEnabled&&image.files[0])payload.clubImage=await encodeUpload(image.files[0],'clubImage');
            await update(payload);created();return 'Created '+values.name+'.';
          });
        };
        go(0);
        return sync;
      }
    });
    watchClubViews(page,context.signal,context.morph);
  }
};
