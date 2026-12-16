import {communityAvatar} from './profile-picture.js';
import { node, select, button, message } from './workspace-ui.js';
import { paginate } from './pagination.js';
import './community.css';

function heading(active) {
  const links=[['people','People','user'],['clubs','Clubs','users']];
  return `<div class="ws-notice"><strong>House rules</strong><p>Share how you plan, trade and review. Keep tips, trade calls and paid signals out of the discussion.</p></div>
    <nav class="community-nav n-out" aria-label="Community pages">${links.map(([key,text,glyph])=>`<a href="/${key}" data-button-icon="${glyph}" ${active===key?'aria-current="page"':''}>${text}</a>`).join('')}</nav>`;
}
const viewGlyphs = { Discover:'compass', 'From events':'calendar', Connections:'link' };

function action(label, glyph, callback) {
  const control=button(label,callback);
  control.dataset.buttonIcon=glyph;
  return control;
}

function connectionStatus(state, outgoing=true, onClick) {
  const pending=state==='pending';
  const label=pending?(outgoing?'Invitation pending':'Wants to connect'):'Connected';
  const badge=onClick?button(label,onClick):node('span',label);
  badge.className=(onClick?'btn btn-secondary ':'')+'community-connection-status is-'+(pending?'pending':'connected');
  if(onClick){
    badge.dataset.noIcon='';
    badge.setAttribute('aria-label',label+' · View connections');
  }
  const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
  icon.setAttribute('viewBox','0 0 24 24');
  icon.setAttribute('aria-hidden','true');
  icon.setAttribute('focusable','false');
  const path=document.createElementNS(icon.namespaceURI,'path');
  path.setAttribute('d',pending?'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16z M12 8v4l3 2':'M5 12.5l4.5 4.5L19 7.5');
  icon.append(path);badge.prepend(icon);
  return badge;
}

function journalStreak(days) {
  return days+'-day journal streak';
}

function tabs(root, labels, onChange) {
  const controls=labels.map(label=>action(label,viewGlyphs[label],()=>activate(label)));
  root.append(...controls);
  function activate(label) {
    controls.forEach((control,i)=>control.setAttribute('aria-pressed',String(labels[i]===label)));
    onChange(label);
  }
  return activate;
}
export const people={
  title:'Community',description:'Find traders and connect over the way you trade.',
  content:heading('people')+`<div class="community-tabs n-in" data-tabs role="group" aria-label="People views"></div><section class="community-body">
    <div class="community-list-head"><label>Search traders<span class="community-search-field"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12z M14.5 14.5L20 20"/></svg><input type="search" class="n-in" data-search placeholder="Name or headline" autocomplete="off"></span></label><a class="btn btn-secondary" href="/portfolio" data-button-icon="edit">Edit my portfolio</a></div>
    <div class="community-grid" data-people></div><p role="status" data-feedback></p></section>`,
  async bind(page,{data,request,reload}) {
    const list=select(page,'[data-people]'),search=select(page,'[data-search]'),status=select(page,'[data-feedback]');
    let friends=[],view='Discover',friendsLoaded=false;
    async function refresh() {
      try { friends=(await request('/api/streak/friends','GET')).friends;friendsLoaded=true; }
      catch { friendsLoaded=false;status.textContent='Connections could not load.'; }
    }
    async function mutate(control,action,payload) {
      control.disabled=true;
      try {
        await request('/api/streak/friends/'+action,'POST',payload);
        status.textContent=action==='invite'?'Invitation sent.':action==='accept'?'Connection accepted.':'Connection updated.';
        const updated=await reload();data.profiles=updated.profiles;await refresh();render();
      } catch(error) {status.textContent=error.message;control.disabled=false;}
    }
    function render() {
      const term=search.value.trim().toLowerCase(),discover=view!=='Connections';
      const rows=(view==='From events'?data.profiles.filter(r=>r.metAt):discover?data.profiles:friends).filter(row=>(row.name+' '+(row.headline||'')).toLowerCase().includes(term));
      list.replaceChildren(...rows.map(row=>{
        const card=node('article','','n-out community-person');
        const header=node('header'),identity=node('div','','community-person-identity');
        identity.append(node('h2',row.name));
        header.append(communityAvatar(row.name,row.avatar),identity);
        card.append(header);
        const actions=node('div','','ws-actions');
        if(discover) {
          if(row.headline)identity.append(node('p',row.headline));
          const facts=[row.metAt?'Met at '+row.metAt:null,row.streak>0?journalStreak(row.streak):null].filter(Boolean);
          if(facts.length)identity.append(node('small',facts.join(' · ')));
          const portfolio=node('a','Portfolio','btn btn-secondary');
          portfolio.href='/p/'+encodeURIComponent(row.slug);
          portfolio.dataset.buttonIcon='file';
          actions.append(portfolio);
          if(!row.connection)actions.append(action('Connect','invite',e=>mutate(e.currentTarget,'invite',{code:row.code})));
          else if(row.connection==='pending'||row.connection==='active')actions.append(connectionStatus(row.connection,true,()=>{
            activate('Connections');
            select(page,'[data-tabs] [aria-pressed="true"]').focus();
          }));
        } else {
          if(row.status==='active'&&row.current>0)identity.append(node('small',journalStreak(row.current)));
          if(row.status==='pending'||row.status==='active')identity.append(connectionStatus(row.status,row.outgoing));
          if(row.status==='pending'&&!row.outgoing){
            const accept=action('Accept','check',e=>mutate(e.currentTarget,'accept',{id:row.id}));
            accept.className='btn btn-primary';actions.append(accept);
          }
          const endBtn=action(row.status==='active'?'End connection':row.outgoing?'Cancel invitation':'Decline',row.status==='active'?'out':'close',e=>mutate(e.currentTarget,'end',{id:row.id}));
          endBtn.className='btn btn-danger';
          actions.append(endBtn);
        }
        card.append(actions);return card;
      }));
      if(!rows.length)list.append(message(term?'No traders match this search.':discover?'Public portfolios will appear here when traders publish them.':friendsLoaded?'Your invitations and connections will appear here.':'Connections are unavailable.'));
      paginate(list,'People',6,view+term);
    }
    const activate=tabs(select(page,'[data-tabs]'),['Discover',...(data.profiles.some(r=>r.metAt)?['From events']:[]),'Connections'],value=>{view=value;render();});
    search.addEventListener('input',render);activate('Discover');await refresh();render();
  }
};
