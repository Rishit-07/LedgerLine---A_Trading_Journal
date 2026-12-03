import { appendFormattedText } from '../community/formatted-text.js';
import { node, button, message, formatDate } from '../../pages/workspace-ui.js';
import './my-posts.css';

const sources=[['all','All posts'],['general','General feed'],['club','Club posts']];
const labels={post:'Post',blog:'Blog',question:'Question',goal:'Challenge'};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
const topic=/^[1-9]\d{0,18}$/u;

export const myPostsMarkup=`
<section class="club-my-posts" data-club-my-posts hidden aria-labelledby="club-my-posts-title">
  <header class="n-out ws-card club-my-posts-header">
    <p class="club-kicker">Your contributions</p>
    <h2 id="club-my-posts-title" tabindex="-1">My posts</h2>
    <p>Find the posts you’ve published in the General feed and in clubs you can access.</p>
    <div class="community-tabs" role="group" aria-label="Filter my posts" data-my-posts-filters></div>
  </header>
  <div class="club-my-posts-list" data-my-posts-list></div>
  <p role="status" class="club-my-posts-status" data-my-posts-status></p>
  <div class="club-my-posts-actions" data-my-posts-actions></div>
</section>`;

function postPath(item) {
  if(item.source==='general'&&uuid.test(item.id??''))return '/clubs?'+new URLSearchParams({post:item.id});
  if(item.source==='club'&&uuid.test(item.clubId??'')&&topic.test(item.id??''))
    return '/clubs/'+item.clubId+'?'+new URLSearchParams({topic:item.id,view:item.kind==='goal'?'challenges':'feed'});
  return '';
}

export function bindMyPosts(host,{request}) {
  const find=selector=>host.querySelector(selector);
  const list=find('[data-my-posts-list]'),status=find('[data-my-posts-status]'),actions=find('[data-my-posts-actions]');
  let source='all',current=1,active=false,version=0;
  const controls=new Map(sources.map(([key,label])=>[key,button(label,()=>{
    if(key===source)return;
    source=key;current=1;void load(1);
  })]));
  find('[data-my-posts-filters]').append(...controls.values());

  function card(item){
    const article=node('article','','n-out ws-card club-my-post-card');
    const sourceLabel=item.source==='general'?'General feed':item.clubName||'Club';
    const head=node('div','','club-my-post-meta');
    head.append(node('span',sourceLabel,'club-pill'));
    if(item.source==='club')head.append(node('span',item.visibility==='private'?'Private club':'Public club','club-pill club-pill-surface'));
    head.append(node('small',labels[item.kind]??'Post'),node('time',formatDate(item.createdAt)));
    if(item.createdAt)head.lastElementChild.dateTime=item.createdAt;
    article.append(head);
    if(item.title)article.append(node('h3',item.title));
    if(item.excerpt){
      const copy=node('p','','club-my-post-excerpt');
      if(item.excerptTruncated)copy.textContent=item.excerpt+'…';
      else appendFormattedText(copy,item.excerpt,{hashtags:item.source==='general'||item.visibility==='public'});
      article.append(copy);
    }
    const path=postPath(item);
    if(path){
      const link=node('a','Open post','btn btn-secondary btn-sm');
      link.href=path;link.setAttribute('aria-label','Open post from '+sourceLabel);
      article.append(link);
    }
    return article;
  }
  async function load(page,focus=false){
    const check=++version;
    controls.forEach((control,key)=>control.setAttribute('aria-pressed',String(source===key)));
    list.setAttribute('aria-busy','true');
    status.textContent='Loading your posts…';
    list.replaceChildren();actions.replaceChildren();
    try{
      const result=await request('/api/clubs?'+new URLSearchParams({myPosts:'1',source,page:String(page)}),'GET');
      if(!active||check!==version)return;
      if(!Array.isArray(result?.items))throw new Error('Posts unavailable.');
      current=page;
      list.replaceChildren(...result.items.map(card));
      if(!result.items.length)list.append(message(source==='all'?'You haven’t published any posts yet.':source==='general'?'You haven’t posted in the General feed yet.':'You don’t have posts in clubs you can access yet.'));
      status.textContent=result.items.length?'Page '+page+' · '+result.items.length+(result.items.length===1?' post':' posts'):'';
      if(page>1||result.hasMore){
        const previous=button('Previous',()=>void load(page-1,true)),next=button('Next',()=>void load(page+1,true));
        previous.disabled=page===1;next.disabled=!result.hasMore;
        actions.append(previous,next);
      }
      if(focus)host.querySelector('h2').focus();
    }catch{
      if(!active||check!==version)return;
      status.textContent='Couldn’t load your posts.';
      actions.append(button('Try again',()=>void load(page)));
    }finally{if(check===version)list.removeAttribute('aria-busy');}
  }
  return {update(shown){
    if(shown===active)return;
    active=shown;
    if(shown)void load(current);
    else {version++;list.removeAttribute('aria-busy');}
  }};
}
