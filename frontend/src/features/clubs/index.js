import { watchClubViews } from './motion.js';
import { bindRoom } from '../community/room.js';
import { dialogs, postTools, bindClubPanels } from './panels.js';
import { clubAvatarStack, clubGovernancePanel } from './governance.js';
import { encodeUpload, filePreview } from './media.js';
import { submit } from '../../pages/workspace-ui.js';
import './clubs.css';

const createPanel = `<section class="n-out ws-card community-create club-create" data-create hidden>
  <div class="club-cover" data-create-banner-preview></div>
  <header class="ws-section-head club-create-head"><div><p class="club-kicker">Build a community</p><h2>Create a club</h2>
    <p>Give your club a clear focus and choose who can find or join it.</p></div><button type="button" class="btn btn-secondary" data-close-create>Back</button></header>
  <form class="ws-form club-create-form" data-club-form>
    <fieldset class="club-create-banner" data-create-banner-option hidden>
      <legend>Club banner <span>(optional)</span></legend>
      <label>Choose banner<input type="file" data-create-banner-file></label>
      <p>Use a wide JPEG, PNG or WebP image under 2 MB.</p><p class="club-dialog-message" role="status" data-create-banner-status></p>
    </fieldset>
    <label>Club name<input name="name" required maxlength="60"></label>
    <label>About<textarea name="description" required maxlength="400" rows="3"></textarea></label>
    <label>City or region (optional)<input name="location" maxlength="60"></label>
    <label>How people join<select name="joinMode"><option value="open">Open</option><option value="request">Request</option><option value="invite">Invite only</option></select></label>
    <label>Visibility<select name="visibility"><option value="public">Public listed</option><option value="private">Private unlisted</option></select></label>
    <section class="club-access-summary n-in" aria-labelledby="club-access-title"><h3 id="club-access-title">Access summary</h3><p data-club-access-summary></p></section>
    <div class="club-create-actions"><button class="btn btn-primary">Create club</button></div>
  </form>
</section>`;

const directory = `<section class="club-directory" data-directory aria-labelledby="club-discovery-heading">
  <header class="n-out ws-card club-discovery">
    <div><p class="club-kicker">Trading community</p><h2 id="club-discovery-heading">Find your club</h2>
    <p>Compare routines, reflect on decisions, and build better habits with other traders.</p></div>
    <button type="button" class="btn btn-primary" data-start>Create a club</button>
  </header>
  <div class="club-directory-controls">
    <div class="community-list-head club-search">
      <label>Find a club<input type="search" class="n-in" data-club-search placeholder="Name or location"></label>
      <label>Reach<select class="n-in" data-reach><option>All</option><option>Global</option><option>Local</option></select></label>
    </div>
    <form class="ws-form club-code-form" data-code-form>
      <label>Join with code<input name="code" required autocomplete="off" placeholder="Paste invite code"></label>
      <button class="btn btn-secondary">Join</button>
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
    <section class="n-out ws-card club-context"><h3>Your clubs</h3><div class="club-home-shortcuts" data-club-home-mine></div><button class="btn btn-secondary" type="button" data-club-go-mine>View my clubs</button></section>
  </aside>
  <section class="club-home-main" aria-labelledby="club-home-feed-title">
    <section class="n-out ws-card club-compose"><h2 class="sr-only">Create a club post</h2>${postTools}</section>
    <section class="club-stream"><header class="club-stream-head"><h2 id="club-home-feed-title" tabindex="-1">Your club feed</h2><small>Most recent first</small></header>
      <div class="ws-stack club-topics" data-club-home-topics></div></section>
  </section>
  <aside class="club-home-aside" aria-label="Club discovery and guidance">
    <section class="n-out ws-card club-context"><p class="club-kicker">Trading community</p><h3>Discover clubs</h3>
      <ul class="club-discover-list" data-club-home-discover></ul><p data-club-home-discover-empty>No new public clubs to show right now.</p>
      <button class="btn btn-secondary" type="button" data-club-go-discover>Browse clubs</button>
      <button class="btn btn-primary" type="button" data-club-go-create>Create a club</button></section>
    <section class="n-out ws-card club-context"><h3>House rules</h3><p>Share how you plan, trade and review. Keep tips, trade calls and paid signals out of the discussion.</p></section>
  </aside>
</section>`;

