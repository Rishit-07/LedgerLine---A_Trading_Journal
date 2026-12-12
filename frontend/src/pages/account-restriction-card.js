import {planPromptMascot} from '../features/billing/plan-prompt-mascot.js';
import '../features/billing/plan-prompt.css';
import './account-restriction-card.css';

const copy = {
  block: ['Community access restricted','You can still use your private journal. Messaging and community actions are blocked until an admin lifts the restriction.','Private journal: open. Community actions: on hold.'],
  suspend: ['Account temporarily suspended','Your journal is not deleted. Try signing in again after the time below, or contact support if you need help.','This is a temporary lock, not a deletion.'],
  ban: ['Account access banned','You cannot use the app unless an admin lifts the ban. If you think this is a mistake, contact support.','The app is locked. You can still reach support.'],
  legacy: ['Account access disabled','You cannot use the app right now. Contact support if you need help or think this is a mistake.','Support is still available.'],
};
const seen = new Set();
export function openAccountRestriction(state, {uid, leave}={}) {
  const content=copy[state?.kind];
  if(!content)return;
  const locked=state.kind!=='block';
  const key=uid+':'+state.kind+':'+(state.noticeId??'');
  let prior=document.querySelector('.account-restriction-card[open]');
  if(prior){
    if(prior.dataset.notice===key || !locked)return;
    prior.close();prior.remove();
  }
  if(!locked&&seen.has(key))return;
  if(!locked&&document.querySelector('dialog[open]')){
    document.querySelector('dialog[open]').addEventListener('close',()=>openAccountRestriction(state,{uid,leave}),{once:true});
    return;
  }
  seen.add(key);
  const oldFocus=document.activeElement;
  const dialog=document.createElement('dialog');
  dialog.className='plan-prompt account-restriction-card';
  dialog.dataset.kind=state.kind;
  dialog.dataset.notice=key;
  dialog.setAttribute('aria-labelledby','account-restriction-title');
  dialog.setAttribute('aria-describedby','account-restriction-description');
  dialog.innerHTML=`<article class="plan-prompt-paper">
    <header class="plan-prompt-mast"><span class="plan-prompt-brand">
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="m12 3 10 17H2L12 3Z"/><path d="M12 9v4m0 3v1"/></svg>Ledgerline</span>
    </header>
    <div class="plan-prompt-hero"><div><p class="plan-prompt-meta">Account notice</p><h2 id="account-restriction-title"></h2></div></div>
    <p class="plan-prompt-details" id="account-restriction-description"></p>
    <p data-restriction-time hidden></p>
    <p class="plan-prompt-quote"><strong>Ledger:</strong><span data-dialogue></span></p>
    <footer class="plan-prompt-actions"><button class="btn btn-ghost" type="button"></button><a class="btn btn-primary" href="/support?topic=account#contact" autofocus>Get help</a></footer>
  </article>`;
  const [title,description,line]=content;
  dialog.querySelector('h2').textContent=title;
  dialog.querySelector('.plan-prompt-details').textContent=description;
  dialog.querySelector('[data-dialogue]').textContent=line;
  const art=planPromptMascot('free');
  const glasses=art.querySelector('.plan-prompt-glasses');
  if(glasses){
    const face=document.createElementNS('http://www.w3.org/2000/svg','path');
    face.setAttribute('d',locked?'M-25-34l13-4m24 0 13 4M-19-23v6m38-6v6M-10 4q10-8 20 0':'M-25-35l16 8m18 0 16-8M-19-20v6m38-6v6M-10 3h20');
    face.setAttribute('stroke','#271e22');face.setAttribute('stroke-width','4');face.setAttribute('fill','none');
    face.setAttribute('stroke-linecap','round');glasses.replaceWith(face);
  }
  dialog.querySelector('.plan-prompt-hero').append(art);
  const until=state.until?new Date(state.until):null;
  if(state.kind==='suspend'&&until&&Number.isFinite(until.getTime())){
    const time=dialog.querySelector('[data-restriction-time]');
    time.textContent='Suspended until '+new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(until);
    time.hidden=false;
  }
  const button=dialog.querySelector('button');
  button.textContent=locked?'Sign out':'Continue to journal';
  button.onclick=async()=>{
    if(!locked){dialog.close();return;}
    button.disabled=true;
    try{if(leave)await leave();location.replace('/auth');}catch{button.disabled=false;}
  };
  if(locked)dialog.addEventListener('cancel',event=>event.preventDefault());
  dialog.addEventListener('close',()=>{dialog.remove();if(!locked&&oldFocus?.isConnected)oldFocus.focus({preventScroll:true});},{once:true});
  document.body.append(dialog);
  dialog.showModal();
}
