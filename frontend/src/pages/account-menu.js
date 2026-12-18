import { paintAvatarPhoto } from './profile-picture.js';
import { profileInitials } from './profile-name.js';
import { bindPageTheme } from './shared.js';
import { clearVisitTheme } from '../theme-preference.js';
import './account-menu.css';

const icons = {
  profile: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/>',
  clubs: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 6a3 3 0 0 1 0 6m2 2a5 5 0 0 1 3 4v2"/>',
  billing: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18"/>',
  badges: '<circle cx="12" cy="9" r="5"/><path d="m8 13-2 8 6-3 6 3-2-8"/>',
  rewards: '<rect x="3" y="8" width="18" height="4"/><path d="M12 8v13M5 12v9h14v-9M12 8c-3 0-4-4-1.5-4S12 8 12 8zm0 0c3 0 4-4 1.5-4S12 8 12 8z"/>',
  alerts: '<path d="M6 15V10a6 6 0 0 1 12 0v5l2 2H4z M10 19a2 2 0 0 0 4 0"/>',
  tickets: '<path d="M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z M9 7v12"/>',
  settings: '<path d="M5 7h14M5 12h14M5 17h14M9 5v4M15 10v4M10 15v4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.5-2.5 1.8-2.5 3.5M12 16h.01"/>',
  feedback: '<path d="M20 11.5a7 7 0 0 1-7 7H5l1.5-3A7 7 0 1 1 20 11.5z M9 11h6 M9 14h4"/>',
  logout: '<path d="M10 5H5v14h5m3-7h7m-3-3 3 3-3 3"/>',
  moon: '<path d="M20.7 15.4A9 9 0 0 1 8.6 3.3a9 9 0 1 0 12.1 12.1Z"/>',
  sun: '<circle cx="12" cy="12" r="3.5"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
};
const svg = key => '<svg class="am-icon am-icon-'+key+'" viewBox="0 0 24 24" aria-hidden="true">'+icons[key]+'</svg>';
const items = [
  ['/profile','Profile','profile'], ['/clubs','Community','clubs'], ['/subscriptions','Subscriptions','billing'],
  ['/badges','Badges','badges'], ['/rewards','Rewards','rewards'], ['/notifications','Notifications','alerts'],
  ['/tickets','My tickets','tickets'], ['/settings','Settings','settings'],
];
const adminItems = [['/admin/profile','Admin profile','profile'], ['/admin/settings','Admin settings','settings']];
const link = ([href,label,icon]) => '<a class="am-row" href="'+href+'">'+svg(icon)+'<span>'+label+'</span>'+
  (icon==='billing'?'<small class="am-plan" data-account-plan hidden></small>':'')+'</a>';
const avatar = '<span class="dash-avatar am-avatar" aria-hidden="true"><span data-account-initials></span><img data-account-photo alt="" width="42" height="42" referrerpolicy="no-referrer" hidden></span>';

