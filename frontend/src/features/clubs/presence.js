import './presence.css';

const endpoint='/api/clubs/presence';
const heartbeatMs=20_000;
const localExpiryMs=30_000;

export function bindClubPresence(page,{request}) {
  const visit=crypto.randomUUID();
  let room=null,shared=false,dead=false,timer,expiry,version=0,observed=new Set(),queue=Promise.resolve();
  const enabled=()=>!!room&&!document.hidden&&!dead;
  const members=()=>[...page.querySelectorAll('[data-club-presence]')];
  const clear=club=>{if(club)queue=queue.then(()=>request(endpoint,'POST',{club,visit,action:'clear'})).catch(()=>{});};
  const reset=()=>{observed.clear();clearTimeout(expiry);paint();};

  function paint() {
    for(const wrapper of members()){
      if(!room){
        delete wrapper.dataset.clubPresenceState;
        wrapper.querySelector(':scope > .club-presence-dot')?.remove();
        continue;
      }
      const online=observed.has(wrapper.dataset.clubPresence);
      const state=online?'online':'inactive';
      if(wrapper.dataset.clubPresenceState===state)continue;
      wrapper.dataset.clubPresenceState=state;
      const dot=wrapper.querySelector(':scope > .club-presence-dot')??document.createElement('span');
      dot.className='club-presence-dot';
      dot.setAttribute('role','img');
      const label=online?'Online in this club':'Not showing online in this club';
      dot.setAttribute('aria-label',label);dot.title=label;
      if(!dot.isConnected)wrapper.append(dot);
    }
  }

  function refresh() {
    clearTimeout(timer);
    if(!enabled())return;
    const expected=++version,club=room;
    queue=queue.then(async()=>{
      if(expected!==version||!enabled())return;
      const ids=[...new Set(members().map(el=>el.dataset.clubPresence).filter(Boolean))].slice(0,80);
      try{
        const data=await request(endpoint,'POST',{club,visit,ids,action:shared?'online':'read'});
        if(expected!==version||!enabled())return;
        observed=new Set(Array.isArray(data?.online)?data.online:[]);
        paint();
        clearTimeout(expiry);
        expiry=setTimeout(reset,localExpiryMs);
      }catch{if(expected===version)reset();}
    }).then(()=>{
      if(expected===version&&enabled())timer=setTimeout(refresh,heartbeatMs);
    });
  }

  const control=document.createElement('button');
  control.className='btn btn-secondary club-presence-switch';
  control.type='button';
  control.textContent='Show me online';
  control.title='Share your online status with members of this club only while the club is visible, for this visit.';
  control.setAttribute('aria-pressed','false');
  control.onclick=()=>{
    if(!room)return;
    shared=!shared;
    control.setAttribute('aria-pressed',String(shared));
    if(!shared){version++;reset();clear(room);}
    refresh();
  };

  function onVisibility(){
    if(document.hidden){version++;clearTimeout(timer);reset();if(shared)clear(room);}
    else refresh();
  }

  document.addEventListener('visibilitychange',onVisibility);
  function dispose(){
    dead=true;version++;clearTimeout(timer);clearTimeout(expiry);
    if(shared)clear(room);
    document.removeEventListener('visibilitychange',onVisibility);
  }
  window.addEventListener('pagehide',event=>{
    if(event.persisted){version++;clearTimeout(timer);reset();if(shared)clear(room);}
    else dispose();
  });
  window.addEventListener('pageshow',event=>{if(event.persisted)refresh();});

  return {update(group){
    // While joining, viewing a public club without membership, or back on the general feed, don't poll.
    const next=group?.joined===true&&group.id?group.id:null;
    if(next!==room){
      version++;
      if(shared)clear(room);
      shared=false;
      control.setAttribute('aria-pressed','false');
      room=next;
      reset();
    }
    const anchor=page.querySelector('[data-club-presence-settings]');
    if(room&&anchor){if(control.parentElement!==anchor)anchor.append(control);control.hidden=false;}
    else control.hidden=true;
    paint();
    refresh();
  }};
}
