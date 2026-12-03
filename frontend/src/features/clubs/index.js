import { bindRoom } from '../community/room.js';
import { submit } from '../../pages/workspace-ui.js';
import './clubs.css';

const createPanel = `<section class="n-out ws-card community-create club-create" data-create hidden>
  <header class="ws-section-head"><h2>Create a club</h2><button type="button" class="btn btn-secondary" data-close-create>Back</button></header>
  <form class="ws-form" data-club-form>
    <label>Club name<input name="name" required maxlength="60"></label>
    <label>About<textarea name="description" required maxlength="400" rows="3"></textarea></label>
    <label>City or region (optional)<input name="location" maxlength="60"></label>
    <label>How people join<select name="joinMode"><option value="open">Open</option><option value="request">Request</option><option value="invite">Invite only</option></select></label>
    <label>Visibility<select name="visibility"><option value="public">Public listed</option><option value="private">Private unlisted</option></select></label>
    <button class="btn btn-primary">Create club</button>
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

const room = `<section class="club-room" data-room aria-labelledby="club-room-heading" hidden>
  <header class="n-out ws-card club-hero">
    <div class="club-cover" aria-hidden="true"></div>
    <div class="club-identity">
      <div class="club-mark" data-club-mark aria-hidden="true"></div>
      <div class="club-head-row">
        <div class="club-head-copy"><p class="club-kicker">Club</p><h2 id="club-room-heading" data-room-title tabindex="-1"></h2>
          <p class="club-meta" data-club-meta></p><div class="club-about" data-room-about></div></div>
        <div class="club-switch"><label for="club-switch">Your clubs</label><select id="club-switch" data-room-select class="n-in"></select></div>
      </div>
    </div>
    <nav class="community-tabs club-room-nav" data-room-tabs aria-label="Club sections"></nav>
  </header>
  <div class="club-layout">
    <div class="club-primary">
      <section class="n-out ws-card club-compose" data-compose aria-labelledby="club-compose-title">
        <p class="club-kicker">Contribute</p><h3 id="club-compose-title" data-compose-title></h3>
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
        <h3>House rules</h3><p>Share how you plan, trade and review. Keep tips, trade calls and paid signals out of the discussion.</p>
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
    ${directory}${room}${createPanel}
  </div>`,
  bind(page,context) {
    bindRoom(page,context,{
      label:'club',plural:'clubs',title:'Clubs',hostLabel:'Host',goals:'Challenges',clubFeed:true,
      views:['Discover','My clubs','Create','Feed','Forum','Challenges','Members'],
      bindCreate({form,status,update,created}) {
        form.onsubmit=e=>submit(e,status,async values=>{
          await update({...values,action:'create'});created();return 'Created '+values.name+'.';
        });
      }
    });
  }
};
