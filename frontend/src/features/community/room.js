import {communityAvatar} from '../../pages/profile-picture.js';
import { node, select, button, message, submit, formatDate } from '../../pages/workspace-ui.js';
import { paginate } from '../../pages/pagination.js';
import '../../pages/community.css';

function tabs(root, labels, onChange, roomRoot, roomViews=[]) {
  const controls=labels.map(label=>{
    const control=button(label,()=>activate(label,true));
    (roomRoot&&roomViews.includes(label)?roomRoot:root).append(control);
    return control;
  });
  function activate(label, fromControl=false) {
    controls.forEach((control,i)=>control.setAttribute('aria-pressed',String(labels[i]===label)));
    onChange(label,fromControl);
  }
  return activate;
}
export const houseRules="<div class=\"ws-notice\"><strong>House rules</strong><p>Share how you plan, trade and review. Keep tips, trade calls and paid signals out of the discussion.</p></div>";
export function roomMarkup(label){
  return `<div class="community-tabs n-in" data-tabs></div><section data-directory>
      <div class="community-list-head"><label>Find a ${label}<input type="search" class="n-in" data-club-search placeholder="Name or location"></label>
      <label>Reach<select class="n-in" data-reach><option>All</option><option>Global</option><option>Local</option></select></label></div>
      <form class="ws-form" data-code-form><label>Join with code<input name="code" required></label><button class="btn btn-secondary">Join</button></form><div class="community-grid" data-clubs></div></section>
      <section class="ws-columns" data-room hidden><div class="n-out ws-card"><label>Your ${label}<select data-room-select class="n-in"></select></label>
        <h2 data-room-title></h2><p data-room-about></p><div class="ws-stack" data-topics></div></div>
        <div class="n-out ws-card" data-compose><h2 data-compose-title></h2><form class="ws-form" data-topic-form>
        <label data-text-label>Message<textarea name="body" maxlength="600" rows="3" required></textarea></label><button class="btn btn-primary">Publish</button></form><p data-compose-note></p></div></section>`;
}