// A disclosure rather than an ARIA application menu: linked pages and actions use their native semantics.
export function bindAccountMenu(page, { name, email, plan, photoUrl, signOut, status, destination='/', compact=false, section='workspace', signal }) {
  const slot = page.querySelector('[data-account-slot]');
  if (!slot) return;
  const links = section === 'admin' ? adminItems : items;
  slot.innerHTML = `<div class="am" data-dash-account>
    ${!compact&&section!=='admin'?'<a class="am-help-shortcut" href="/support" aria-label="Get help" title="Get help">'+svg('help')+'</a>':''}
    <button class="btn btn-secondary am-trigger workspace-profile" type="button" data-no-icon data-account-trigger data-motion-expand-button
      aria-label="Account menu" aria-expanded="false" aria-controls="dash-account-links">${avatar}<span data-motion-button-label aria-hidden="true">Account</span></button>
    <nav class="am-panel dash-account-popover" id="dash-account-links" aria-label="Account" hidden inert>
      <div class="am-identity">${avatar}<div><strong data-account-name></strong><small data-account-email></small></div></div>
      <div class="am-group">
        ${compact?'':link(links[0])}
        <button class="am-row" type="button" data-page-theme data-no-icon>${svg('moon')}${svg('sun')}<span data-theme-label>Dark mode</span></button>
        ${compact?'':links.slice(1).map(link).join('')}
      </div>
      <div class="am-group am-utilities">
        ${link(['/support','Help center','help'])}
        ${section!=='admin'?link(['/support?topic=feedback#contact','Give feedback','feedback']):''}
        <button type="button" class="am-row" data-no-icon data-report-problem>${svg('help')}<span>Report a problem here</span></button>
        <button type="button" class="am-row am-sign-out" data-no-icon data-sign-out>${svg('logout')}<span>Sign out</span></button>
      </div>
    </nav>
  </div>`;
  const account = slot.firstElementChild;
  const trigger = account.querySelector('[data-account-trigger]');
  const panel = account.querySelector('nav');
  const signOutButton = account.querySelector('[data-sign-out]');
  account.querySelector('[data-report-problem]')?.addEventListener('click', () => { document.dispatchEvent(new CustomEvent('ledgerline:report-problem')); });
  const chip=account.querySelector('[data-account-plan]');
  const plans={free:'Free',pro:'Pro',mentor:'Mentor'};
  const paintPlan=value=>{
    if(!chip)return;
    const label=typeof value==='string'&&Object.hasOwn(plans,value)?plans[value]:'';
    chip.textContent=label;
    chip.hidden=!label;
    if(label)chip.dataset.accountPlanTier=value;else delete chip.dataset.accountPlanTier;
    chip.parentElement.setAttribute('aria-label',label?'Subscriptions, current plan: '+label:'Subscriptions');
  };
  paintPlan(plan);
  page.addEventListener('ledgerline:plan-changed',event=>paintPlan(event.detail));
  const displayName = name?.trim() || 'Your account';
  account.querySelector('[data-account-name]').textContent = displayName;
  const emailLine = account.querySelector('[data-account-email]');
  emailLine.textContent = email?.trim() || '';
  emailLine.hidden = !emailLine.textContent || emailLine.textContent === displayName;
  const initials = profileInitials(displayName);
  for (const label of account.querySelectorAll('[data-account-initials]')) label.textContent = initials;
  if (typeof photoUrl === 'string' && /^(https:\/\/|data:image\/jpeg;base64,)/i.test(photoUrl)) {
    for (const photo of account.querySelectorAll('[data-account-photo]')) {
      paintAvatarPhoto(photo, photoUrl);
    }
  }
  [...panel.querySelectorAll('a[href]')].find(a=>a.pathname===location.pathname)?.setAttribute('aria-current','page');
  bindPageTheme(account,signal);
  let open = false, animation;
  const shouldAnimate = () => typeof panel.animate === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  function fit() {
    if(!open)return;
    const anchor = trigger.getBoundingClientRect(), viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0, bottom = top + (viewport?.height ?? window.innerHeight);
    if(anchor.bottom<=top||anchor.top>=bottom){setOpen(false);return;}
    const zoom = Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    const below = bottom-anchor.bottom-10*zoom-10, above=anchor.top-top-10*zoom-10;
    const upward=below<205*zoom && above>below;
    panel.toggleAttribute('data-above',upward);
    panel.style.maxHeight = Math.max(60, Math.min(520,(upward?above:below)/zoom))+'px';
  }
  function setOpen(next) {
    if (next===open) return;
    const style = panel.hidden ? null : getComputedStyle(panel);
    const from = style ? { opacity:style.opacity,transform:style.transform } : null;
    animation?.cancel(); animation = undefined;
    open=next;
    trigger.setAttribute('aria-expanded',String(open));
    panel.inert=!open;
    if(open){panel.hidden=false;fit();}
    const offset=panel.hasAttribute('data-above')?1:-1;
    const finish=()=>{if(!open)panel.hidden=true;};
    if (!shouldAnimate()) {finish();return;}
    const to=open?{opacity:1,transform:'none'}:{opacity:0,transform:`translateY(${offset*4}px) scale(.985)`};
    const run=panel.animate([from??{opacity:0,transform:`translateY(${offset*6}px) scale(.98)`},to],{duration:open?180:120,easing:open?'cubic-bezier(.2,.8,.3,1)':'ease-in',fill:'both'});
    animation=run;
    run.finished.then(()=>{if(animation!==run)return;animation=undefined;finish();run.cancel();},()=>{});
  }
  trigger.onclick = (event) => {
    setOpen(!open);
    if (open && event.detail===0) panel.querySelector('a,button')?.focus();
  };
  trigger.addEventListener('keydown',event=>{
    if(event.key!=='ArrowDown')return;
    event.preventDefault();setOpen(true);panel.querySelector('a,button')?.focus();
  });
  account.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||!open)return;
    event.preventDefault();event.stopPropagation();trigger.focus();setOpen(false);
  });
  account.addEventListener('focusout',event=>{if(!account.contains(event.relatedTarget))setOpen(false);});
  const outside=event=>{if(!account.contains(event.target))setOpen(false);};
  document.addEventListener('pointerdown',outside,{signal});
  window.addEventListener('scroll',fit,{passive:true,signal});
  window.addEventListener('resize',fit,{signal});
  window.visualViewport?.addEventListener('resize',fit,{signal});
  window.visualViewport?.addEventListener('scroll',fit,{passive:true,signal});
  window.addEventListener('pagehide',()=>setOpen(false),{signal});
  signOutButton.addEventListener('click',async()=>{
    signOutButton.disabled=true;
    try { await signOut();clearVisitTheme();location.replace(destination); }
    catch { if(status)status.textContent='Unable to sign out. Try again.';signOutButton.disabled=false; }
  });
  return { signOutButton };
}
