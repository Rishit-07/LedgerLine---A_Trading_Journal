import { copyText } from '../../components/button-feedback.js';
import {clubDiscussions} from '../clubs/club-discussion.js';
import {appendFormattedText} from './formatted-text.js';
import {clubInviteCode} from '../clubs/invite-route.js';
import {memberAvatar,memberName} from '../clubs/member-identity.js';
import {communityAvatar} from '../../pages/profile-picture.js';
import { node, select, button, message, submit, formatDate } from '../../pages/workspace-ui.js';
import { paginate } from '../../pages/pagination.js';
import '../../pages/community.css';

function tabs(root, labels, onChange, roomRoot, roomViews=[]) {
  const controls=labels.map(label=>{
    const control=button(label,()=>activate(label,true));
    if(roomViews.includes(label))control.dataset.roomView=label;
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
  return `<div class="community-tabs n-in" data-tabs role="group" aria-label="Mentor space views"></div><section data-directory>
      <div class="community-list-head"><label>Find a ${label}<input type="search" class="n-in" data-club-search placeholder="Name or location"></label>
      <label>Reach<select class="n-in" data-reach><option>All</option><option>Global</option><option>Local</option></select></label></div>
      <form class="ws-form" data-code-form><label>Join with code<input name="code" required autocapitalize="none" spellcheck="false"></label><button class="btn btn-secondary">Join</button></form><div class="community-grid" data-clubs></div></section>
      <section class="ws-columns" data-room hidden><div class="n-out ws-card"><label>Your ${label}<select data-room-select class="n-in"></select></label>
        <h2 data-room-title></h2><p data-room-about></p><div class="ws-stack" data-topics></div></div>
        <div class="n-out ws-card" data-compose><h2 data-compose-title></h2><form class="ws-form" data-topic-form>
        <label data-text-label>Message<textarea name="body" maxlength="600" rows="3" required></textarea></label><button class="btn btn-primary">Publish</button></form><p data-compose-note></p></div></section>`;
}

export function bindRoom(page,{data,save,uid,request,signal},{label,plural,title,goals,hostLabel,views,bindCreate,memberControls,clubFeed=false,clubUI}){
  const discover="Discover",mine="My "+plural,landingView=clubFeed?'Feed':goals;
  const clubSections=['Feed','Forum',goals,'Leaderboard','Members','Requests'];
  const discussions=clubFeed?clubDiscussions({request,update,render,say,isCurrent:id=>roomId===id&&["Feed","Forum"].includes(view)}):null;
  let linkedTopic=null;
  let records=data.groups,topics=data.topics??[],members=data.members??[],view=views[0],roomId;
  const find=q=>select(page,q),list=find('[data-clubs]'),status=find('[data-club-status]'),search=find('[data-club-search]'),reach=find('[data-reach]'),room=find('[data-room-select]');
  const form=find('[data-club-form]'),topicForm=find('[data-topic-form]');
  function moveRoom(id,targetView=landingView){
    linkedTopic=null;
    roomId=id;
    const target='/'+plural+'/'+id+(clubUI&&['Leaderboard','Requests'].includes(targetView)?'?view='+targetView.toLowerCase():'');
    if(!clubFeed||location.pathname+location.search!==target)window.history.pushState(null,'',target);
  }
  function openClub(group,targetView=landingView){
    if(clubFeed&&!group.joined && group.id!==roomId){location.assign('/clubs/'+encodeURIComponent(group.id));return;}
    moveRoom(group.id,targetView);activate(targetView);
    if(clubFeed)find('[data-room-title]').focus();
  }
  async function update(payload) {
    const next=await save(payload);Object.assign(data,next);records=next.groups;topics=next.topics??[];members=next.members??[];
    return next;
  }
  const following=new Map();
  const followControls=new Map();
  function followButton(group,person){
    const target=person.authorUid??person.uid, viewer=data.viewer?.uid??uid;
    if(!clubFeed||!group?.joined||!request||!data.followEnabled||!target||target===viewer)return null;
    const name=person.name??person.author??'this member';
    if(!following.has(target))following.set(target,Boolean(person.following));
    const control=button('Follow',async()=>{
      const enabled=!following.get(target);
      const adjacent=()=>[...(followControls.get(target)??[])].filter(b=>b.isConnected);
      adjacent().forEach(b=>b.disabled=true);
      try{
        await request('/api/community-feed','POST',{action:'follow',clubId:group.id,authorUid:target,enabled});
        following.set(target,enabled);
        window.dispatchEvent(new CustomEvent('ledgerline:author-follow',{detail:{uid:target,following:enabled,club:true}}));
        adjacent().forEach(b=>b.paintFollow());
        say(enabled?'Now following '+name+'.':'Unfollowed '+name+'.');
      }catch(error){say(error.message||'Could not update Follow.');}
      finally{adjacent().forEach(b=>b.disabled=false);}
    });
    control.classList.add('btn-sm','club-follow');control.dataset.noIcon='';
    control.paintFollow=()=>{
      const active=following.get(target);
      control.textContent=active?'Following':'Follow';
      control.setAttribute('aria-pressed',String(active));
      control.setAttribute('aria-label','Follow '+name);
    };
    control.paintFollow();
    let controls=followControls.get(target);
    if(!controls){controls=new Set();followControls.set(target,controls);}
    controls.add(control);
    return control;
  }
  if(clubFeed)window.addEventListener('ledgerline:author-follow',event=>{
    if(event.detail?.uid&&!event.detail.club)following.set(event.detail.uid,Boolean(event.detail.following));
  },{signal});
  const mayReview=group=>Boolean(group?.joined&&group.visibility==='private'&&(group.owner||data.governance?.[group.id]?.permissions?.includes('requests')));
  function joinControl(group) {
    const isPrivate=group.visibility==='private';
    const control=button(group.pending?'Request pending':isPrivate?'Request to join':'Join',async event=>{
      const trigger=event.currentTarget;trigger.disabled=true;
      try{
        const next=await update({action:'join',id:group.id});
        const joined=records.find(item=>item.id===(next.joinedClubId??group.id)&&item.joined);
        if(joined)openClub(joined);
        else render();
        say(joined?'Joined '+group.name+'.':'Request sent. Wait for approval to enter '+group.name+'.');
      }catch(error){say(error.message);trigger.disabled=false;}
    });
    control.classList.replace('btn-secondary','btn-primary');
    control.disabled=Boolean(group.pending);
    return control;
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
    const rows=records.filter(g=>(!clubFeed||view!==discover||g.visibility==='public'||g.joined||g.pending) && (view!==mine||g.joined) && (reach.value==='All'||(reach.value==='Local')===Boolean(g.location)) && (g.name+' '+g.location).toLowerCase().includes(term));
    if(clubUI){
      const personal=view===mine;
      const owned=rows.filter(g=>g.owner).length;
      if(personal)rows.sort((a,b)=>Number(Boolean(b.owner))-Number(Boolean(a.owner)));
      find('[data-club-directory-kicker]').textContent=personal?'My communities':'Explore communities';
      find('[data-club-directory-title]').textContent=personal?'Clubs you manage and follow':'Find a place to contribute';
      find('[data-club-directory-count]').textContent=personal?owned+' managed · '+(rows.length-owned)+' joined':rows.length+' '+(rows.length===1?'club':'clubs');
      list.dataset.clubDirectory=personal?'personal':'discover';
    }
    clubUI?.memberPreviews?.clear();
    list.replaceChildren(...rows.map(g=>{
      const article=node('article','','n-out ws-card community-person');
      const head=node('header'),mark=communityAvatar(g.name);head.append(mark,node('h2',g.name));
      clubUI?.decorateImage?.(mark,g);
      if(clubUI){
        article.classList.add('club-discovery-card');
        article.dataset.clubCardState=g.owner?'managed':g.joined?'joined':'discover';
        const cover=node('div','','club-card-banner');
        const tags=node('div','','club-card-tags');
        tags.append(node('span',g.visibility==='private'?'Private':'Public','club-pill club-visibility'));
        if(g.owner||g.joined)tags.append(node('span',g.owner?'You manage':'Joined','club-pill'));
        cover.append(tags);article.append(cover);
        clubUI.decorateCover?.(cover,g);
      }
      article.append(head,node('p',g.description),node('small',[g.location||'Global',g.members+' member'+(g.members===1?'':'s'),g.owner?'Host':g.joined?'Member':''].filter(Boolean).join(' · ')));
      if(clubUI?.memberPreviews&&Number(g.members)>0){
        const preview=node('div','','club-members-preview');
        clubUI.memberPreviews.decorate(preview,g,g.joined?members.filter(m=>m.groupId===g.id):[]);
        article.append(preview);
      }
      const actions=node('div','','ws-actions');
      if(clubFeed&&!g.joined){
        const open=button('View club',()=>openClub(g));
        open.setAttribute('aria-label','View club: '+g.name);
        actions.append(open,joinControl(g));
        if(g.pending)actions.append(node('small','Waiting for owner approval.'));
        article.append(actions);return article;
      }
      if(g.joined) {
        const open=button('Open '+label,()=>openClub(g));
        if(clubFeed)open.setAttribute('aria-label','Open club: '+g.name);
        if(clubUI&&g.owner)open.classList.replace('btn-secondary','btn-primary');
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
  let eventsFor=null;
  /** Upcoming events for this club, next to its members and rules. Hidden when there are none and the viewer is not the host. */
  async function paintClubEvents(group){
    const box=find('[data-club-events]'),list=find('[data-club-events-list]');
    if(!box)return;
    if(!clubUI||!group?.joined||!request){box.hidden=true;return;}
    eventsFor=group.id;
    let events=[];
    try{events=(await request('/api/events?scope=club&clubId='+encodeURIComponent(group.id),'GET')).events??[];}catch{events=[];}
    if(eventsFor!==group.id||signal?.aborted)return;
    list.replaceChildren();
    const when=new Intl.DateTimeFormat(undefined,{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
    for(const e of events){
      const a=node('a','','club-event-link');a.href='/e/'+encodeURIComponent(e.slug);
      a.append(node('strong',e.title),node('small',[when.format(new Date(e.startsAt)),e.going?e.going+' going':''].filter(Boolean).join(' · ')));
      list.append(a);
    }
    if(!events.length)list.append(node('p','No events planned yet.'));
    if(group.owner){const host=node('a','Host an event','btn btn-secondary');host.href='/events/new';list.append(host);}
    box.hidden=!events.length&&!group.owner;
  }
  function clubContext(group,roster){
    paintClubEvents(group);
    const context=find('[data-club-context]');
    const mark=find('[data-club-mark]');
    const meta=find('[data-club-meta]');
    const initials=group?.name.trim().split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]).join('').toUpperCase();
    mark.textContent=initials??'';
    clubUI?.decorateImage?.(mark,group);
    meta.textContent=group?[group.location||'Global',group.members+' '+(group.members===1?'member':'members'),...(clubUI?[]:[group.visibility==='private'?'Private club':'Public club',group.owner?'You host this club':'You’re a member'])].join(' · '):'';
    if(clubUI){
      const badges=find('[data-club-identity-tags]');
      badges.replaceChildren();
      if(group)badges.append(node('span',group.owner?'You manage this club':group.joined?'Joined':group.pending?'Request pending':'Visitor','club-pill'),node('span',group.visibility==='private'?'Private':'Public','club-pill club-pill-surface'));
    }
    const openMembers=!group?.joined||view==='Members'?null:()=>{activate('Members');find('[data-club-stream-title]').focus();};
    if(clubUI?.avatarStack){
      const header=find('[data-club-header-members]');
      header.replaceChildren();
      if(group?.joined)header.append(clubUI.avatarStack({group,roster,onOpen:openMembers}));
      else if(group?.visibility==='public')clubUI.memberPreviews?.decorate(header,group,[]);
      context.replaceChildren();
      context.hidden=!group?.code;
      const rules=find('[data-club-room-rules]');
      const custom=data.governance?.[group?.id]?.rules??[];
      rules.replaceChildren();
      if(custom.length){
        const list=node('ul','','club-room-rule-list');
        for(const rule of custom)list.append(node('li',rule));
        rules.append(list);
      }else rules.append(node('p','Share how you plan, trade and review. Keep tips, trade calls and paid signals out of the discussion.'));
    }else {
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
      if(group&&openMembers)context.append(button('View members',openMembers));
    }
    if(group?.code){
      const invite=node('div','','club-invite');
      const code=node('code',group.code);
      const copy=button('Copy invite code',async()=>{
        status.textContent=(await copyText(group.code,copy))?'Invite code copied.':'Select and copy the invite code shown in Club members.';
      });
      invite.append(node('strong','Club invite code'),code,copy);
      if(clubUI?.shareInvite)invite.append(button('Share invite',()=>clubUI.shareInvite(group)));
      context.append(invite);
    }
  }
  function paintRoom() {
    const mine=records.filter(g=>g.joined);
    const group=(clubFeed&&roomId?records.find(g=>g.id===roomId):mine.find(g=>g.id===roomId))??mine[0];roomId=group?.id;
    room.replaceChildren(...mine.map(g=>new Option(g.name,g.id)));
    if(group&&!group.joined&&clubFeed)room.add(new Option(group.name,group.id),0);
    if(group)room.value=group.id;
    room.disabled=!group||mine.length===0;
    find('[data-room-title]').textContent=group?.name??'Join a '+label+' first';
    find('[data-room-about]').textContent=group?.description??'Your shared discussions and goals appear here.';
    const feed=find('[data-topics]');
    const about=find('[data-room-about]');
    if(!clubFeed&&group?.code)about.append(node('small','Invite code: '+group.code));
    if(group?.readOnly)about.append(node('strong',clubFeed?'Read-only club':'Read-only · Mentor plan inactive'));
    if(group && memberControls)memberControls({group,about,action});
    const roster=members.filter(m=>m.groupId===roomId);
    if(clubUI){
      const acts=find('[data-club-join-actions]');
      acts.replaceChildren();
      if(group?.joined)acts.append(node('span','Joined','club-pill club-pill-surface'));
      else if(group)acts.append(joinControl(group));
      if(group?.code&&clubUI.shareInvite)acts.append(button('Invite',()=>clubUI.shareInvite(group)));
      for(const control of page.querySelectorAll('[data-room-view]')){
        const key=control.dataset.roomView;
        control.hidden=key==='Requests'?!mayReview(group):(!group?.joined&&(key!=='Feed'&&(key!=='Forum'||group?.visibility!=='public')));
      }
      const board=find('[data-club-leaderboard]');
      const showing=view==='Leaderboard';
      board.hidden=!showing;
      find('[data-club-room-stream]').hidden=showing;
      if(showing){
        find('[data-compose]').hidden=true;
        board.replaceChildren(group?clubUI.leaderboard(group):message('Join a club to see its leaderboard.'));
      }else board.replaceChildren();
    }
    if(clubFeed){
      const streamTitle=find('[data-club-stream-title]');
      streamTitle.tabIndex=-1;
      streamTitle.textContent={Feed:'Club feed',Forum:'Discussions',[goals]:'Club challenges',Leaderboard:'Club leaderboard',Members:'Members',Requests:'Join requests'}[view];
      find('[data-club-stream-note]').textContent=view==='Feed'?(group?.joined?'Most recent first':group?.visibility==='public'?'Read-only until you join':''):(view==='Forum'&&!group?.joined?'Read-only until you join':'');
      clubContext(group,roster);
    }
    if(view==='Leaderboard')return;
    find('[data-compose]').hidden=view==='Members'||view==='Requests'||(clubFeed&&!group?.joined);
    if(clubFeed&&!group?.joined&&group?.visibility!=='public'){
      feed.replaceChildren(message(group?.pending?'Your request is pending. Only approved members can see this club’s discussions.':'This club is private. Request to join to read discussions and post.'));
      return;
    }
    if(view==='Members'||view==='Requests'){
      const governance=data.governance?.[group?.id];
      if(view==='Requests')feed.replaceChildren();
      else if(clubUI?.governancePanel){
        feed.replaceChildren(clubUI.governancePanel({group,roster,governance,enabled:data.governanceEnabled,uid,update,render,status:say,followButton:member=>followButton(group,member)}));
      }else{
        feed.replaceChildren(...roster.map(member=>{
          const item=node('article','','community-member n-in');
          item.append(communityAvatar(member.name,member.avatar),node('strong',member.name),node('small',member.host?hostLabel:'Member'));
          if(member.adherence!=null)item.append(node('small',member.adherence+'% rules followed'));
          return item;
        }));
      }
      const canReview=!clubUI||(view==='Requests'&&mayReview(group));
      const pendingRequests=canReview?(data.requests??[]).filter(r=>r.groupId===roomId):[];
      for(const pending of pendingRequests){
        const row=node('article','','community-request-card n-in');
        const info=node('div','','community-request-info');
        info.append(communityAvatar(pending.name),node('strong',pending.name),node('span','Request pending','community-status-pill'));
        const btns=node('div','','ws-actions');
        const approveBtn=action(clubFeed?'Accept':'Approve',{action:'approve',id:roomId,member:pending.member},'Request approved.');
        approveBtn.className='btn btn-primary';
        const declineBtn=action(clubFeed?'Reject':'Decline',{action:'decline',id:roomId,member:pending.member},'Request declined.');
        declineBtn.className='btn btn-danger';
        btns.append(approveBtn,declineBtn);
        row.append(info,btns);
        feed.append(row);
      }
      if(clubFeed&&!clubUI?.governancePanel&&!roster.length&&!pendingRequests.length)feed.append(message('No members to show.'));
      if(view==='Requests'&&!pendingRequests.length)feed.append(message('No pending requests.'));
      paginate(feed,view,6,roomId+view);return;
    }
    const isGoal=view===goals,isFeed=clubFeed&&view==='Feed';
    const canPost=Boolean(group && (!clubFeed||group.joined) && !group.readOnly && (isFeed||view==='Forum'||group.owner));
    topicForm.hidden=!canPost;find('[data-compose-title]').textContent=isGoal?'Set a process goal':view==='Announcements'?'Announcement':isFeed?'Start a post':'Start a discussion';
    find('[data-compose-note]').textContent=!group?'Join from Discover to take part.':clubFeed&&group.readOnly?'You can read club updates, but posting is unavailable.':isGoal&&!group.owner?'The host sets goals. Members can check in on each one.':'';
    if(clubUI)topicForm.hidden=!isGoal||!canPost;
    if(clubFeed){
      find('[data-text-label]').textContent=isGoal?'What’s the challenge?':'What did you learn from your trading process?';
      topicForm.elements.body.placeholder=isGoal?'Give members one clear habit to practice…':'Share a reflection, question or routine…';
      topicForm.querySelector('button').textContent=isGoal?'Post challenge':'Post';
    }
    const items=topics.filter(t=>t.groupId===roomId && (isFeed?['goal','discussion'].includes(t.kind):t.kind===(isGoal?'goal':view==='Announcements'?'announcement':'discussion')));
    if(isFeed)items.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
    renderTopics(feed,items);
    if(group&&!items.length)feed.append(message(isFeed?'No posts yet. Share a reflection to start the conversation.':isGoal?(clubFeed?'No challenges yet. The host can post one here.':'No goals set yet.'):'No discussions yet.'));
    paginate(feed,view,4,roomId+view,linkedTopic?items.findIndex(t=>String(t.id)===linkedTopic):-1);
  }
  function renderTopics(feed,items){
    feed.replaceChildren(...items.map(t=>{
      const group=records.find(g=>g.id===t.groupId);
      const card=node('article','',clubFeed?'n-out general-post club-discussion-card':'n-in community-topic');
      if(clubFeed&&t.format==='article')card.classList.add('community-reading-card');
      const author=node('div','',clubFeed?'general-byline':'community-byline');
      author.append(clubFeed?memberAvatar(t.author,t.avatar,t.portfolioSlug,group?.joined?t.authorUid:null):communityAvatar(t.author,t.avatar));
      if(clubFeed){
        card.dataset.clubTopic=t.id;
        card.tabIndex=-1;
        const byline=node('div','','general-author-box');
        const identity=node('div','','club-byline-identity');
        identity.append(memberName(t.author,t.portfolioSlug));
        const follow=followButton(group,t);
        if(follow)identity.append(follow);
        byline.append(identity,node('small',formatDate(t.createdAt)));
        author.append(byline);
        if(t.kind==='goal'||t.format==='article')card.append(node('span',t.kind==='goal'?'Challenge':'Article','club-topic-kind'));
      }else author.append(node('small',t.author+' · '+formatDate(t.createdAt)));
      card.append(author);
      if(clubUI&&t.format==='article'&&t.title)card.append(node('h3',t.title,'club-article-title'));
      if(t.body)card.append(clubFeed?appendFormattedText(node('p','','general-post-text'),t.body,{hashtags:group?.visibility==='public'}):node('p',t.body));
      if(clubUI)clubUI.decorate(card,t);
      if(t.kind==='goal' && group && (!clubFeed||group.joined) && !group.readOnly) {
        const progress=node('progress');progress.max=group.members||1;progress.value=t.completions;progress.setAttribute('aria-label','Member check-ins');
        const checkLabel=node('label','','community-check-row');
        const checkInput=node('input');checkInput.type='checkbox';checkInput.checked=Boolean(t.checked);
        const checkBtn=action(t.checked?'Undo check-in':'Mark complete',{action:t.checked?'uncheck':'check',id:t.groupId,topicId:t.id},'Check-in updated.');
        checkInput.onchange=()=>checkBtn.click();
        checkLabel.append(checkInput,node('span',t.checked?'Checked in':'Mark complete'));
        card.append(progress,node('small',t.completions+' of '+group.members+' checked in'),checkLabel);
      } else if(t.kind==='discussion'&&clubFeed&&group) {
        const actions=[];
        if(clubUI&&group?.joined&&!group.readOnly&&t.authorUid){
          const viewer=data.viewer?.uid??uid, governance=data.governance?.[group.id];
          const roster=members.filter(member=>member.groupId===group.id);
          const author=roster.find(member=>member.uid===t.authorUid);
          const own=t.authorUid===viewer, viewerPriority=roster.find(member=>member.uid===viewer)?.priority??0;
          if(own||group.owner||(governance?.permissions?.includes('remove')&&!author?.host&&viewerPriority>(author?.priority??0))){
            const label=own?'Delete post':'Remove post';
            const remove=button(label,async event=>{
              if(!confirm(label+(t.title?' “'+t.title+'”':'')+'? The post and its replies will be removed.'))return;
              const control=event.currentTarget;control.disabled=true;
              try{
                await update({action:'post_remove',id:t.groupId,topicId:t.id});
                render();
                find('[data-club-stream-title]')?.focus();
                say(own?'Post deleted.':'Post removed.');
              }catch(error){say(error.message);control.disabled=false;}
            });
            remove.classList.add('general-feed-action','club-remove-post');actions.push(remove);
          }
        }
        if(clubFeed&&group?.joined&&data.likesEnabled&&!data.socialEnabled){
          const like=button('Like · '+t.likes,async event=>{
            const control=event.currentTarget;control.disabled=true;
            try{
              await update({action:'reaction',id:t.groupId,topicId:t.id,liked:!t.liked});
              render();
              if(roomId===t.groupId)Array.from(feed.children).find(item=>item.dataset.clubTopic===String(t.id))?.querySelector('.club-like')?.focus();
              status.textContent=t.liked?'Like removed.':'Post liked.';
            }catch(error){status.textContent=error.message;control.disabled=false;}
          });
          like.classList.add('general-feed-action','club-like');like.setAttribute('aria-label','Like post, '+t.likes+' '+(t.likes===1?'like':'likes'));
          like.setAttribute('aria-pressed',String(Boolean(t.liked)));
          if(group.readOnly)like.disabled=true;
          actions.unshift(like);
        }
        discussions.paint(card,{topic:t,group,data,followButton:person=>followButton(group,person),actions});
      } else if(t.kind==='discussion'){
        const thread=node('details');
        thread.append(node('summary','Replies ('+t.replies.length+')'));
        const replies=node('div');thread.append(replies);
        t.replies.forEach(r=>{
          const line=node('p','','community-byline');
          line.append(communityAvatar(r.author,r.avatar),node('strong',r.author),' · '+r.body);
          replies.append(line);
        });
        paginate(replies,'Discussion replies',4);
        const reply=node('form','','ws-form');const field=node('textarea');field.name='body';field.required=true;field.maxLength=600;field.setAttribute('aria-label','Reply');const send=node('button','Reply','btn btn-secondary');reply.append(field,send);
        reply.addEventListener('submit',e=>submit(e,status,async v=>{
          await update({action:'reply',id:t.groupId,topicId:t.id,body:v.body});
          render();
          return 'Reply added.';
        }));if(!group.readOnly&&(!clubFeed||group.joined))thread.append(reply);card.append(thread);
      }
      return card;
    }));
  }
  function say(text){status.textContent=text;}
  function render(){
    followControls.clear();
    if(view==='Create')syncGate();
    if(view!==discover&&view!==mine)clubUI?.memberPreviews?.clear();
    const listing=view===discover||view===mine,creating=view==='Create',home=clubUI&&view==='Home',myPosts=clubUI&&view==='My posts';
    if(clubUI){find('[data-club-home]').hidden=!home;find('[data-club-my-posts]').hidden=!myPosts;}
    find('[data-directory]').hidden=!listing;find('[data-create]').hidden=!creating;find('[data-room]').hidden=Boolean(listing||creating||home||myPosts);
    if(listing)directory();else if(!creating&&!home&&!myPosts)paintRoom();
    if(clubUI)clubUI.paint({data,group:clubSections.includes(view)?records.find(g=>g.id===roomId):null,view,openClub,update,render,say});
  }
  const activate=tabs(find('[data-tabs]'),views,(v,fromControl)=>{
    if(clubFeed&&fromControl)linkedTopic=null;
    if(clubFeed&&fromControl&&v==='My posts'){
      if(location.pathname+location.search!=='/clubs?view=mine')window.history.pushState(null,'','/clubs?view=mine');
    }else if(clubFeed&&fromControl&&!clubSections.includes(v)&&(location.pathname.split('/')[2]||location.search))window.history.pushState(null,'','/'+plural);
    else if(clubUI&&fromControl&&roomId&&clubSections.includes(v)){
      const target='/'+plural+'/'+roomId+(['Leaderboard','Requests'].includes(v)?'?view='+v.toLowerCase():'');
      if(location.pathname+location.search!==target)window.history.pushState(null,'',target);
    }
    view=v;render();
    if(clubFeed&&fromControl&&v==='Create')form.elements.name.focus();
  },clubFeed?find('[data-room-tabs]'):null,clubSections);
  const startButton=find('[data-start]');if(startButton)startButton.onclick=()=>{activate('Create');form.elements.name.focus();};   // spaces replace this button with a link to Mentorship
  search.oninput=directory;reach.onchange=directory;room.onchange=()=>{
    if(clubFeed)moveRoom(room.value,view);else roomId=room.value;
    if(clubUI)render();else paintRoom();
  };
  if(clubUI){
    find('[data-club-go-discover]').onclick=()=>{activate(discover);search.focus();};
    find('[data-club-go-mine]').onclick=()=>{activate(mine);search.focus();};
    find('[data-club-go-create]').onclick=()=>{activate('Create');form.elements.name.focus();};
    find('[data-club-room-directory]').onclick=()=>{activate(discover,true);search.focus();};
    find('[data-club-go-leaderboard]').onclick=()=>{
      const mine=records.filter(g=>g.joined);
      const group=mine.find(g=>g.owner)??mine[0];
      if(group){openClub(group,'Leaderboard');return;}
      activate(discover);status.textContent='Join a club before opening its leaderboard.';search.focus();
    };
  }
  const syncGate=bindCreate({page,form,status,data,update,created:()=>{form.reset();activate(mine);}}) ?? (()=>{});
  topicForm.onsubmit=e=>submit(e,status,async v=>{await update({action:view===goals?'goal':view==='Announcements'?'announcement':'discussion',id:roomId,body:v.body});topicForm.reset();render();return 'Published.';});
  const codeForm=find('[data-code-form]');
  const codeField=codeForm.elements.code;
  codeForm.onsubmit=e=>submit(e,status,async v=>{
    const next=await update({action:'join',code:v.code.trim()});
    if(clubFeed&&clubInviteCode(location.hash)){
      history.replaceState(null,'',location.pathname+location.search);
      codeField.value=lastLinkCode='';
    }
    if(clubFeed){
      const joined=records.find(g=>g.id===next.joinedClubId&&g.joined);
      if(joined){openClub(joined);return 'Joined '+joined.name+'.';}
      const pending=records.find(g=>g.id===next.requestedClubId&&g.pending);
      if(pending){moveRoom(pending.id);activate(landingView);return 'Request sent. The owner needs to approve it.';}
    }
    activate(mine);return 'Membership updated.';
  });
  find('[data-close-create]').onclick=()=>activate(mine);
  let lastLinkCode='';
  function openPath(){
    if(signal && clubFeed && location.pathname!=='/clubs' && !location.pathname.startsWith('/clubs/')) return;
    const invite=clubFeed&&location.pathname==='/clubs'?clubInviteCode(location.hash):'';
    if(invite){
      codeField.value=lastLinkCode=invite;
      activate(discover);
      status.textContent='Club invite ready. Select Continue to proceed.';
      codeField.focus({preventScroll:true});
      return;
    }
    if(lastLinkCode&&codeField.value===lastLinkCode){
      codeField.value='';
      if(status.textContent==='Club invite ready. Select Continue to proceed.')status.textContent='';
    }
    lastLinkCode='';
    const id=location.pathname.split('/')[2];
    const matched=records.find(g=>g.id===id);
    roomId=matched?.id;
    const params=new URLSearchParams(location.search), linked=params.get('view'), topic=params.get('topic');
    linkedTopic=clubFeed&&matched&&/^[1-9][0-9]{0,18}$/.test(topic??'')?topic:null;
    activate(matched&&(clubFeed||matched.joined)?(matched.joined&&linked==='leaderboard'?'Leaderboard':linked==='requests'&&mayReview(matched)?'Requests':matched.joined&&linked==='challenges'?goals:landingView):id&&clubUI?discover:clubUI&&linked==='mine'?'My posts':views[0]);
    if(linkedTopic){
      const target=Array.from(find('[data-topics]').children).find(item=>item.dataset.clubTopic===linkedTopic);
      if(target)requestAnimationFrame(()=>{if(target.isConnected&&!target.classList.contains('off-list-page'))target.focus();});
    }
    if(id&&!matched)status.textContent='This '+label+' is private or unavailable. Check the link or ask the host for access.';
    else if(clubFeed&&matched&&!matched.joined&&matched.visibility==='public')status.textContent='Public discussions are open to read. Join the club to post or reply.';
  }
  window.addEventListener('popstate',openPath,{signal});
  openPath();
}
