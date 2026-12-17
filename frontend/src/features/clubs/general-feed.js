import { captureMotionLayout, celebrateReaction } from '../../microinteractions.js';
import { appendFormattedText, formattedParts, normalizeHashtag } from '../community/formatted-text.js';
import { memberAvatar, memberName } from './member-identity.js';
import { node, button, formatDate } from '../../pages/workspace-ui.js';
import { renderReplyAttachment } from './media.js';
import { inlineReply, replyEditControl } from './inline-reply.js';
import { createRouteFilter } from '../../components/route-filters.js';
import '../../components/route-filters.css';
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
  helpful:'M7 10v10H4V10h3zm0 9h10a2 2 0 0 0 2-1.6l1-5A2 2 0 0 0 18 10h-4l.6-3.8A2 2 0 0 0 12.7 4H12l-4 6H7',
  insightful:'M9 18h6m-5 3h4m-5-6a6 6 0 1 1 6 0v1h-6v-1z',
  well_said:'M5 6h14a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zm3 4h2m4 0h2',
  agree:'M5 12l4 4L19 6',
  edit:'M4 20h4L20 8l-4-4L4 16v4zm9-12 4 4',
  delete:'M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 11v5m4-5v5',
  collapse:'M5 12h14',
  expand:'M12 5v14M5 12h14',
  file:'M7 3h7l5 5v13H7zM14 3v5h5',
};
const ns='http://www.w3.org/2000/svg';
export function actionIcon(key){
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
  let threadId='',detail=null,replyPage=1,hasMoreReplies=false,replies=[],social=false,repliesMedia=false,replySort='best',participated=true,replyEditing=false;
  let editor=null;
  const collapsed=new Set();
  let returnFocus;
  const busy=new Set();
  const pendingActions=new Map(), actionPainters=new Map();
  const root=node('section','','general-feed');
  root.setAttribute('aria-label','General community feed');
  const toolbar=node('div','','n-out general-filter-bar');
  const currentFilter=node('span','','route-filter-selection');
  const disclosure=createRouteFilter('Feed filters',{selectionNode:currentFilter});
  toolbar.append(currentFilter,disclosure.details);
  const filterButtons=new Map(categories.map(([key,label])=>{
    const item=button(label,()=>{
      disclosure.close(true);
      if(filter!==key){filter=key;selectedTag='';editor=null;void loadFeed();}
    });
    item.classList.add('route-filter-option');disclosure.panel.append(item);return [key,item];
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
    if(toolbar.hidden)disclosure.close();
    const label=filterButtons.get(filter)?.textContent || 'Latest';
    disclosure.set({count:Number(filter!=='latest')+Number(Boolean(selectedTag)),selection:label+(selectedTag?' · #'+selectedTag:'')});
    for(const [key,item] of filterButtons)item.setAttribute('aria-pressed',String(filter===key));
  }
  function showHashtag(tag){
    const next=normalizeHashtag(tag);
    if(!threadId&&filter==='popular'&&next===selectedTag)return;
    filter='popular';selectedTag=next;
    editor=null;
    if(threadId){
      threadId='';detail=null;replies=[];returnFocus=undefined;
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
  // Use explicit desired values, not a server-side toggle. Each vote group or
  // toggle can have at most one request outstanding, including after a redraw.
  const taskKey=(target,id,key)=>target+':'+postId(id)+':'+key;
  function actionState(item,target,key){
    return pendingActions.get(taskKey(target,item.id,key))?.apply(item)??item;
  }
  function watchAction(item,target,key,element,paint){
    const task=taskKey(target,item.id,key);
    if(pendingActions.has(task))actionPainters.set(task,{element,paint});
    paint(pendingActions.has(task));
  }
  function currentItem(target,id){
    if(target==='reply')return replies.find(reply=>postId(reply.id)===postId(id));
    if(detail&&postId(detail.id)===postId(id))return detail;
    return posts.find(post=>postId(post.id)===postId(id));
  }
  async function immediateAction(item,target,key,element,paint,operation){
    const task=taskKey(target,item.id,key);
    if(dead||pendingActions.has(task))return;
    const origin=threadId;
    pendingActions.set(task,operation);
    actionPainters.set(task,{element,paint});
    paint(true);
    let ok=false;
    try{
      await request(endpoint,'POST',{target,id:item.id,...operation.body});
      // If a read already includes this operation, applying it is idempotent.
      Object.assign(item,operation.apply(item));
      const latest=currentItem(target,item.id);
      if(latest&&latest!==item)Object.assign(latest,operation.apply(latest));
      ok=true;
    }catch(error){if(!dead&&origin===threadId)announce(error?.message||'Couldn’t save that change. Try again.');}
    finally{
      pendingActions.delete(task);
      const current=actionPainters.get(task);
      actionPainters.delete(task);
      if(current?.element.isConnected)current.paint(false);
      if(!dead&&ok&&origin===threadId&&operation.message)announce(operation.message);
      // Reconcile counts/ranking with one quiet read after this batch of clicks.
      // An in-flight optimistic action must not be rolled back by another one's GET.
      if(ok)needsActionRefresh=true;
      if(!dead&&needsActionRefresh&&!pendingActions.size){
        needsActionRefresh=false;
        const focused=document.activeElement;
        const key=focused?.dataset.generalOp;
        const id=focused?.closest('[data-general-id]')?.dataset.generalId;
        const activeThread=threadId;
        void refresh({quiet:true}).then(()=>{
          if(key&&id&&!focused.isConnected&&document.activeElement===document.body&&activeThread===threadId)restoreFocus(key,id);
        });
      }
    }
  }
  let needsActionRefresh=false;
  function togglePost(item,key,icon,describe){
    const btn=control('',()=>{
      const prop=key==='like'?'liked':'saved';
      const enabled=!Boolean(item[prop]);
      void immediateAction(item,'post',key,btn,paint,{
        body:{action:key,enabled},
        apply:base=>({...base,[prop]:enabled,...(key==='like'&&Boolean(base.liked)!==enabled
          ?{liked:enabled,likes:Math.max(0,(Number(base.likes)||0)+(enabled?1:-1))}:{})}),
        message:key==='like'?(enabled?'Post liked.':'Like removed.'):(enabled?'Post saved.':'Post removed from saved.'),
      });
    });
    btn.dataset.generalOp=key;
    function paint(busy){
      const state=actionState(item,'post',key);
      const [label, aria]=describe(state);
      const glyph=actionIcon(icon);
      const pressed=Boolean(key==='like'?state.liked:state.saved);
      const wasPressed=btn.getAttribute('aria-pressed');
      btn.replaceChildren(glyph,label);
      btn.setAttribute('aria-pressed',String(pressed));
      if (key==='like' && busy && pressed && wasPressed==='false') celebrateReaction(glyph);
      btn.setAttribute('aria-label',aria);
      // Keep focus on this button while a POST is in flight.
      btn.setAttribute('aria-disabled',String(busy));
    }
    watchAction(item,'post',key,btn,paint);
    return btn;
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
  function media(item){
    const box=node('div','','general-attachment');
    const note=node('p','','general-inline-status');note.setAttribute('role','status');
    const doc=item.mediaType==='application/pdf';
    const video=item.mediaType?.startsWith('video/');
    const load=control(doc?'Download '+(item.fileName||'document.pdf'):video?'Load video':'Show attachment',async()=>{
      load.disabled=true;note.textContent='Loading…';
      try{
        const {type,data}=await request(query({media:item.id}),'GET');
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
    const cast=value=>()=>{
      const next=Number(item.myVote)===value?0:value;
      void immediateAction(item,target,'vote',box,paint,{
        body:{action:'vote',value:next},
        apply:base=>({...base,myVote:next,score:(Number(base.score)||0)+next-(Number(base.myVote)||0)}),
      });
    };
    const up=control('',cast(1),'up');up.setAttribute('aria-label','Upvote');up.dataset.generalOp='up';
    const down=control('',cast(-1),'down');down.setAttribute('aria-label','Downvote');down.dataset.generalOp='down';
    const score=node('strong','','general-score');
    function paint(busy){
      const state=actionState(item,target,'vote'), value=Number(state.score)||0;
      up.setAttribute('aria-pressed',String(state.myVote===1));
      down.setAttribute('aria-pressed',String(state.myVote===-1));
      for(const btn of [up,down])btn.setAttribute('aria-disabled',String(busy));
      score.textContent=numeral.format(value);score.setAttribute('aria-label','Score '+value);
    }
    box.append(up,score,down);watchAction(item,target,'vote',box,paint);return box;
  }
  function reactionBar(item,target){
    const row=node('div','','general-reactions');row.setAttribute('role','group');row.setAttribute('aria-label','Reactions');
    for(const [key,label] of reactionSet){
      const task='react-'+key;
      const chip=control('',()=>{
        const enabled=!(item.myReactions??[]).includes(key);
        void immediateAction(item,target,task,chip,paint,{
          body:{action:'react',reaction:key,enabled},
          apply:base=>{
            const mine=new Set(base.myReactions??[]);
            if(mine.has(key)===enabled)return base;
            if(enabled)mine.add(key);else mine.delete(key);
            return {...base,myReactions:[...mine],reactions:{...base.reactions,
              [key]:Math.max(0,(Number(base.reactions?.[key])||0)+(enabled?1:-1))}};
          }
        });
      },key);
      chip.dataset.generalOp=task;chip.classList.add('general-reaction');
      function paint(busy){
        const state=actionState(item,target,task);
        const mine=(state.myReactions??[]).includes(key),count=Number(state.reactions?.[key])||0;
        chip.replaceChildren(actionIcon(key),label+(count?' · '+count:''));
        chip.setAttribute('aria-pressed',String(mine));
        chip.setAttribute('aria-disabled',String(busy));
        chip.setAttribute('aria-label',label+', '+tally(count,'person','people')+(mine?', selected':''));
      }
      watchAction(item,target,task,chip,paint);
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
    const reading=['article','blog'].includes(item.kind);
    if(reading)article.classList.add('community-reading-card');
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
      const limit=reading?240:420;
      const preview=!full&&text.length>limit;
      let clipped=text;
      if(preview){
        if(reading){
          const excerpt=Array.from(text).slice(0,limit).join('');
          clipped=excerpt.replace(/\s+\S*$/u,'')||excerpt;
        }else clipped=text.match(/^[\s\S]{1,420}(?=\s|$)/u)?.[0];
      }
      if(clipped){
        const copy=formatted('p',preview?clipped.trimEnd():clipped,'general-post-text');
        if(preview)copy.append('…');
        article.append(copy);
      }
      if(preview){
        const read=control(reading?'Read article':'Read more',()=>openThread(item.id,{trigger:read}));
        if(reading)read.classList.add('community-reading-more');
        article.append(read);
      }
    }
    if(item.mediaType)article.append(media(item));
    const actions=node('div','','general-actions');
    const like=togglePost(item,'like','like',state=>[
      tally(state.likes,'like'),(state.liked?'Unlike post, ':'Like post, ')+tally(state.likes,'like')
    ]);
    const target={post:item.id,parent:null};
    const reply=replyControl(target,participated?'Reply':'Join discussion');
    const discussion=full?null:control(tally(item.replyCount,'reply','replies'),()=>openThread(item.id,{trigger:discussion}));
    if(discussion){discussion.dataset.generalOp='discussion';discussion.setAttribute('aria-label','Open discussion, '+tally(item.replyCount,'reply','replies'));}
    const save=togglePost(item,'save','save',state=>[state.saved?'Saved':'Save',state.saved?'Unsave post':'Save post']);
    actions.append(social?votes(item,'post'):like,reply);
    if(discussion)actions.append(discussion);
    actions.append(save);
    if(own(item,viewer)){
      const del=control('Delete',event=>deletePost(item,event.currentTarget));del.dataset.generalOp='delete';actions.append(del);
    }
    article.append(actions);
    if(social)article.append(reactionBar(item,'post'));
    article.append(editorSlot(target));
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
      viewer=result?.viewer??viewer;participated=result?.participated??true;repliesMedia=social&&Boolean(result?.mediaEnabled);page=result?.page??requested;hasMore=Boolean(result?.hasMore);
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

  const editorKey=({post,parent})=>postId(parent?.id||post);
  function editorSlot(target){
    const slot=node('div','','inline-reply-slot');
    slot.dataset.editorFor=editorKey(target);
    if(editor?.key===slot.dataset.editorFor)slot.append(editor.form);
    return slot;
  }
  function replyControl(target,label){
    const key=editorKey(target);
    const controlButton=control(label,()=>{
      const nextSlot=body.querySelector('[data-editor-for="'+CSS.escape(key)+'"]');
      if(!nextSlot)return;
      if(editor?.key!==key){
        if(editor?.form.querySelector('[type=submit]').disabled)return;
        editor?.form.remove();
        body.querySelector('[data-general-op="reply"][aria-expanded="true"]')?.setAttribute('aria-expanded','false');
        const context=threadId;
        const form=inlineReply({parentName:target.parent?.author,maxLength:2000,canAttach:repliesMedia,
          cancel:()=>{
            const active=body.querySelector('[data-editor-trigger="'+CSS.escape(key)+'"]');
            form.remove();editor=null;active?.setAttribute('aria-expanded','false');active?.focus();
          },
          publish:payload=>request(endpoint,'POST',{action:'reply',id:target.post,...(target.parent?{parentId:target.parent.id}:{}),...payload}),
          done:async()=>{
            if(dead||threadId!==context||editor?.form!==form)return;
            editor=null;form.remove();participated=true;
            await refresh({quiet:true});
            body.querySelector('[data-editor-trigger="'+CSS.escape(key)+'"]')?.focus({preventScroll:true});
            announce('Reply posted.');
          }
        });
        editor={key,form};nextSlot.append(form);
      }
      controlButton.setAttribute('aria-expanded','true');
      editor.form.elements.body.focus();
    },'reply');
    controlButton.dataset.generalOp='reply';
    controlButton.dataset.editorTrigger=key;
    controlButton.setAttribute('aria-expanded',String(editor?.key===key));
    return controlButton;
  }
  function renderReplies(container){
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
      const card=node('article','','n-out general-reply');card.dataset.motionReply=id;
      card.append(identity(reply));
      if(depth||reply.parentId)card.append(node('small',depth?'Reply to a member':'Reply to an earlier comment','general-reply-context'));
      const folded=collapsed.has(id);
      const fold=control(folded?'Expand':'Collapse',()=>{if(folded)collapsed.delete(id);else collapsed.add(id);renderThread();},folded?'expand':'collapse');
      fold.classList.add('general-fold');fold.setAttribute('aria-expanded',String(!folded));fold.setAttribute('aria-label',(folded?'Expand':'Collapse')+' this thread');
      if(folded){card.append(fold);li.append(card);return li;}
      card.append(formatted('p',reply.body,'general-post-text'));
      if(reply.mediaType)card.append(renderReplyAttachment(reply,()=>request(query({replyMedia:reply.id}),'GET')));
      const actions=node('div','','general-actions');
      if(social)actions.append(votes(reply,'reply'));
      const target={post:threadId,parent:reply};
      actions.append(replyControl(target,participated?'Reply':'Join discussion'),fold);
      const editSlot=node('div','','inline-reply-slot');
      if(own(reply,viewer)){
        if(replyEditing){
          const edit=replyEditControl({reply,slot:editSlot,maxLength:2000,announce,makeButton:(label,callback)=>control(label,callback,'edit'),
            publish:body=>request(endpoint,'POST',{action:'edit_reply',id:reply.id,body}),
            done:async()=>{
              const origin=threadId;await refresh({quiet:true});
              if(origin===threadId){restoreFocus('edit',reply.id);announce('Reply updated.');}
            }
          });
          if(edit){edit.dataset.generalOp='edit';actions.append(edit);}
        }
        const del=control('Delete reply',event=>{
          const trigger=event.currentTarget;
          confirmRemoval('Delete this reply?','This removes your reply, but keeps any responses to it.',()=>mutate(reply,'delete',trigger,async()=>{
            await request(endpoint,'POST',{action:'delete_reply',id:reply.id});return 'Reply deleted.';
          }),trigger);
        },'delete');
        actions.append(del);
      }
      card.append(actions);
      if(social)card.append(reactionBar(reply,'reply'));
      card.append(editorSlot(target),editSlot);li.append(card);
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
  function renderThread(focusReply=false){
    setFilterState();body.replaceChildren(backControl(),postCard(detail,true));
    const section=node('section','','general-replies');
    const head=node('div','','general-replies-head');head.append(node('h3',tally(detail.replyCount,'reply','replies')));
    if(social&&replies.length>1){
      const label=node('label','Sort by ','general-sort');const choose=node('select');choose.setAttribute('aria-label','Sort replies');
      for(const [key,text] of sorts)choose.append(new Option(text,key,false,key===replySort));
      choose.onchange=()=>{
        const animate=captureMotionLayout(body,'[data-motion-reply]',item=>item.dataset.motionReply);
        replySort=choose.value;renderThread();animate();
        body.querySelector('.general-sort select')?.focus({preventScroll:true});
      };
      label.append(choose);head.append(label);
    }
    section.append(head);
    if(!replies.length)section.append(stateCard('No replies yet','Be the first to join this discussion.'));
    else renderReplies(section);
    if(hasMoreReplies)section.append(control('Load more replies',()=>void loadThread({append:true})));
    body.append(section);
    if(focusReply)body.querySelector('.general-post [data-general-op=reply]')?.click();
  }
  async function loadThread({append=false,quiet=false,focusReply=false}={}){
    if(dead||!threadId)return;
    const selected=++generation,id=threadId,requested=append?replyPage+1:1;
    setFilterState();body.setAttribute('aria-busy','true');
    if(!append&&!quiet)body.replaceChildren(backControl(),stateCard('Loading discussion…'));
    const busyButton=append?body.querySelector('.general-replies > button:last-child'):null;
    if(busyButton)busyButton.disabled=true;
    try{
      const result=await request(query({id,replyPage:requested}),'GET');
      if(dead||selected!==generation)return;
      if(result?.available===false){onAvailability?.({enabled:false,mediaEnabled:false});body.replaceChildren(backControl(),stateCard('General feed is not available yet'));return;}
      if(!result?.post){body.replaceChildren(backControl(),stateCard('Post unavailable','It may have been removed.'));return;}
      detail=result.post;viewer=result.viewer??viewer;replyEditing=Boolean(result.replyEditingEnabled);participated=result.participated??true;social=Boolean(result.socialEnabled);repliesMedia=social&&Boolean(result.mediaEnabled);
      if(typeof result.mediaEnabled==='boolean')onAvailability?.({enabled:true,mediaEnabled:result.mediaEnabled});replyPage=result.replyPage??requested;hasMoreReplies=Boolean(result.hasMoreReplies);
      const incoming=Array.isArray(result.replies)?result.replies:[];
      if(append){const known=new Set(replies.map(item=>postId(item.id)));replies.push(...incoming.filter(item=>!known.has(postId(item.id))));}
      else replies=incoming;
      renderThread(focusReply);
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
    if(threadId!==postId(id)) {detail=null;editor=null;replies=[];replyPage=1;}
    threadId=postId(id);
    if(notify)onThreadChange?.(threadId);
    await loadThread({focusReply});
  }
  async function leaveThread({notify=true}={}){
    if(dead||!threadId)return;
    threadId='';detail=null;editor=null;replies=[];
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
