import { memberAvatar, memberName } from './member-identity.js';
import { node, button } from '../../pages/workspace-ui.js';
import { paginate } from '../../pages/pagination.js';
import './leaderboard.css';

const periods=[['7','7 days'],['30','30 days'],['all','All time']];
const fmt=new Intl.NumberFormat('en-IN');
const nameOf=entry=>entry.name || 'LedgerLine member';
const pointsOf=entry=>fmt.format(entry.points ?? 0);
const plural=(count,singular,pluralForm=singular+'s')=>fmt.format(count)+' '+(count===1?singular:pluralForm);

function podium(entries){
  const stage=node('div','','club-podium');
  stage.setAttribute('role','group');stage.setAttribute('aria-label','Leaderboard podium');
  for(const rank of [2,1,3]){
    const spot=node('div','','club-podium-spot');spot.dataset.rank=String(rank);
    const tied=entries.filter(item=>Number(item.rank)===rank);
    const [entry]=tied;
    if(!entry){
      spot.classList.add('club-podium-vacant');stage.append(spot);continue;
    }
    const profile=node('div','','club-podium-profile');
    profile.append(memberAvatar(nameOf(entry),entry.avatar,entry.portfolioSlug),memberName(nameOf(entry),entry.portfolioSlug),node('span',pointsOf(entry)+' pts'));
    if(tied.length>1)profile.append(node('small','+'+(tied.length-1)+' tied'));
    const base=node('div','','club-podium-tier');
    base.append(node('span',String(rank)));
    spot.append(profile,base);stage.append(spot);
  }
  return stage;
}

function rankRow(entry,viewer=false){
  const item=node(viewer?'div':'li','','club-ranking-row');
  item.dataset.rank=String(entry.rank);item.classList.toggle('club-ranking-you',Boolean(entry.you || viewer));
  if(!viewer && Number.isInteger(Number(entry.rank)))item.value=Number(entry.rank);
  const badge=node('strong','','club-ranking-position');
  badge.append(node('span','Rank ','sr-only'),document.createTextNode(String(entry.rank)));
  const person=node('div','','club-ranking-person');
  const name=node('div','','club-ranking-name');
  name.append(memberName(nameOf(entry),entry.portfolioSlug));
  if(entry.you||viewer)name.append(node('span','You','club-ranking-you-label'));
  person.append(name,node('small',plural(entry.posts??0,'post')+' · '+plural(entry.replies??0,'reply','replies')));
  const score=node('span','','club-ranking-score');
  const unit=node('small','pts');unit.setAttribute('aria-hidden','true');
  score.append(node('strong',pointsOf(entry)),unit,node('span',(entry.points===1?' point':' points'),'sr-only'));
  item.append(badge,memberAvatar(nameOf(entry),entry.avatar,entry.portfolioSlug),person,score);
  return item;
}

export function clubLeaderboard({group,request}){
  const board=node('section','','club-leaderboard');
  const heading=node('h3','Club leaderboard');heading.tabIndex=-1;
  const intro=node('p','Recognizes members who contribute to club discussions. Rankings never use trading results.','club-leaderboard-intro');
  board.append(heading,intro);
  if(!group?.joined){
    board.append(node('p','Join the club to see its leaderboard.'));
    return board;
  }

  let period='30',generation=0;
  const filters=node('div','','club-ranking-filters');
  filters.setAttribute('role','group');filters.setAttribute('aria-label','Leaderboard period');
  const controls=periods.map(([key,label])=>{
    const control=button(label,()=>{if(key!==period){period=key;void load();}});
    control.dataset.period=key;filters.append(control);return control;
  });
  const summary=node('p','','club-ranking-summary');summary.setAttribute('role','status');
  const body=node('div','','club-ranking-body');
  const note=node('p','Each published discussion earns 3 points. Each reply to another member’s discussion earns 1 point.','club-leaderboard-scoring');
  board.append(filters,summary,body,note);

  function render(result){
    const entries=[...(result.entries??[])].sort((a,b)=>Number(a.rank)-Number(b.rank));
    const active=result.activeCount??entries.length;
    const members=result.memberCount??group.members??0;
    summary.textContent=plural(active,'active member')+' of '+fmt.format(members)+
      (active>entries.length?' · Showing the top '+fmt.format(entries.length):'');
    body.replaceChildren();
    if(!entries.length){
      const empty=node('div','','n-in club-ranking-empty');
      empty.append(node('strong','No activity in this period yet.'),node('p','Publish a discussion or reply to another member to earn your first points.'));
      body.append(empty);return;
    }
    if(entries.some(entry=>Number(entry.rank)<=3))body.append(podium(entries));
    const list=node('ol','','club-ranking-list');
    list.setAttribute('aria-label','Members ranked by contribution points');
    for(const entry of entries)list.append(rankRow(entry));
    body.append(list);
    paginate(list,'Club standings',10);
    const viewer=result.viewer;
    if(viewer && !entries.some(entry=>entry.you||entry.uid===viewer.uid)){
      const personal=node('section','','club-ranking-personal');
      personal.append(node('h4','Your rank'),rankRow(viewer,true));
      body.append(personal);
    } else if(!viewer && !entries.some(entry=>entry.you)){
      body.append(node('p','You haven’t earned points in this period yet.','club-ranking-personal-note'));
    }
  }

  async function load(){
    const requested=++generation;
    controls.forEach(control=>control.setAttribute('aria-pressed',String(control.dataset.period===period)));
    body.setAttribute('aria-busy','true');
    body.replaceChildren();
    summary.textContent='Loading rankings…';
    try{
      const query=new URLSearchParams({id:group.id,leaderboard:'1',days:period});
      const result=await request('/api/clubs?'+query,'GET');
      if(requested!==generation || !board.isConnected)return;
      render(result);
    }catch(error){
      if(requested!==generation || !board.isConnected)return;
      summary.textContent='Couldn’t load the rankings.';
      const failure=node('div','','n-in club-ranking-empty');
      const message=error?.status===403 ? 'Confirm that you still have access to this club.' : 'Check your connection and try again.';
      failure.append(node('p',message),button('Try again',()=>{
        controls.find(control=>control.dataset.period===period)?.focus();
        void load();
      }));body.replaceChildren(failure);
    }finally{
      if(requested===generation)body.setAttribute('aria-busy','false');
    }
  }
  void load();
  return board;
}
