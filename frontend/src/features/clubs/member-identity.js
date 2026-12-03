import { communityAvatar } from '../../pages/profile-picture.js';
import { portfolioPath } from '../../pages/portfolio-preferences.js';
import { node, button } from '../../pages/workspace-ui.js';
import './member-identity.css';

const validSlug = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
export const memberDisplayName = name => typeof name==='string' && name.trim() ? name.trim() : 'LedgerLine member';
export const sortClubMembers = roster => [...roster].sort((a,b) =>
  Number(Boolean(b.host))-Number(Boolean(a.host)) || (b.priority??0)-(a.priority??0) ||
  memberDisplayName(a.name).localeCompare(memberDisplayName(b.name)));
const sharedPath = slug => typeof slug==='string' && validSlug.test(slug) ? portfolioPath(slug) : '';
const number = new Intl.NumberFormat('en-IN');

export function memberName(name, slug) {
  const label=memberDisplayName(name);
  const path=sharedPath(slug);
  if(!path)return node('strong',label);
  const link=node('a','','club-portfolio-name');
  link.href=path;link.append(node('strong',label));
  return link;
}

export function memberAvatar(name, photo, slug, presenceUid) {
  const label=memberDisplayName(name);
  const face=communityAvatar(label,photo);
  const path=sharedPath(slug);
  if(!path&&!presenceUid)return face;
  const control=node(path?'a':'span','','club-portfolio-avatar');
  if(path){
    control.href=path;
    control.setAttribute('aria-label','Open '+label+'’s shared portfolio');
  }
  if(presenceUid)control.dataset.clubPresence=presenceUid;
  control.append(face);
  return control;
}

export function clubAvatarStack({group,roster=[],onOpen,compact=false}) {
  const names=sortClubMembers(roster).slice(0,5);
  const total=Math.max(names.length,Number.isFinite(Number(group?.members))?Math.max(0,Number(group.members)):0);
  const section=node(compact?'div':'section','','club-member-stack'+(compact?' club-member-stack-compact':''));
  if(!compact)section.append(node('h3','Club members'));
  const count=number.format(total)+(total===1?' member':' members');
  if(!total){if(!compact)section.append(node('p', 'No club members to show.'));return section;}
  const row=node('div','','club-member-stack-row');
  const avatars=node('ul','','club-stacked-avatars');
  avatars.setAttribute('aria-label','Club members');
  avatars.setAttribute('role','list');
  for(const member of names){
    const label=memberDisplayName(member.name);
    const item=node('li','','club-avatar-item');
    const path=sharedPath(member.portfolioSlug);
    const control=node(path?'a':'button','','club-avatar-control');
    control.setAttribute('aria-label',path?'Open '+label+'’s shared portfolio':label);
    if(!compact&&group?.joined&&member.uid)control.dataset.clubPresence=member.uid;
    if(path)control.href=path;
    else {
      control.type='button';
      control.dataset.noIcon='';
      control.setAttribute('aria-expanded','false');
      control.addEventListener('click',()=>{
        const open=item.toggleAttribute('data-avatar-tooltip-open');
        item.removeAttribute('data-avatar-tooltip-off');
        control.setAttribute('aria-expanded',String(open));
      });
    }
    const close=()=>{
      item.removeAttribute('data-avatar-tooltip-open');
      if(!path)control.setAttribute('aria-expanded','false');
    };
    control.addEventListener('blur',()=>{close();item.removeAttribute('data-avatar-tooltip-off');});
    item.addEventListener('mouseleave',()=>item.removeAttribute('data-avatar-tooltip-off'));
    control.addEventListener('keydown',event=>{
      if(event.key==='Escape') {close();item.dataset.avatarTooltipOff='';}
    });
    const tooltip=node('span',label,'club-avatar-tooltip');tooltip.setAttribute('aria-hidden','true');
    control.append(communityAvatar(label,member.avatar));item.append(control,tooltip);avatars.append(item);
  }
  if(total>names.length&&names.length){
    const more=total-names.length;
    const item=node('li','+'+number.format(more),'club-avatar-more');
    item.setAttribute('aria-label',number.format(more)+' more members');
    avatars.append(item);
  }
  if(names.length)row.append(avatars);
  if(!compact||!names.length)row.append(node('p',count));
  if(onOpen){const open=button('View members',onOpen);open.classList.add('btn-sm');row.append(open);}
  section.append(row);
  return section;
}

export function bindClubMemberPreviews(request) {
  const pending=new Map();
  const jobs=new WeakMap();
  async function show(host,group){
    let result=pending.get(group.id);
    if(!result || Date.now()-result.created>30000){
      const promise=request('/api/clubs?'+new URLSearchParams({memberPreview:group.id}),'GET');
      result={promise,created:Date.now()};pending.set(group.id,result);
      void promise.catch(()=>{if(pending.get(group.id)===result)pending.delete(group.id);});
      if(pending.size>40)pending.delete(pending.keys().next().value);
    }
    try{
      const {members}=await result.promise;
      if(host.isConnected&&Array.isArray(members))host.replaceChildren(clubAvatarStack({group,roster:members,compact:true}));
    }catch{/* Keep the real member count when a preview is unavailable. */}
  }
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){
      observer.unobserve(entry.target);
      const group=jobs.get(entry.target);
      if(group&&entry.target.isConnected)void show(entry.target,group);
    }
  },{rootMargin:'120px 0px'}):null;
  const observed=new Set();
  // Clear old directory cards whenever search, filters, or navigation re-renders the list.
  function clear(){for(const host of observed)observer?.unobserve(host);observed.clear();}
  window.addEventListener('pagehide',event=>{if(!event.persisted){clear();pending.clear();}});
  return {
    clear,
    decorate(host,group,roster){
      host.append(clubAvatarStack({group,roster,compact:true}));
      if(group.joined||group.visibility!=='public'||!Number(group.members))return;
      if(observer){jobs.set(host,group);observed.add(host);observer.observe(host);}
      else queueMicrotask(()=>{if(host.isConnected)void show(host,group);});
    },
  };
}