const room = `<section class="club-room" data-room aria-labelledby="club-room-heading" hidden>
  <header class="n-out ws-card club-hero">
    <div class="club-cover" data-club-live-cover aria-hidden="true"></div>
    <div class="club-identity">
      <div class="club-mark" data-club-mark aria-hidden="true"></div>
      <div class="club-head-row">
        <div class="club-head-copy"><p class="club-kicker">Club</p><h2 id="club-room-heading" data-room-title tabindex="-1"></h2>
          <p class="club-meta" data-club-meta></p><div class="club-about" data-room-about></div></div>
        <div class="club-room-actions"><div class="club-switch"><label for="club-switch">Your clubs</label><select id="club-switch" data-room-select class="n-in"></select></div>
        <button class="btn btn-secondary" type="button" data-edit-club-banner hidden>Edit banner</button></div>
      </div>
    </div>
    <nav class="community-tabs club-room-nav" data-room-tabs aria-label="Club sections"></nav>
  </header>
  <div class="club-layout">
    <div class="club-primary">
      <section class="n-out ws-card club-compose" data-compose aria-labelledby="club-compose-title">
        <p class="club-kicker">Contribute</p><h3 id="club-compose-title" data-compose-title></h3>
        ${postTools}
        <form class="ws-form" data-topic-form>
          <label><span data-text-label>Post text</span><textarea name="body" maxlength="600" rows="3" required></textarea></label>
          <button class="btn btn-primary">Post</button>
        </form>
        <p data-compose-note></p>
      </section>
      <section class="club-stream" aria-labelledby="club-stream-title">
        <header class="club-stream-head"><h3 id="club-stream-title" data-club-stream-title>Club feed</h3><small data-club-stream-note></small></header>
        <div class="ws-stack club-topics" data-topics></div>
      </section>
    </div>
    <aside class="club-aside" aria-label="Club information">
      <section class="n-out ws-card club-context" data-club-context></section>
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
    ${home}${directory}${room}${createPanel}${dialogs}
  </div>`,
  bind(page,context) {
    const panels={...bindClubPanels(page,context.request),avatarStack:clubAvatarStack,governancePanel:clubGovernancePanel};
    bindRoom(page,context,{
      label:'club',plural:'clubs',title:'Clubs',hostLabel:'Host',goals:'Challenges',clubFeed:true,clubUI:panels,
      views:['Home','Discover','My clubs','Create','Feed','Forum','Challenges','Members'],
      bindCreate({form,status,data,update,created}) {
        const banner=form.querySelector('[data-create-banner-file]'),option=form.querySelector('[data-create-banner-option]');
        filePreview(banner,page.querySelector('[data-create-banner-preview]'),form.querySelector('[data-create-banner-status]'),'photo','Selected club banner preview');
        const sync=()=>{
          const publicClub=form.elements.visibility.value==='public';
          const joins={open:'Anyone who finds the club can join.',request:'New join requests need host approval.',invite:'Only people with an invite code can join.'};
          form.querySelector('[data-club-access-summary]').textContent=(publicClub?'Listed in Discover. ':'Not listed in Discover. ')+joins[form.elements.joinMode.value];
          option.hidden=!data.mediaEnabled;
        };
        form.addEventListener('change',sync);
        form.onsubmit=e=>submit(e,status,async values=>{
          const payload={...values,action:'create'};
          if(data.mediaEnabled&&banner.files[0])payload.banner=await encodeUpload(banner.files[0],'photo');
          await update(payload);created();return 'Created '+values.name+'.';
        });
        return sync;
      }
    });
    watchClubViews(page);
  }
};