export function bindRoom(page,{data,save},{label,plural,title,goals,hostLabel,views,bindCreate,memberControls,clubFeed=false}){
  const discover="Discover",mine="My "+plural,landingView=clubFeed?'Feed':goals;
  const clubSections=['Feed','Forum',goals,'Members'];
  const openThreads=new Set();
  let records=data.groups,topics=data.topics??[],members=data.members??[],view=views[0],roomId;
  const find=q=>select(page,q),list=find('[data-clubs]'),status=find('[data-club-status]'),search=find('[data-club-search]'),reach=find('[data-reach]'),room=find('[data-room-select]');
  const form=find('[data-club-form]'),topicForm=find('[data-topic-form]');
  function moveRoom(id){
    roomId=id;
    const target='/'+plural+'/'+id;
    if(!clubFeed||location.pathname!==target)window.history.pushState(null,'',target);
  }
  async function update(payload) {
    const next=await save(payload);Object.assign(data,next);records=next.groups;topics=next.topics??[];members=next.members??[];
  }
  function action(text,payload,success) {
    return button(text,async e=>{
      const control=e.currentTarget;control.disabled=true;
      try {await update(payload);render();status.textContent=success;}
      catch(error){status.textContent=error.message;control.disabled=false;}
    });
  }
  function directory() {
    const term=search.value.trim().toLowerCase();
    const rows=records.filter(g=>(view!==mine||g.joined) && (reach.value==='All'||(reach.value==='Local')===Boolean(g.location)) && (g.name+' '+g.location).toLowerCase().includes(term));
    list.replaceChildren(...rows.map(g=>{
      const article=node('article','','n-out ws-card community-person');
      const head=node('header');head.append(communityAvatar(g.name),node('h2',g.name));article.append(head,node('p',g.description),
        node('small',[g.location||'Global',g.members+' member'+(g.members===1?'':'s'),g.owner?'Host':g.joined?'Member':''].filter(Boolean).join(' · ')));
      const actions=node('div','','ws-actions');
      if(g.joined) {
        const open=button('Open '+label,()=>{
          moveRoom(g.id);activate(landingView);
          if(clubFeed)find('[data-room-title]').focus();
        });
        if(clubFeed)open.setAttribute('aria-label','Open club: '+g.name);
        actions.append(open);
      }
      if(g.pending)actions.append(node('small','Request pending. The host needs to approve it.'));
      else if(!g.joined && g.readOnly) actions.append(node('small','This room is read-only.'));
      else if(!g.joined && g.joinMode==='invite') actions.append(node('small','Invite only. Ask the host for an invite.'));
      else if(!g.owner && (g.joined || (!g.readOnly && g.joinMode!=='invite')))actions.append(action(g.joined?'Leave '+label:g.joinMode==='request'?'Request to join':'Join '+label,{action:g.joined?'leave':'join',id:g.id},g.joined?'Membership ended.':g.joinMode==='request'?'Request sent.':'You joined '+g.name+'.'));
      article.append(actions);return article;
    }));
    if(!rows.length)list.append(message(term?'No matches. Try another name or location.':view===mine?'Join or create a '+label+' to see it here.':'No '+plural+' match this view.'));
    paginate(list,title,6,view+term+reach.value);
  }
  function clubContext(group,roster){
    const context=find('[data-club-context]');
    const mark=find('[data-club-mark]');
    const meta=find('[data-club-meta]');
    const initials=group?.name.trim().split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]).join('').toUpperCase();
    mark.textContent=initials??'';
    meta.textContent=group?[group.location||'Global',group.members+' '+(group.members===1?'member':'members'),group.visibility==='private'?'Private club':'Public club',group.owner?'You host this club':'You’re a member'].join(' · '):'';
    context.replaceChildren(node('h3','Club members'),node('p',group?group.members+' '+(group.members===1?'member':'members'):'Open a joined club to see its members.'));
    if(roster.length){
      const people=node('ul','','club-people');
      for(const person of roster.slice(0,4)){
        const item=node('li','','community-byline'),details=node('div');
        details.append(node('strong',person.name||'Ledgerline member'),node('small',person.host?hostLabel:'Member'));
        item.append(communityAvatar(person.name,person.avatar),details);
        people.append(item);
      }
      context.append(people);
    }
    if(group&&view!=='Members'){
      const all=button('View members',()=>{activate('Members');find('[data-club-stream-title]').focus();});
      context.append(all);
    }
    if(group?.code){
      const invite=node('div','','club-invite');
      const code=node('code',group.code);
      const copy=button('Copy invite code',async()=>{
        try {await navigator.clipboard.writeText(group.code);status.textContent='Invite code copied.';}
        catch {status.textContent='Select and copy the invite code shown in Club members.';}
      });
      invite.append(node('strong','Club invite code'),code,copy);
      context.append(invite);
    }
  }
  function paintRoom() {
    const mine=records.filter(g=>g.joined);
    const group=mine.find(g=>g.id===roomId)??mine[0];roomId=group?.id;
    room.replaceChildren(...mine.map(g=>new Option(g.name,g.id)));if(group)room.value=group.id;
    room.disabled=!group;
    find('[data-room-title]').textContent=group?.name??'Join a '+label+' first';
    find('[data-room-about]').textContent=group?.description??'Your shared discussions and goals appear here.';
    const feed=find('[data-topics]');
    const about=find('[data-room-about]');
    if(!clubFeed&&group?.code)about.append(node('small','Invite code: '+group.code));
    if(group?.readOnly)about.append(node('strong',clubFeed?'Read-only club':'Read-only · Mentor plan inactive'));
    if(group && memberControls)memberControls({group,about,action});
    const roster=members.filter(m=>m.groupId===roomId);
    if(clubFeed){
      const streamTitle=find('[data-club-stream-title]');
      streamTitle.tabIndex=-1;
      streamTitle.textContent={Feed:'Club feed',Forum:'Discussions',[goals]:'Club challenges',Members:'Members and requests'}[view];
      find('[data-club-stream-note]').textContent=view==='Feed'?'Most recent first':'';
      clubContext(group,roster);
    }
    find('[data-compose]').hidden=view==='Members';
    if(view==='Members'){
      feed.replaceChildren(...roster.map(member=>{
        const item=node('article','','community-member n-in');
        item.append(communityAvatar(member.name,member.avatar),node('strong',member.name),node('small',member.host?hostLabel:'Member'));
        if(member.adherence!=null)item.append(node('small',member.adherence+'% rules followed'));
        return item;
      }));
      const pendingRequests=(data.requests??[]).filter(r=>r.groupId===roomId);
      for(const pending of pendingRequests){
        const row=node('article','','community-request-card n-in');
        const info=node('div','','community-request-info');
        info.append(communityAvatar(pending.name),node('strong',pending.name),node('span','Request pending','community-status-pill'));
        const btns=node('div','','ws-actions');
        const approveBtn=action('Approve',{action:'approve',id:roomId,member:pending.member},'Request approved.');
        approveBtn.className='btn btn-primary';
        const declineBtn=action('Decline',{action:'decline',id:roomId,member:pending.member},'Request declined.');
        declineBtn.className='btn btn-danger';
        btns.append(approveBtn,declineBtn);
        row.append(info,btns);
        feed.append(row);
      }
      if(clubFeed&&!roster.length&&!pendingRequests.length)feed.append(message('No members to show.'));
      paginate(feed,'Members',6,roomId+view);return;
    }
    const isGoal=view===goals,isFeed=clubFeed&&view==='Feed';
    const canPost=Boolean(group && !group.readOnly && (isFeed||view==='Forum'||group.owner));
    topicForm.hidden=!canPost;find('[data-compose-title]').textContent=isGoal?'Set a process goal':view==='Announcements'?'Announcement':isFeed?'Start a post':'Start a discussion';
    find('[data-compose-note]').textContent=!group?'Join from Discover to take part.':clubFeed&&group.readOnly?'You can read club updates, but posting is unavailable.':isGoal&&!group.owner?'The host sets goals. Members can check in on each one.':'';
    if(clubFeed){
      find('[data-text-label]').textContent=isGoal?'What’s the challenge?':'What did you learn from your trading process?';
      topicForm.elements.body.placeholder=isGoal?'Give members one clear habit to practice…':'Share a reflection, question or routine…';
      topicForm.querySelector('button').textContent=isGoal?'Post challenge':'Post';
    }
    const items=topics.filter(t=>t.groupId===roomId && (isFeed?['goal','discussion'].includes(t.kind):t.kind===(isGoal?'goal':view==='Announcements'?'announcement':'discussion')));
    if(isFeed)items.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
    feed.replaceChildren(...items.map(t=>{
      const card=node('article','',clubFeed?'n-out ws-card community-topic':'n-in community-topic');
      const author=node('div','','community-byline');
      author.append(communityAvatar(t.author,t.avatar));
      if(clubFeed){
        card.dataset.clubTopic=t.id;
        card.tabIndex=-1;
        const byline=node('div','','club-topic-meta');
        byline.append(node('strong',t.author||'Ledgerline member'),node('small',formatDate(t.createdAt)));
        author.append(byline);
        if(t.kind==='goal')card.append(node('span','Challenge','club-topic-kind'));
      }else author.append(node('small',t.author+' · '+formatDate(t.createdAt)));
      card.append(author,node('p',t.body));
      if(t.kind==='goal' && group && !group.readOnly) {
        const progress=node('progress');progress.max=group.members||1;progress.value=t.completions;progress.setAttribute('aria-label','Member check-ins');
        const checkLabel=node('label','','community-check-row');
        const checkInput=node('input');checkInput.type='checkbox';checkInput.checked=Boolean(t.checked);
        const checkBtn=action(t.checked?'Undo check-in':'Mark complete',{action:t.checked?'uncheck':'check',id:roomId,topicId:t.id},'Check-in updated.');
        checkInput.onchange=()=>checkBtn.click();
        checkLabel.append(checkInput,node('span',t.checked?'Checked in':'Mark complete'));
        card.append(progress,node('small',t.completions+' of '+group.members+' checked in'),checkLabel);
      } else if(t.kind==='discussion') {
        if(clubFeed&&data.likesEnabled){
          const like=button('Like · '+t.likes,async event=>{
            const control=event.currentTarget;control.disabled=true;
            try{
              await update({action:'reaction',id:t.groupId,topicId:t.id,liked:!t.liked});
              render();
              if(roomId===t.groupId)Array.from(feed.children).find(item=>item.dataset.clubTopic===String(t.id))?.querySelector('.club-like')?.focus();
              status.textContent=t.liked?'Like removed.':'Post liked.';
            }catch(error){status.textContent=error.message;control.disabled=false;}
          });
          like.classList.add('club-like');like.setAttribute('aria-label','Like post, '+t.likes+' '+(t.likes===1?'like':'likes'));
          like.setAttribute('aria-pressed',String(Boolean(t.liked)));
          if(group.readOnly)like.disabled=true;
          card.append(like);
        }
        const thread=node('details');
        const repliesLabel=clubFeed?t.replies.length+' '+(t.replies.length===1?'reply':'replies'):'Replies ('+t.replies.length+')';
        thread.append(node('summary',clubFeed&&!t.replies.length&&!group.readOnly?'Write a reply':repliesLabel));
        if(clubFeed){
          thread.open=openThreads.has(t.id);
          thread.addEventListener('toggle',()=>{if(thread.isConnected)thread.open?openThreads.add(t.id):openThreads.delete(t.id);});
        }
        const replies=node('div');thread.append(replies);
        t.replies.forEach(r=>{const line=node('p');line.classList.add('community-byline');line.append(communityAvatar(r.author,r.avatar),node('strong',r.author),' · '+r.body);replies.append(line);});
        paginate(replies,'Discussion replies',4);
        const reply=node('form','','ws-form');const field=node('textarea');field.name='body';field.required=true;field.maxLength=600;field.setAttribute('aria-label','Reply');const send=node('button','Reply','btn btn-secondary');reply.append(field,send);
        reply.addEventListener('submit',e=>submit(e,status,async v=>{
          await update({action:'reply',id:t.groupId,topicId:t.id,body:v.body});
          if(clubFeed)openThreads.add(t.id);
          render();
          if(clubFeed&&roomId===t.groupId)Array.from(feed.children).find(x=>x.dataset.clubTopic===String(t.id))?.querySelector('summary')?.focus();
          return 'Reply added.';
        }));if(!group.readOnly)thread.append(reply);card.append(thread);
      }
      return card;
    }));
    if(group&&!items.length)feed.append(message(isFeed?'No posts yet. Share a reflection to start the conversation.':isGoal?(clubFeed?'No challenges yet. The host can post one here.':'No goals set yet.'):'No discussions yet.'));
    paginate(feed,view,4,roomId+view);
  }
  function render(){
    if(view==='Create')syncGate();
    const listing=view===discover||view===mine,creating=view==='Create';
    find('[data-directory]').hidden=!listing;find('[data-create]').hidden=!creating;find('[data-room]').hidden=listing||creating;
    if(listing)directory();else if(!creating)paintRoom();
  }
  const activate=tabs(find('[data-tabs]'),views,(v,fromControl)=>{
    if(clubFeed&&fromControl&&!clubSections.includes(v)&&location.pathname.split('/')[2])window.history.pushState(null,'','/'+plural);
    view=v;render();
    if(clubFeed&&fromControl&&v==='Create')form.elements.name.focus();
  },clubFeed?find('[data-room-tabs]'):null,clubSections);
  const startButton=find('[data-start]');if(startButton)startButton.onclick=()=>{activate('Create');form.elements.name.focus();};   // spaces replace this button with a link to Mentorship
  search.oninput=directory;reach.onchange=directory;room.onchange=()=>{
    if(clubFeed)moveRoom(room.value);else roomId=room.value;
    paintRoom();
  };
  const syncGate=bindCreate({page,form,status,data,update,created:()=>{form.reset();activate(mine);}}) ?? (()=>{});
  topicForm.onsubmit=e=>submit(e,status,async v=>{await update({action:view===goals?'goal':view==='Announcements'?'announcement':'discussion',id:roomId,body:v.body});topicForm.reset();render();return 'Published.';});
  find('[data-code-form]').onsubmit=e=>submit(e,status,async v=>{await update({action:'join',code:v.code.trim()});activate(mine);return 'Membership updated.';});
  find('[data-close-create]').onclick=()=>activate(mine);
  function openPath(){
    const id=location.pathname.split('/')[2];
    const matched=records.find(g=>g.id===id);
    roomId=matched?.id;
    activate(matched?.joined?landingView:views[0]);
    if(id&&!matched?.joined)status.textContent=matched?.pending ? 'Your request is pending. The host needs to approve it.' : matched?.readOnly ? 'This '+label+' is read-only.' : matched?.joinMode==='invite' ? 'This '+label+' is invite only. Ask the host for an invite.' : matched ? 'Join this '+label+' from Discover to open it.' : 'This '+label+' is private or unavailable. Check the link or ask the host for access.';
  }
  window.addEventListener('popstate',openPath);
  openPath();
}
