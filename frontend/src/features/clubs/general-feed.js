import { appendFormattedText, formattedParts, normalizeHashtag } from '../community/formatted-text.js';
import { memberAvatar, memberName } from './member-identity.js';
import { node, button, formatDate } from '../../pages/workspace-ui.js';
import { encodeUpload, fileProblem } from './media.js';
import './general-feed.css';

const endpoint='/api/community-feed';
const categories=[['latest','Latest'],['following','Following'],['popular','Popular'],['unanswered','Unanswered'],['saved','Saved']];
const typeLabels={blog:'Blog',article:'Article',question:'Question',milestone:'Milestone',announcement:'Announcement'};
const safeTypes=new Set(['image/jpeg','image/png','image/webp','video/mp4','video/webm']);
const reactionSet=[['helpful','Helpful'],['insightful','Insightful'],['well_said','Well said'],['agree','Agree']];
const sorts=[['best','Best'],['new','Newest'],['old','Oldest']];
const icons={
  like:'M20.8 8.6c0 4.3-5.1 7.8-8.8 10.4-3.7-2.6-8.8-6.1-8.8-10.4A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8.8 1.6Z',
  reply:'M20 11.5a7.9 7.9 0 0 1-8 7.7 8.7 8.7 0 0 1-3.5-.8L4 20l1.1-4.2A7.4 7.4 0 0 1 4 11.5a8 8 0 0 1 16 0Z',
  save:'M6 4h12v16l-6-4-6 4z',
  arrow:'M19 12H5m7-7-7 7 7 7',
  up:'M6 15l6-6 6 6',
  down:'M6 9l6 6 6-6',
  collapse:'M5 12h14',
  expand:'M12 5v14M5 12h14',
  file:'M7 3h7l5 5v13H7zM14 3v5h5',
};
const ns='http://www.w3.org/2000/svg';
function actionIcon(key){
  const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(ns,'path');path.setAttribute('d',icons[key]);svg.append(path);return svg;
}
const when=value=>{
  const date=new Date(value);
  return value&&Number.isFinite(date.getTime())?formatDate(value):'';
};
const numeral=new Intl.NumberFormat('en');
const tally=(value,single,plural=single+'s')=>numeral.format(Number(value)||0)+' '+(Number(value)===1?single:plural);
const query=params=>endpoint+'?'+new URLSearchParams(params);
const postId=id=>String(id??'');
const pageEvent=(uid,following)=>window.dispatchEvent(new CustomEvent('ledgerline:author-follow',{detail:{uid,following}}));
const own=(item,viewer)=>Boolean(item.you||(viewer?.uid&&item.authorUid===viewer.uid));

