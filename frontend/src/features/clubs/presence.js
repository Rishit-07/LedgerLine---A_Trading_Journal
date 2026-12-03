import './presence.css';

const endpoint='/api/clubs/presence';
const heartbeatMs=20_000;
const localExpiryMs=30_000;

export function bindClubPresenceSetting(page,request) {
  const control=page.querySelector('[data-club-presence-preference]');
  const status=page.querySelector('[data-club-presence-preference-status]');
  if(!control||!status)return;
  const paint=enabled=>{
    control.classList.toggle('on',enabled);
    control.setAttribute('aria-checked',String(enabled));
  };
  void request(endpoint,'POST',{action:'get_preference'}).then(({enabled})=>{
    paint(enabled===true);control.disabled=false;
  }).catch(()=>{status.textContent='Could not load this setting. Try reloading.';});
  control.onclick=async()=>{
    const enabled=control.getAttribute('aria-checked')!=='true';
    control.disabled=true;status.textContent='';
    try{
      const preference=await request(endpoint,'POST',{action:'set_preference',enabled});
      paint(preference.enabled===true);
      status.textContent=preference.enabled?'Club activity status is on.':'Club activity status is off.';
    }catch(error){status.textContent=error.message||'Could not save this setting.';}
    finally{control.disabled=false;}
  };
}

export function bindClubPresence(page,{request,viewerUid,signal}) {
  const visit=crypto.randomUUID();
  let room=null,dead=false,timer,expiry,version=0,observed=new Set(),tracked=new Set(),queue=Promise.resolve();
  const enabled=()=>!!room&&!document.hidden&&!dead;
  const members=()=>[...page.querySelectorAll('[data-club-presence]')];
  const idsToCheck=()=>[...new Set([viewerUid,...members().map(el=>el.dataset.clubPresence)].filter(Boolean))].slice(0,80);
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
      if(wrapper.dataset.clubPresenceState===state&&wrapper.querySelector(':scope > .club-presence-dot'))continue;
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
      const ids=idsToCheck();
      tracked=new Set(ids);
      try{
        const data=await request(endpoint,'POST',{club,visit,ids,action:'online'});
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

  // Reply threads and rosters can redraw independently of the club page.
  const observer=new MutationObserver(mutations=>{
    if(!room||!mutations.some(({addedNodes})=>[...addedNodes].some(node=>
      node.nodeType===1&&(node.matches('[data-club-presence]')||node.querySelector('[data-club-presence]')))))return;
    paint();
    if(enabled()&&idsToCheck().some(uid=>!tracked.has(uid)))refresh();
  });
  observer.observe(page,{childList:true,subtree:true});

  function onVisibility(){
    if(document.hidden){version++;clearTimeout(timer);reset();clear(room);}
    else refresh();
  }

  document.addEventListener('visibilitychange',onVisibility);
  function dispose(){
    if(dead)return;
    dead=true;version++;clearTimeout(timer);clearTimeout(expiry);
    clear(room);
    document.removeEventListener('visibilitychange',onVisibility);
    observer.disconnect();
  }
  window.addEventListener('pagehide',event=>{
    if(event.persisted){version++;clearTimeout(timer);reset();clear(room);}
    else dispose();
  },{signal});
  window.addEventListener('pageshow',event=>{if(event.persisted)refresh();},{signal});
  signal?.addEventListener('abort',dispose,{once:true});

  return {update(group){
    // While joining, viewing a public club without membership, or back on the general feed, don't poll.
    const next=group?.joined===true&&group.id?group.id:null;
    if(next!==room){
      version++;
      clear(room);
      room=next;
      tracked.clear();
      reset();
    }
    paint();
    refresh();
  }};
}