export function bindGeneralFeed({host,request,openComposer,onThreadChange,onAvailability}){
  let selectedTag=normalizeHashtag(new URLSearchParams(window.location.search).get('tag')),hashtags=[];
  let filter=selectedTag?'popular':'latest',page=1,hasMore=false,posts=[],viewer=null,available=true,started=false,dead=false,generation=0;
  let threadId='',detail=null,replyPage=1,hasMoreReplies=false,replies=[],replyParent=null,social=false,repliesMedia=false,replySort='best';
  const collapsed=new Set();
  let returnFocus;
  const busy=new Set();
  const root=node('section','','general-feed');
  root.setAttribute('aria-label','General community feed');
  const toolbar=node('div','','n-out general-filter-bar');
  toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','Filter the general feed');
  const filterButtons=new Map(categories.map(([key,label])=>{
    const item=button(label,()=>{if(filter!==key){filter=key;selectedTag='';void loadFeed();}});
    item.classList.add('general-filter');toolbar.append(item);return [key,item];
  }));
  const topicPanel=node('section','','n-out general-popular-tags');
  topicPanel.setAttribute('aria-label','Popular hashtags');
  const announcer=node('p','','general-feedback');announcer.setAttribute('role','status');
  const body=node('div','','general-feed-body');
  root.append(toolbar,topicPanel,announcer,body);host.replaceChildren(root);

  function announce(message){announcer.textContent=message;}
  function control(label,callback,key,pressed){
    const item=button(label,callback);item.classList.add('general-feed-action');
    if(key)item.prepend(actionIcon(key));
    if(pressed!=null)item.setAttribute('aria-pressed',String(Boolean(pressed)));
    return item;
  }
  function stateCard(title,description,action){
    const section=node('section','','n-out general-state');
    section.append(node('h3',title));
    if(description)section.append(node('p',description));
    if(action)section.append(action);
    return section;
  }
  function stateError(retry){
    return stateCard('This view couldn’t load','Check your connection and try again.',control('Retry',retry));
  }
  function setFilterState(){
    toolbar.hidden=Boolean(threadId)||!available;
    topicPanel.hidden=Boolean(threadId)||!available||filter!=='popular';
    for(const [key,item] of filterButtons)item.setAttribute('aria-pressed',String(filter===key));
  }
  function showHashtag(tag){
    const next=normalizeHashtag(tag);
    if(!threadId&&filter==='popular'&&next===selectedTag)return;
    filter='popular';selectedTag=next;
    if(threadId){
      threadId='';detail=null;replyParent=null;replies=[];returnFocus=undefined;
      onThreadChange?.(null);
    }
    return loadFeed({focusTags:true});
  }
  function renderHashtags(){
    topicPanel.hidden=Boolean(threadId)||!available||filter!=='popular';
    topicPanel.replaceChildren();
    if(topicPanel.hidden)return;
    const heading=node('h3','Popular hashtags');heading.tabIndex=-1;
    const list=node('div','','general-hashtag-list');
    const all=button('All posts',()=>showHashtag(''));all.classList.add('general-hashtag-chip');
    all.setAttribute('aria-pressed',String(!selectedTag));
    list.append(all);
    const entries=hashtags.slice();
    if(selectedTag&&!entries.some(entry=>entry.tag===selectedTag))entries.unshift({tag:selectedTag,count:null});
    for(const entry of entries){
      const tag=normalizeHashtag(entry?.tag);
      if(!tag)continue;
      const count=Number(entry.count);
      const chip=button('#'+tag,()=>showHashtag(tag));chip.classList.add('general-hashtag-chip');
      chip.setAttribute('aria-pressed',String(selectedTag===tag));
      if(count>0){chip.append(node('span',numeral.format(count),'general-hashtag-count'));chip.setAttribute('aria-label','#'+tag+', '+tally(count,'post'));}
      list.append(chip);
    }
    topicPanel.append(heading,list);
    if(!entries.length)topicPanel.append(node('p','Hashtags appear here as traders use them in posts.'));
  }
  function formatted(tag,value,classes){
    return appendFormattedText(node(tag,'',classes),value,{onHashtag:showHashtag});
  }
  function restoreFocus(key,id){
    if(!key)return;
    const safeId=CSS.escape(postId(id));
    const place=body.querySelector(`[data-general-id="${safeId}"] [data-general-op="${key}"]`);
    if(place)place.focus({preventScroll:true});
  }
  function operation(item,key,callback,icon,pressed,label){
    const ctl=control(label,event=>void mutate(item,key,event.currentTarget,callback),icon,pressed);
    ctl.dataset.generalOp=key;
    return ctl;
  }
  async function mutate(item,key,trigger,action){
    const task=key+':'+item.id;
    if(busy.has(task))return;
    busy.add(task);trigger.disabled=true;
    const origin=threadId;
    try{
      const message=await action();
      if(dead)return;
      await refresh({quiet:true});
      if(origin===threadId)restoreFocus(key,item.id);
      if(message)announce(message);
    }catch(error){if(!dead)announce(error?.message||'Couldn’t save that change. Try again.');}
    finally{busy.delete(task);trigger.disabled=false;}
  }
  function identity(item,authorActions=false){
    const header=node('header','','general-byline');
    const details=node('div','','general-author-box');
    const name=memberName(item.author,item.portfolioSlug);
    const date=node('small',when(item.createdAt));
    const identityLine=node('div','','club-byline-identity');identityLine.append(name);
    details.append(identityLine,date);header.append(memberAvatar(item.author,item.avatar,item.portfolioSlug),details);
    if(authorActions&&!own(item,viewer)&&item.authorUid){
      const label=item.following?'Following':'Follow';
      const follow=operation(item,'follow',async()=>{
        await request(endpoint,'POST',{action:'follow',authorUid:item.authorUid,enabled:!item.following});
        pageEvent(item.authorUid,!item.following);
        return item.following?'Author unfollowed.':'Author followed.';
      },null,item.following,label);
      follow.setAttribute('aria-label',(item.following?'Unfollow ':'Follow ')+(item.author||'this author'));
      follow.classList.add('club-follow');
      identityLine.append(follow);
    }
    return header;
  }
  function media(item,reply=false){
    const box=node('div','','general-attachment');
    const note=node('p','','general-inline-status');note.setAttribute('role','status');
    const doc=item.mediaType==='application/pdf';
    const video=item.mediaType?.startsWith('video/');
    const load=control(doc?'Download '+(item.fileName||'document.pdf'):video?'Load video':'Show attachment',async()=>{
      load.disabled=true;note.textContent='Loading…';
      try{
        const {type,data}=await request(query(reply?{replyMedia:item.id}:{media:item.id}),'GET');
        const clean=typeof data==='string'?data.replace(/\s+/g,''):'';
        if(!(safeTypes.has(type)||type==='application/pdf')||!clean||clean.length>8*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(clean))throw Error('Attachment unavailable.');
        if(!box.isConnected)return;
        if(type==='application/pdf'){
          // Documents are only ever downloaded, never opened inside the page.
          const bytes=Uint8Array.from(atob(clean),ch=>ch.charCodeAt(0));
          const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
          const link=node('a');link.href=url;link.download=(item.fileName||'document.pdf').replace(/[^\w .()+-]/g,'');
          document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
          note.textContent='Downloaded.';load.disabled=false;return;
        }
        const display=node(type.startsWith('video/')?'video':'img');
        display.src='data:'+type+';base64,'+clean;
        if(display.tagName==='VIDEO'){display.controls=true;display.preload='metadata';display.playsInline=true;}
        else{display.alt='Image shared by '+(item.author||'a LedgerLine member');display.loading='lazy';}
        box.replaceChildren(display);
      }catch{note.textContent='Could not load the attachment. Try again.';load.disabled=false;}
    },doc?'file':null);
    if(!doc&&!video)load.textContent='Show image';
    box.append(load,note);return box;
  }
  function votes(item,target){
    const box=node('div','','general-votes');box.setAttribute('role','group');box.setAttribute('aria-label','Vote on this '+target);
    const cast=value=>async()=>{await request(endpoint,'POST',{action:'vote',target,id:item.id,value:item.myVote===value?0:value});return '';};
    const up=operation(item,'up',cast(1),'up',item.myVote===1,'');up.setAttribute('aria-label','Upvote');
    const down=operation(item,'down',cast(-1),'down',item.myVote===-1,'');down.setAttribute('aria-label','Downvote');
    const score=node('strong',numeral.format(Number(item.score)||0),'general-score');score.setAttribute('aria-label','Score '+(Number(item.score)||0));
    box.append(up,score,down);return box;
  }
  function reactionBar(item,target){
    const row=node('div','','general-reactions');row.setAttribute('role','group');row.setAttribute('aria-label','Reactions');
    for(const [key,label] of reactionSet){
      const mine=(item.myReactions??[]).includes(key),count=Number(item.reactions?.[key])||0;
      const chip=operation(item,'react-'+key,async()=>{await request(endpoint,'POST',{action:'react',target,id:item.id,reaction:key,enabled:!mine});return '';},null,mine,label+(count?' · '+count:''));
      chip.classList.add('general-reaction');chip.setAttribute('aria-label',label+', '+tally(count,'person','people')+(mine?', selected':''));
      row.append(chip);
    }
    return row;
  }
  function confirmRemoval(title,description,commit,trigger){
    const dialog=node('dialog','','n-out general-remove-dialog');dialog.setAttribute('aria-label',title);
    const buttons=node('div','','general-actions');
    buttons.append(button('Cancel',()=>dialog.close()),button('Delete',()=>{dialog.close();void commit();}));
    buttons.lastChild.classList.replace('btn-secondary','btn-danger');
    dialog.append(node('h3',title),node('p',description),buttons);
    dialog.addEventListener('close',()=>{dialog.remove();if(trigger?.isConnected)trigger.focus();},{once:true});
    root.append(dialog);dialog.showModal();buttons.firstChild.focus();
  }
  function deletePost(item,trigger){
    confirmRemoval('Delete this post?','This removes the post and its replies from the general feed.',()=>mutate(item,'delete',trigger,async()=>{
      await request(endpoint,'POST',{action:'delete_post',id:item.id});
      if(threadId===postId(item.id)){threadId='';detail=null;onThreadChange?.(null);}
      return 'Post deleted.';
    }),trigger);
  }
  function postCard(item,full=false){
    const article=node('article','','n-out general-post');article.dataset.generalId=postId(item.id);
    article.append(identity(item,true));
    if(item.kind&&typeLabels[item.kind]||item.topic){
      const line=node('div','','general-tags');
      if(typeLabels[item.kind])line.append(node('span',typeLabels[item.kind],'general-type'));
      if(item.topic)line.append(node('span',item.topic,'general-topic'));
      article.append(line);
    }
    if(item.title){
      if(full)article.append(formatted('h2',item.title,'general-post-title'));
      else if(formattedParts(item.title).some(part=>part.href||part.tag)){
        article.append(formatted('h3',item.title,'general-post-title'));
        const show=control('Open discussion',()=>openThread(item.id,{trigger:show}));
        article.append(show);
      }
      else {
        const title=node('h3','','general-post-title');
        const show=button(item.title,()=>openThread(item.id,{trigger:show}));
        show.className='general-title-link';title.append(show);article.append(title);
      }
    }else if(full)article.append(node('h2','Community post','general-post-title'));
    if(item.subtitle)article.append(formatted('p',item.subtitle,'general-subtitle'));
    const text=item.body??'';
    if(text){
      const preview=!full&&text.length>420;
      const clipped=preview?text.match(/^[\s\S]{1,420}(?=\s|$)/u)?.[0]:text;
      if(clipped){
        const copy=formatted('p',preview?clipped.trimEnd():clipped,'general-post-text');
        if(preview)copy.append('…');
        article.append(copy);
      }
      if(preview){
        const read=control(['article','blog'].includes(item.kind)?'Read article':'Read more',()=>openThread(item.id,{trigger:read}));
        article.append(read);
      }
    }
    if(item.mediaType)article.append(media(item));
    const actions=node('div','','general-actions');
    const like=operation(item,'like',async()=>{
      await request(endpoint,'POST',{action:'like',id:item.id,enabled:!item.liked});
      return item.liked?'Like removed.':'Post liked.';
    },'like',item.liked,tally(item.likes,'like'));
    like.setAttribute('aria-label',(item.liked?'Unlike post, ':'Like post, ')+tally(item.likes,'like'));
    const reply=control(tally(item.replyCount,'reply','replies'),()=>{
      if(full){root.querySelector('[data-general-reply-body]')?.focus();return;}
      openThread(item.id,{trigger:reply,focusReply:true});
    },'reply');reply.dataset.generalOp='reply';
    reply.setAttribute('aria-label',full?'Write a reply':'Open discussion, '+tally(item.replyCount,'reply','replies'));
    const save=operation(item,'save',async()=>{
      await request(endpoint,'POST',{action:'save',id:item.id,enabled:!item.saved});
      return item.saved?'Post removed from saved.':'Post saved.';
    },'save',item.saved,item.saved?'Saved':'Save');
    save.setAttribute('aria-label',item.saved?'Unsave post':'Save post');
    if(social)actions.append(votes(item,'post'),reply,save);else actions.append(like,reply,save);
    if(own(item,viewer)){
      const del=control('Delete',event=>deletePost(item,event.currentTarget));del.dataset.generalOp='delete';actions.append(del);
    }
    article.append(actions);
    if(social)article.append(reactionBar(item,'post'));
    return article;
  }

  function renderFeed(){
    setFilterState();
    renderHashtags();
    body.replaceChildren();
    if(!available){body.append(stateCard('General feed is not available yet','Your Club feeds are still available in My clubs.'));return;}
    if(!posts.length){
      if(selectedTag){body.append(stateCard('No posts for #'+selectedTag,'Choose another hashtag or view all Popular posts.',control('View all posts',()=>showHashtag(''))));return;}
      const emptyDescriptions={latest:'Start the conversation with a reflection, question, or milestone.',following:'Follow a trader from the latest feed to see their posts here.',popular:'Posts will appear as the community starts engaging.',unanswered:'New questions without replies will appear here.',saved:'Save a post to come back to it later.'};
      const create=openComposer&&filter==='latest'?control('Start a post',()=>openComposer('post')):null;
      body.append(stateCard({latest:'No posts yet',following:'No posts from followed traders',popular:'No popular posts yet',unanswered:'No unanswered questions',saved:'No saved posts'}[filter],emptyDescriptions[filter],create));return;
    }
    for(const item of posts)body.append(postCard(item));
    if(hasMore)body.append(control('Load more posts',()=>void loadFeed({append:true})));
  }

  async function loadFeed({append=false,quiet=false,focusTags=false}={}){
    if(dead)return;
    const selected=++generation,requested=append?page+1:1;
    setFilterState();
    topicPanel.hidden=!available||filter!=='popular';
    if(!append&&!quiet)body.replaceChildren(stateCard('Loading posts…'));
    const busyButton=append?body.lastElementChild:null;
    if(busyButton?.tagName==='BUTTON')busyButton.disabled=true;
    body.setAttribute('aria-busy','true');
    try{
      const result=await request(query({filter,page:requested,...(selectedTag?{tag:selectedTag}:{})}),'GET');
      if(dead||selected!==generation)return;
      available=result?.available!==false;
      social=available&&Boolean(result?.socialEnabled);
      onAvailability?.({enabled:available,mediaEnabled:available&&Boolean(result?.mediaEnabled),socialEnabled:social});
      viewer=result?.viewer??viewer;page=result?.page??requested;hasMore=Boolean(result?.hasMore);
      if(!append)hashtags=Array.isArray(result?.hashtags)?result.hashtags:[];
      const incoming=Array.isArray(result?.posts)?result.posts:[];
      if(append){const known=new Set(posts.map(item=>postId(item.id)));posts.push(...incoming.filter(item=>!known.has(postId(item.id))));}
      else posts=incoming;
      renderFeed();
      if(focusTags)topicPanel.querySelector('[aria-pressed="true"]')?.focus();
      if(append&&incoming.length)body.querySelector(`[data-general-id="${CSS.escape(postId(incoming[0].id))}"] .general-feed-action`)?.focus();
      if(!quiet)announce(append?tally(incoming.length,'more post')+' loaded.':'');
    }catch(error){
      if(dead||selected!==generation)return;
      if(Number(error?.status)===503&&!append){available=false;onAvailability?.({enabled:false,mediaEnabled:false});renderFeed();return;}
      if(append){busyButton.disabled=false;announce('Couldn’t load more posts. Try again.');}
      else if(quiet&&posts.length)announce('Couldn’t refresh posts. Use another filter to try again.');
      else body.replaceChildren(stateError(()=>void loadFeed()));
    }finally{if(selected===generation)body.removeAttribute('aria-busy');}
  }

  function beginReply(reply,form){
    replyParent=reply;
    const to=form.querySelector('[data-general-reply-to]');to.hidden=false;
    to.firstElementChild.textContent='Replying to '+(reply.author||'this member');
    form.querySelector('textarea').focus();
  }
  function composeReply(){
    const form=node('form','','n-out general-reply-form');
    form.append(node('h3','Join the discussion'));
    const to=node('div','','general-reply-to');to.dataset.generalReplyTo='';
    to.hidden=!replyParent;
    const name=node('span',replyParent?'Replying to '+(replyParent.author||'this member'):'');
    to.append(name,control('Cancel reply',()=>{replyParent=null;to.hidden=true;form.querySelector('textarea').focus();}));
    const label=node('label','Your reply');
    const area=node('textarea');area.name='body';area.required=true;area.maxLength=2000;area.rows=3;
    area.dataset.generalReplyBody='';area.placeholder='Add your perspective…';label.append(area);
    const status=node('p','','general-inline-status');status.setAttribute('role','status');
    const send=node('button','Post reply','btn btn-primary');send.type='submit';
    const pick=node('input');pick.type='file';pick.accept='image/jpeg,image/png,image/webp,application/pdf';pick.className='general-file-input';pick.setAttribute('aria-label','Attach an image or PDF');
    const kindOf=file=>file?.type==='application/pdf'?'document':'photo';
    pick.addEventListener('change',()=>{const file=pick.files[0];const problem=file?fileProblem(file,kindOf(file)):'';pick.setCustomValidity(problem);status.textContent=problem||(file?file.name:'');if(problem)pick.value='';});
    const attach=node('label','Attach an image or PDF (optional)','general-attach');attach.append(pick);attach.hidden=!repliesMedia;
    form.append(to,label,attach,status,send);
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(send.disabled)return;
      const text=area.value.trim();if(!text){status.textContent='Write a reply before posting.';area.focus();return;}
      const id=threadId,parentId=replyParent?.id;
      send.disabled=true;status.textContent='Posting reply…';
      try{
        const file=repliesMedia?pick.files[0]:null,kind=kindOf(file);
        const upload=file?{mediaKind:kind,media:await encodeUpload(file,kind),...(kind==='document'?{fileName:file.name}:{})}:{};
        await request(endpoint,'POST',{action:'reply',id,body:text,...(parentId?{parentId}:{}),...upload});
        if(threadId===id&&!dead){replyParent=null;area.value='';pick.value='';await loadThread({quiet:true});announce('Reply posted.');}
      }catch(error){status.textContent=error?.message||'Couldn’t post that reply. Try again.';}
      finally{send.disabled=false;}
    });
    return form;
  }
  function renderReplies(container,form){
    const groups=new Map(),known=new Set(replies.map(reply=>postId(reply.id)));
    for(const reply of replies){
      const ancestor=postId(reply.parentId);
      const key=known.has(ancestor)?ancestor:'';
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(reply);
    }
    const order={best:(x,y)=>(Number(y.score)||0)-(Number(x.score)||0)||Date.parse(x.createdAt)-Date.parse(y.createdAt),new:(x,y)=>Date.parse(y.createdAt)-Date.parse(x.createdAt),old:(x,y)=>Date.parse(x.createdAt)-Date.parse(y.createdAt)}[replySort];
    if(social)for(const list of groups.values())list.sort(order);
    const seen=new Set();
    function itemFor(reply,depth){
      const id=postId(reply.id);
      if(seen.has(id))return null;
      seen.add(id);
      const li=node('li','','general-reply-row');li.dataset.generalId=id;li.dataset.level=String(Math.min(depth,3));
      const card=node('article','','n-out general-reply');
      card.append(identity(reply));
      if(depth||reply.parentId)card.append(node('small',depth?'Reply to a member':'Reply to an earlier comment','general-reply-context'));
      const folded=collapsed.has(id);
      const fold=control(folded?'Expand':'Collapse',()=>{if(folded)collapsed.delete(id);else collapsed.add(id);renderThread(false,body.querySelector('[data-general-reply-body]')?.value??'');},folded?'expand':'collapse');
      fold.classList.add('general-fold');fold.setAttribute('aria-expanded',String(!folded));fold.setAttribute('aria-label',(folded?'Expand':'Collapse')+' this thread');
      if(folded){card.append(fold);li.append(card);return li;}
      card.append(formatted('p',reply.body,'general-post-text'));
      if(reply.mediaType)card.append(media(reply,true));
      const actions=node('div','','general-actions');
      if(social)actions.append(votes(reply,'reply'));
      actions.append(control('Reply',()=>beginReply(reply,form),'reply'),fold);
      if(own(reply,viewer)){
        const del=control('Delete',event=>{
          const trigger=event.currentTarget;
          confirmRemoval('Delete this reply?','This removes your reply from the discussion.',()=>mutate(reply,'delete',trigger,async()=>{
            await request(endpoint,'POST',{action:'delete_reply',id:reply.id});return 'Reply deleted.';
          }),trigger);
        });
        actions.append(del);
      }
      card.append(actions);
      if(social)card.append(reactionBar(reply,'reply'));
      li.append(card);
      if(depth<24&&groups.get(id)?.length){
        const branch=node('ol','','general-reply-tree');
        for(const child of groups.get(id)){const nested=itemFor(child,depth+1);if(nested)branch.append(nested);}
        if(branch.children.length)li.append(branch);
      }
      return li;
    }
    const list=node('ol','','general-reply-tree');
    for(const reply of groups.get('')??[]){const item=itemFor(reply,0);if(item)list.append(item);}
    for(const reply of replies){const item=itemFor(reply,0);if(item)list.append(item);}
    container.append(list);
  }
  function backControl(){return control('Back to feed',()=>void leaveThread(),'arrow');}
  function renderThread(focusReply=false,draft=''){
    setFilterState();body.replaceChildren(backControl(),postCard(detail,true));
    const form=composeReply();
    form.querySelector('textarea').value=draft;
    body.append(form);
    const section=node('section','','general-replies');
    const head=node('div','','general-replies-head');head.append(node('h3',tally(detail.replyCount,'reply','replies')));
    if(social&&replies.length>1){
      const label=node('label','Sort by ','general-sort');const choose=node('select');choose.setAttribute('aria-label','Sort replies');
      for(const [key,text] of sorts)choose.append(new Option(text,key,false,key===replySort));
      choose.onchange=()=>{replySort=choose.value;renderThread(false,body.querySelector('[data-general-reply-body]')?.value??'');};
      label.append(choose);head.append(label);
    }
    section.append(head);
    if(!replies.length)section.append(stateCard('No replies yet','Be the first to join this discussion.'));
    else renderReplies(section,form);
    if(hasMoreReplies)section.append(control('Load more replies',()=>void loadThread({append:true})));
    body.append(section);
    if(focusReply)form.querySelector('textarea').focus();
  }
  async function loadThread({append=false,quiet=false,focusReply=false}={}){
    if(dead||!threadId)return;
    const selected=++generation,id=threadId,requested=append?replyPage+1:1;
    const draft=body.querySelector('[data-general-reply-body]')?.value??'';
    setFilterState();body.setAttribute('aria-busy','true');
    if(!append&&!quiet)body.replaceChildren(backControl(),stateCard('Loading discussion…'));
    const busyButton=append?body.querySelector('.general-replies > button:last-child'):null;
    if(busyButton)busyButton.disabled=true;
    try{
      const result=await request(query({id,replyPage:requested}),'GET');
      if(dead||selected!==generation)return;
      if(result?.available===false){onAvailability?.({enabled:false,mediaEnabled:false});body.replaceChildren(backControl(),stateCard('General feed is not available yet'));return;}
      if(!result?.post){body.replaceChildren(backControl(),stateCard('Post unavailable','It may have been removed.'));return;}
      detail=result.post;viewer=result.viewer??viewer;social=Boolean(result.socialEnabled);repliesMedia=social&&Boolean(result.mediaEnabled);
      if(typeof result.mediaEnabled==='boolean')onAvailability?.({enabled:true,mediaEnabled:result.mediaEnabled});replyPage=result.replyPage??requested;hasMoreReplies=Boolean(result.hasMoreReplies);
      const incoming=Array.isArray(result.replies)?result.replies:[];
      if(append){const known=new Set(replies.map(item=>postId(item.id)));replies.push(...incoming.filter(item=>!known.has(postId(item.id))));}
      else replies=incoming;
      renderThread(focusReply,quiet&&focusReply?'':draft);
      if(!quiet&&!append&&!focusReply)body.querySelector('h2')?.setAttribute('tabindex','-1');
      if(!quiet&&!append&&!focusReply)body.querySelector('h2')?.focus();
      if(append&&incoming.length)body.querySelector('.general-reply-row[data-general-id="'+CSS.escape(postId(incoming[0].id))+'"] button')?.focus();
    }catch(error){
      if(dead||selected!==generation)return;
      if(append){if(busyButton)busyButton.disabled=false;announce('Couldn’t load more replies. Try again.');}
      else if(quiet&&detail)announce('Couldn’t refresh the discussion. Open it again to retry.');
      else if(Number(error?.status)===503){onAvailability?.({enabled:false,mediaEnabled:false});body.replaceChildren(backControl(),stateCard('General feed is not available yet'));}
      else body.replaceChildren(backControl(),Number(error?.status)===404?stateCard('Post unavailable','It may have been removed.'):stateError(()=>void loadThread()));
    }finally{if(selected===generation)body.removeAttribute('aria-busy');}
  }

  async function openThread(id,{notify=true,trigger,focusReply=false}={}){
    if(dead||!id)return;
    started=true;
    if(trigger) {
      returnFocus={id:postId(id),key:trigger.dataset.generalOp};
    }
    if(threadId!==postId(id)) {detail=null;replyParent=null;replies=[];replyPage=1;}
    threadId=postId(id);
    if(notify)onThreadChange?.(threadId);
    await loadThread({focusReply});
  }
  async function leaveThread({notify=true}={}){
    if(dead||!threadId)return;
    threadId='';detail=null;replyParent=null;replies=[];
    if(notify)onThreadChange?.(null);
    await loadFeed();
    if(returnFocus){
      restoreFocus(returnFocus.key||'reply',returnFocus.id);
      returnFocus=undefined;
    }
  }
  function refresh(opts={}){
    started=true;
    return threadId?loadThread(opts):loadFeed(opts);
  }
  function render(){if(!started)return refresh();}
  function destroy(){dead=true;generation++;root.remove();}
  setFilterState();
  return {render,refresh,openThread,leaveThread,destroy};
}
