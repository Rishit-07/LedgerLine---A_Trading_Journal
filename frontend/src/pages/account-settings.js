import { playUiSound } from '../ui-sounds.js';
import { bindSoundSettings, soundSettingsMarkup } from './sound-settings.js';
import { bindHapticSettings, hapticSettingsMarkup } from './haptic-settings.js';
import { downloadBackup } from '../components/account-backup.js';
import { downloadFile } from '../components/file-actions.js';
import { setTourReplay, tourReplayEnabled } from '../tour-replay.js';
import { bindClubPresenceSetting } from '../features/clubs/presence.js';
import { togglePageTheme } from './shared.js';
import { clearVisitTheme } from '../theme-preference.js';
import {screenshotData} from '../components/trade-screenshots.js';
import { createFileUpload } from '../components/file-upload.js';
import { enrolTotp, removeTotp, twoStepStatus } from '../mfa.js';
import { bindPasskeys, passkeysMarkup } from './account-passkeys.js';
import {avatarUrl} from './profile-picture.js';
import { portfolioPath, portfolioVisibilityMarkup, fillPortfolioVisibility, readPortfolioVisibility } from './portfolio-preferences.js';
import { markets, submit, formValues } from './workspace-ui.js';
import { savePop, localPop } from '../features/ledger-bot/index.js';
import { metatraderMarkup, bindMetaTrader } from '../features/metatrader/panel.js';
import { accountAction, accountAvatarMarkup, accountIcon, accountInitials, accountTags, animateAccountEntry, bindAccountSignOut } from './account-ui.js';
import { clockSettingsMarkup, bindClockSettings } from '../features/dashboard/clock-settings.js';
import './account-pages.css';
import '../styles/mobile-form-actions.css';
import { bindAccountDevices, devicesMarkup } from './account-devices.js';

const sections = [
  ['account','Account','user'],['metatrader','MetaTrader','briefcase-business'],['rules','Trading rules','list-checks'],
  ['notifications','Notifications','bell'],['appearance','Appearance','sun'],['clock','Clock','clock'],['portfolio','Portfolio','user'],['security','Sign-in and security','shield'],['devices','Devices','shield'],['privacy','Data and privacy','shield'],['billing','Subscriptions','credit-card']
];
const ruleDefinitions = [['risk','Risk per trade',[0.25,0.5,1,1.5,2],'%'],['loss','Daily loss limit',[1,2,3,4],'R'],['trades','Max trades per day',[2,3,5,8,10],'']];
const iconPaths = {
  user:'M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M4 21a8 8 0 0 1 16 0',
  'briefcase-business':'M10 14l4-4 M9 15l-1 1a3 3 0 1 1-4-4l4-4a3 3 0 0 1 4 0 M12 16a3 3 0 0 0 4 0l4-4a3 3 0 1 0-4-4l-1 1',
  'list-checks':'M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6z M8 12l3 3 5-6',
  bell:'M4 18h16l-2-3V9a6 6 0 0 0-12 0v6z M10 21h4',
  clock:'M12 7v5l3 2 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  sun:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M12 1v3 M12 20v3 M1 12h3 M20 12h3 M4 4l2 2 M18 18l2 2 M20 4l-2 2 M6 18l-2 2',
  shield:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3',
  'credit-card':'M3 7h18v14H3z M8 7V4h8v3 M3 12h18'
};
const saveButton = '<button class="btn btn-primary">Save changes</button><p role="status"></p>';
const panel = (key,title,content) => `<section class="n-out account-panel account-preference-panel" id="account-setting-${key}" aria-labelledby="account-heading-${key}" data-preference="${key}" hidden><h2 id="account-heading-${key}">${title}</h2>${content}</section>`;
const settingsGroups = [
  { title:'Your account', ids:['account','portfolio','security','devices','billing'] },
  { title:'Workspace', ids:['metatrader','rules','notifications','appearance','clock'] },
  { title:'Privacy', ids:['privacy'] },
];
const profileDetails = accountAction({ title:'Profile details', detail:'Update your display name and trading markets.', icon:'edit', attrs:'data-edit-profile aria-haspopup="dialog" aria-controls="account-edit-dialog"' });
const profilePicture = accountAction({ title:'Profile picture', detail:'Upload a new picture or remove the current one.', icon:'image', attrs:'data-edit-picture aria-haspopup="dialog" aria-controls="account-edit-dialog"' });

function settingsSection([id,label,icon]) {
  return `<button type="button" class="btn btn-ghost" aria-controls="account-setting-${id}" aria-pressed="false" data-pref-tab="${id}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${iconPaths[icon]}"/></svg><span>${label}</span></button>`;
}

function editProfileDialog() {
  return `<dialog class="n-out dash-dialog account-edit-dialog" id="account-edit-dialog" data-motion-grow aria-labelledby="account-edit-title" aria-describedby="account-edit-description">
    <header class="account-edit-heading">
      <div><span class="account-eyebrow">Account settings</span><h2 id="account-edit-title" tabindex="-1">Edit profile</h2><p id="account-edit-description">Save your profile details or photo separately. Portfolio visibility settings stay the same.</p></div>
      <button class="btn btn-secondary btn-icon" type="button" data-account-edit-close aria-label="Close edit profile">${accountIcon('close')}</button>
    </header>
    <div class="account-edit-layout">
      <aside class="n-in account-draft-preview" aria-label="Profile preview">
        <span class="account-eyebrow">Live preview</span>
        ${accountAvatarMarkup('data-account-preview-image')}
        <strong data-account-draft-name>Your account</strong>
        <div class="account-tags" data-account-draft-markets></div>
      </aside>
      <div class="account-edit-fields">
        <form class="ws-form" data-edit="account">
          <label>Display name<input class="n-in" name="displayName" maxlength="100" autocomplete="name" required></label>
          <fieldset class="account-market-choices"><legend>Your markets</legend>${Object.entries(markets).map(([key,label])=>`<label><input name="markets" type="checkbox" value="${key}"><span>${label}</span></label>`).join('')}</fieldset>
          <div class="account-form-footer mobile-form-actions"><button type="submit" class="btn btn-primary" disabled>Save changes</button><p role="status"></p></div>
        </form>
        <form class="ws-form account-edit-photo" data-avatar-form>
          <label>Profile picture<input name="picture" type="file" accept="image/jpeg,image/png,image/webp"></label>
          <div class="btn-row account-form-footer"><button class="btn btn-primary">Save picture</button><button class="btn btn-danger" type="button" data-remove-avatar>Remove picture</button></div>
          <p role="status" data-avatar-save-status></p>
        </form>
      </div>
    </div>
  </dialog>`;
}

export function settingsMarkup(notifications) {
  return `<div class="account-settings-layout account-board account-center">
    <aside class="account-center-rail">
      <section class="n-out account-panel account-settings-identity" aria-labelledby="settings-identity-name">
        ${accountAvatarMarkup()}
        <div><span class="account-eyebrow">LedgerLine account</span><h2 id="settings-identity-name" data-account-settings-name>Your account</h2></div>
        <div class="account-tags" data-account-settings-markets></div>
        <a class="btn btn-secondary" href="/profile">Back to profile</a>
      </section>
      <nav class="n-out account-panel account-nav account-center-nav" aria-label="Settings sections">
        ${settingsGroups.map(({ title, ids })=>`<div class="account-nav-group"><strong>${title}</strong>${ids.map(id=>settingsSection(sections.find(([key])=>key===id))).join('')}</div>`).join('')}
      </nav>
      <div class="account-center-mobile-nav"><label for="account-setting-topic">Settings section</label><select class="n-in" id="account-setting-topic" data-pref-mobile>${sections.map(([id,label])=>`<option value="${id}">${label}</option>`).join('')}</select></div>
    </aside>
    <div class="account-settings-panels">
    ${panel('account','Account',`<p>Your display name, picture, and market choices.</p><div class="account-action-list">${profileDetails}${profilePicture}</div><p class="account-inline-status" role="status" data-account-edit-state></p>
      <div class="account-panel-divider" data-tour-preferences hidden><h3>Tour preview</h3>
        <p>Test the Dashboard tour and page guides on this browser.</p>
        <label><input type="checkbox" data-tour-replay-toggle> Replay guides after each sign-in</label>
        <p><a class="btn btn-secondary" href="/dashboard?tour-replay=on">Start Dashboard tour</a></p>
        <p role="status" data-tour-replay-status></p>
      </div>
      <div class="account-panel-divider"><h3>Account access</h3><div class="account-action-list">
        ${accountAction({ title:'Sign-in and security', detail:'Two-step sign-in and passkeys.', icon:'security', href:'#security' })}
        ${accountAction({ title:'Signed-in devices', detail:'See and manage your active sessions.', icon:'device', href:'#devices' })}
        ${accountAction({ title:'Sign out', detail:'End this session on this device.', icon:'signout', attrs:'data-account-signout', danger:true })}
      </div></div>`)}
    ${panel('clock','Clock',clockSettingsMarkup())}
    ${panel('metatrader','MetaTrader',metatraderMarkup)}
    ${panel('rules','Trading rules',`<form class="ws-form" data-edit="rules">${ruleDefinitions.map(([key,label,values,unit])=>`<div class="account-rule"><label>${label}<select name="${key}" class="n-in">${values.map(v=>`<option value="${v}">${v}${unit}</option>`).join('')}</select></label><label><input type="checkbox" name="hardRules" value="${key}"> Hard rule</label></div>`).join('')}${saveButton}</form><div class="lb-setting"><div><strong>Ledger bot pops in and out</strong><small>Appears for a few seconds every 5 minutes. Turn off to keep Ledger on screen, still, with no animation.</small></div><button type="button" class="n-switch n-in on" data-bot-pop aria-pressed="true" aria-label="Ledger bot pops in and out"><span class="n-knob"></span></button></div><p role="status" data-bot-pop-status></p>`)}
    <div id="account-setting-notifications" data-preference="notifications" hidden>${notifications}</div>
    ${panel('appearance','Appearance',`<p>Choose how LedgerLine looks and feels on this device.</p><div class="account-setting-line"><span class="account-action-icon">${accountIcon('theme')}</span><div><strong>Workspace theme</strong><small data-settings-theme>Light mode</small></div><button class="btn btn-secondary" type="button" data-change-theme>Switch theme</button></div>${hapticSettingsMarkup}${soundSettingsMarkup}`)}
    ${panel('security','Sign-in and security',`<h3>Two-step sign-in</h3><p>Ask for a 6-digit code from an authenticator app each time you sign in. This protects your journal even if your password leaks.</p><p data-mfa-state role="status"></p><div class="btn-row"><button type="button" class="btn btn-primary" data-mfa-on hidden>Turn on two-step sign-in</button><button type="button" class="btn btn-danger" data-mfa-off hidden>Turn off</button></div>${passkeysMarkup}`)}
    ${panel('devices','Devices and sign-in',devicesMarkup)}
    ${panel('privacy','Data and privacy',`<p>Control optional data use, what you share, and access to your account records.</p><div class="account-action-list">
      ${accountAction({ title:'Cookie settings', detail:'Manage optional preferences and analytics.', icon:'settings', attrs:'data-cookie-settings' })}
      ${accountAction({ title:'Portfolio visibility', detail:'Choose which sections visitors can see.', icon:'portfolio', href:'#portfolio' })}
      ${accountAction({ title:'Privacy policy', detail:'Learn how LedgerLine handles your data.', icon:'security', href:'/privacy' })}
      ${accountAction({ title:'Data request or grievance', detail:'Get help with a privacy request you can’t complete here.', icon:'security', href:'/support#contact' })}
    </div><div class="account-panel-divider"><div class="lb-setting"><div><strong>Club activity status</strong><small>Show a green dot to members of the club you’re viewing. Off by default.</small></div><button type="button" class="n-switch n-in" role="switch" aria-checked="false" aria-label="Show my online status in Clubs" data-club-presence-preference disabled><span class="n-knob"></span></button></div><p role="status" data-club-presence-preference-status></p></div>
    <div class="account-panel-divider"><h3>AI preferences</h3><label><input type="checkbox" data-report-consent disabled> Allow AI reviews to use my aggregated trading records</label><p data-consent-status role="status"></p></div>
    <div class="account-panel-divider"><h3>Export your data</h3><div class="account-action-list">
      ${accountAction({ title:'Download my data', detail:'Download your account records and trade screenshots in a ZIP.', icon:'download', attrs:'data-export-data' })}
      ${accountAction({ title:'Export trades as CSV', detail:'Open your trade history export.', icon:'download', href:'/history#export' })}
    </div></div><div class="account-panel-divider"><h3>Start your trade history over</h3><p>Removes every trade and the journal notes attached to them, and disconnects MetaTrader live sync, so you can import again from a clean start. Your account and settings stay.</p><button type="button" class="btn btn-danger" data-clear-trades>Clear my trade history…</button></div><div class="account-panel-divider"><h3>Delete your account</h3><p>Deleting removes your journal, settings, and community activity and cannot be undone.</p><button type="button" class="btn btn-danger" data-delete-account>Delete my account…</button></div><p data-data-status role="status"></p>`)}
    ${panel('portfolio','Portfolio',`<form class="ws-form" data-portfolio-settings>${portfolioVisibilityMarkup}<button class="btn btn-primary" disabled>Save portfolio settings</button><p role="status"></p></form><div class="account-actions"><a data-own-portfolio href="/portfolio">Open my portfolio</a></div>`)}
    ${panel('billing','Subscriptions','<p>See your current plan, access dates, monthly usage and invoices. Payment is in crypto.</p><a class="btn btn-primary" href="/subscriptions">Open subscriptions</a>')}
    </div>${editProfileDialog()}</div>`;
}

export async function bindAccountSettings(page,request,{photoUrl,uid,signal}={}) {
  if (uid) {
    const replay = page.querySelector('[data-tour-replay-toggle]');
    const status = page.querySelector('[data-tour-replay-status]');
    page.querySelector('[data-tour-preferences]').hidden = false;
    try { replay.checked = tourReplayEnabled(uid); }
    catch { replay.disabled = true; status.textContent = 'Browser storage is unavailable.'; }
    replay.addEventListener('change', () => {
      try {
        setTourReplay(uid, replay.checked);
        status.textContent = replay.checked ? 'Tour replay is on for this browser.' : 'Tour replay is off.';
      } catch {
        replay.checked = !replay.checked;
        status.textContent = 'Could not save this setting in this browser.';
      }
    });
  }

  const editor=page.querySelector('#account-edit-dialog');
  const details=editor.querySelector('[data-edit="account"]');
  const avatarForm=editor.querySelector('[data-avatar-form]');
  const initialName=page.querySelector('[data-account-name]')?.textContent.trim() || 'Your account';
  const editorStatus=page.querySelector('[data-account-edit-state]');
  const draftName=editor.querySelector('[data-account-draft-name]');
  const draftMarkets=editor.querySelector('[data-account-draft-markets]');
  const marketChecks=[...details.querySelectorAll('[name=markets]')];
  const mobileNav=page.querySelector('[data-pref-mobile]');
  let savedProfile=null;
  let editTrigger=null;

  function paintDraft() {
    const name=details.elements.displayName.value.trim() || initialName;
    draftName.textContent=name;
    editor.querySelector('[data-account-initials]').textContent=accountInitials(name);
    accountTags(draftMarkets, marketChecks.filter(item=>item.checked).map(item=>markets[item.value]));
  }
  function fillDetails(record) {
    details.elements.displayName.value=record?.displayName ?? initialName;
    for(const item of marketChecks) item.checked=record?.markets?.includes(item.value) ?? false;
    paintDraft();
  }
  function paintSaved(record) {
    const name=record?.displayName?.trim() || initialName;
    for(const label of page.querySelectorAll('[data-account-name],[data-account-settings-name]')) label.textContent=name;
    for(const label of page.querySelectorAll('[data-account-initials]')) label.textContent=accountInitials(name);
    accountTags(page.querySelector('[data-account-settings-markets]'),(record?.markets ?? []).map(value=>markets[value] || value));
  }
  function openEditor(trigger, picture=false) {
    if(editor.open)return;
    editTrigger=trigger;
    editor.showModal();
    const focus=picture ? avatarForm.querySelector('.fu-browse-btn') || editor.querySelector('[data-account-edit-close]') :
      savedProfile ? details.elements.displayName : editor.querySelector('#account-edit-title');
    focus.focus();
    animateAccountEntry([editor],{distance:5});
  }
  function selectSection() {
    const hash=location.hash.slice(1);
    const id=sections.some(([key])=>key===hash)?hash:'account';
    for(const button of page.querySelectorAll('[data-pref-tab]')) button.setAttribute('aria-pressed',String(button.dataset.prefTab===id));
    for(const item of page.querySelectorAll('[data-preference]')) item.hidden=item.dataset.preference!==id;
    mobileNav.value=id;
    if(hash==='account-edit') openEditor(page.querySelector('[data-edit-profile]'));
  }
  function navigateSection(key) {
    history.replaceState(history.state,'','#'+key);selectSection();
  }
  for(const button of page.querySelectorAll('[data-pref-tab]')) button.onclick=()=>navigateSection(button.dataset.prefTab);
  mobileNav.onchange=()=>navigateSection(mobileNav.value);
  page.querySelector('[data-edit-profile]').onclick=event=>openEditor(event.currentTarget);
  page.querySelector('[data-edit-picture]').onclick=event=>openEditor(event.currentTarget,true);
  editor.querySelector('[data-account-edit-close]').onclick=()=>editor.close();
  editor.addEventListener('close',()=>{
    if(location.hash==='#account-edit') history.replaceState(history.state,'','#account');
    fillDetails(savedProfile);
    avatarUpload.clear();
    avatarForm.querySelector('[data-avatar-save-status]').textContent='';
    details.querySelector('[role=status]').textContent='';
    if(editTrigger?.isConnected) editTrigger.focus({preventScroll:true});
  });
  details.addEventListener('input',paintDraft);
  paintSaved(null);
  fillDetails(null);
  bindAccountSignOut(page);
  selectSection();
  animateAccountEntry(page.querySelectorAll('.account-center-rail, .account-settings-panels'));
  bindMetaTrader(page,request);
  bindClubPresenceSetting(page,request);
  window.addEventListener('hashchange',selectSection,{signal});
  const botSwitch=page.querySelector('[data-bot-pop]'),botStatus=page.querySelector('[data-bot-pop-status]');
  const paintBot=on=>{botSwitch.classList.toggle('on',on);botSwitch.setAttribute('aria-pressed',String(on));};
  paintBot(localPop());
  botSwitch.onclick=async()=>{
    const next=!botSwitch.classList.contains('on');paintBot(next);botSwitch.disabled=true;botStatus.textContent='';
    try{await savePop(request,next);botStatus.textContent=next?'Ledger will pop in and out.':'Ledger stays on screen and still.';}
    catch(e){paintBot(!next);botStatus.textContent=e.message;}
    finally{botSwitch.disabled=false;}
  };
  const portfolioForm=page.querySelector('[data-portfolio-settings]');
  const portfolioStatus=portfolioForm.querySelector('[role=status]');
  const setPortfolio=portfolio=>{
    fillPortfolioVisibility(portfolioForm,portfolio);
    page.querySelector('[data-own-portfolio]').href=portfolio?.slug?portfolioPath(portfolio.slug):'/portfolio';
    portfolioForm.querySelector('button').disabled=false;
  };
  void request('/api/workspace?page=portfolio','GET').then(({portfolio})=>setPortfolio(portfolio))
    .catch(error=>{portfolioStatus.textContent=error.message;});
  portfolioForm.onsubmit=event=>submit(event,portfolioStatus,async()=>{
    const {portfolio}=await request('/api/workspace?page=portfolio','POST',{action:'visibility',...readPortfolioVisibility(formValues(portfolioForm))});
    setPortfolio(portfolio);
    return 'Portfolio settings saved.';
  });
  bindClockSettings(page,request);
  bindHapticSettings(page,signal);
  bindSoundSettings(page,signal);
  const themeToggle=page.querySelector('[data-change-theme]');
  const showTheme=()=>{
    const dark=document.documentElement.classList.contains('dark');
    page.querySelector('[data-settings-theme]').textContent=dark?'Dark mode':'Light mode';
    themeToggle.textContent=dark?'Switch to light':'Switch to dark';
  };
  const themeObserver=new MutationObserver(showTheme);
  themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['class']});
  addEventListener('pagehide',()=>themeObserver.disconnect(),{once:true,signal});
  signal?.addEventListener('abort',()=>themeObserver.disconnect(),{once:true});
  showTheme();
  themeToggle.onclick=togglePageTheme;
  const consent=page.querySelector('[data-report-consent]'),message=page.querySelector('[data-consent-status]');
  void request('/api/reports/preferences','GET').then(prefs=>{
    consent.checked=prefs.enabled;consent.disabled=false;
    consent.onchange=async()=>{consent.disabled=true;try{await request('/api/reports/preferences','PUT',{enabled:consent.checked});message.textContent='Preference saved.';}catch(e){consent.checked=!consent.checked;message.textContent=e.message;}finally{consent.disabled=false;}};
  }).catch(e=>{message.textContent=e.message;});
  const mfaState=page.querySelector('[data-mfa-state]'),mfaOn=page.querySelector('[data-mfa-on]'),mfaOff=page.querySelector('[data-mfa-off]');
  const showMfa=async()=>{
    try{
      const state=await twoStepStatus();
      if(!state.available){mfaState.textContent='Two-step sign-in is not switched on for this server yet.';mfaOn.hidden=mfaOff.hidden=true;return;}
      mfaState.textContent=state.enabled?'Two-step sign-in is on. Recovery codes left: '+state.recoveryLeft+'.':'Two-step sign-in is off.';
      mfaOn.hidden=state.enabled;mfaOff.hidden=!state.enabled;
    }catch{mfaState.textContent='Could not load this setting. Try again.';}
  };
  void showMfa();
  mfaOn.onclick=async()=>{try{if(await enrolTotp())await showMfa();}catch(error){mfaState.textContent=error.message;}};
  mfaOff.onclick=async()=>{try{if(await removeTotp())await showMfa();}catch(error){mfaState.textContent=error.message;}};
  bindAccountDevices(page,request);
  bindPasskeys(page);
  const dataStatus=page.querySelector('[data-data-status]');
  page.querySelector('[data-export-data]').onclick=async event=>{
    const button=event.currentTarget;if(button.getAttribute('aria-disabled')==='true')return;
    button.setAttribute('aria-disabled','true');button.classList.add('is-loading');dataStatus.textContent='';
    try{
      await downloadBackup(request,downloadFile);
      dataStatus.textContent='Download requested. Check your browser’s downloads.';
    }catch(error){dataStatus.textContent=error.message;}
    finally{button.removeAttribute('aria-disabled');button.classList.remove('is-loading');}
  };
  page.querySelector('[data-clear-trades]').onclick=()=>{
    const phrase='DELETE MY TRADES',dialog=document.createElement('dialog');
    dialog.className='n-out dash-dialog';dialog.setAttribute('aria-label','Clear trade history');
    dialog.innerHTML='<h2>Clear your trade history?</h2><p>This permanently removes all your trades and their journal notes, and disconnects MetaTrader live sync. It cannot be undone.</p><ol><li>Download a ZIP backup with trade screenshots first.</li><li>Type <strong>'+phrase+'</strong> below.</li></ol><form class="ws-form"><button class="btn btn-secondary" type="button" data-backup>Download my data</button><label>Confirmation<input name="confirm" autocomplete="off" required></label><p role="status"></p><div class="ws-actions"><button class="btn btn-secondary" type="button" data-cancel>Cancel</button><button class="btn btn-danger" type="submit" disabled>Clear trade history</button></div></form>';
    const form=dialog.querySelector('form'),status=dialog.querySelector('[role=status]'),go=form.querySelector('[type=submit]'),backup=form.querySelector('[data-backup]');
    let saved=false;
    const sync=()=>{go.disabled=!(saved&&form.elements.confirm.value.trim()===phrase);};
    form.elements.confirm.addEventListener('input',sync);
    backup.onclick=async()=>{
      backup.disabled=true;status.textContent='Preparing your ZIP backup…';
      try{
        await downloadBackup(request,downloadFile);
        saved=true;status.textContent='Backup download requested. Check your downloads before clearing.';sync();
      }catch(error){status.textContent=error.message;}
      finally{backup.disabled=false;}
    };
    dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>dialog.remove());
    form.onsubmit=async event=>{
      event.preventDefault();if(!saved||go.disabled)return;go.disabled=true;
      try{await request('/api/account/clear-trades','POST',{confirm:form.elements.confirm.value.trim()});dialog.close();dataStatus.textContent='Your trade history was cleared. You can import again.';}
      catch(error){status.textContent=error.message;sync();}
    };
    page.append(dialog);dialog.showModal();
  };
  page.querySelector('[data-delete-account]').onclick=()=>{
    const dialog=document.createElement('dialog');
    dialog.className='n-out dash-dialog';dialog.setAttribute('aria-label','Delete account');
    dialog.innerHTML='<h2>Delete your account?</h2><p>This permanently removes your journal, settings, portfolio and community activity. It cannot be undone. Download your data first if you want a copy.</p><form class="ws-form"><label>Type DELETE to confirm<input name="confirm" placeholder="DELETE" autocomplete="off" required pattern="DELETE" data-required-message="Type DELETE to confirm"></label><p role="status"></p><div class="form-actions"><button type="button" class="btn btn-secondary" data-cancel>Cancel</button><button type="submit" class="btn btn-danger">Delete my account</button></div></form>';
    const form=dialog.querySelector('form'),status=dialog.querySelector('[role=status]');
    dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>dialog.remove());
    form.onsubmit=async event=>{
      event.preventDefault();
      const submitButton=form.querySelector('[type=submit]');submitButton.setAttribute('aria-disabled','true');submitButton.classList.add('is-loading');
      try{await request('/api/account','DELETE',{confirm:form.elements.confirm.value});clearVisitTheme();location.assign('/');}
      catch(error){status.textContent=error.message;submitButton.removeAttribute('aria-disabled');submitButton.classList.remove('is-loading');}
    };
    page.append(dialog);dialog.showModal();
  };
  const avatarInput=avatarForm.elements.picture;
  const avatarLabel=avatarInput.closest('label');
  const avatarPreview=editor.querySelector('[data-account-preview-image]');
  const identityPhoto=page.querySelector('.account-settings-identity [data-account-photo]');
  let currentPhoto=typeof photoUrl==='string'&&/^(https:\/\/|data:image\/jpeg;base64,)/i.test(photoUrl) ? photoUrl : '';
  let previewUrl='', selectedAvatar;
  function paintPhoto(image,url) {
    image.hidden=true;
    if(!url){image.removeAttribute('src');return;}
    image.src=url;
    if(image.complete&&image.naturalWidth)image.hidden=false;
  }
  for(const image of [identityPhoto,avatarPreview]){
    image.addEventListener('load',()=>{image.hidden=!image.naturalWidth;});
    image.addEventListener('error',()=>{image.hidden=true;});
    paintPhoto(image,currentPhoto);
  }
  const showPhoto=url=>paintPhoto(avatarPreview,url);
  function clearPreviewPhoto() {
    if(previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl='';
    showPhoto(currentPhoto);
  }
  const avatarUpload=createFileUpload({input:avatarInput,label:'Profile picture',accept:'image/jpeg,image/png,image/webp',maxSize:12*1024*1024,maxFiles:1,onFilesChange:files=>{
    clearPreviewPhoto();
    selectedAvatar=files[0];
    if(files[0]) { previewUrl=URL.createObjectURL(files[0]);showPhoto(previewUrl); }
  }});
  editor.addEventListener('close',clearPreviewPhoto);
  window.addEventListener('pagehide',clearPreviewPhoto,{once:true,signal});
  signal?.addEventListener('abort',clearPreviewPhoto,{once:true});
  avatarLabel.before(avatarUpload.root);
  avatarLabel.remove();
  const avatarStatus=avatarForm.querySelector('[data-avatar-save-status]');
  async function saveAvatar(remove){
    const file=selectedAvatar;
    if(!remove&&!file){avatarStatus.textContent='Choose a picture first.';return;}
    if(navigator.onLine === false) {
      avatarStatus.textContent=remove?'You’re offline. Reconnect and try removing the picture again.':'You’re offline. Your picture is still selected. Reconnect and press Save picture again.';
      return;
    }
    avatarStatus.textContent=remove?'Removing picture…':'Saving picture…';
    if(!remove)avatarUpload.setFeedback({phase:'uploading',file,detail:'Saving your profile picture.'});
    const controls=[...avatarForm.querySelectorAll('button,input')];
    controls.forEach(control=>control.disabled=true);
    try{
      const {avatar}=await request('/api/profile-picture','PUT',{image:remove?null:await screenshotData(file)});
      currentPhoto=avatarUrl(avatar);
      for(const photo of page.querySelectorAll('[data-account-photo]:not([data-account-preview-image])'))paintPhoto(photo,currentPhoto);
      avatarUpload.clear();
      if(!remove)avatarUpload.setFeedback({phase:'uploaded',file,detail:'Profile picture saved.'});
      avatarStatus.textContent=remove?'Profile picture removed.':'Profile picture saved.';
    }catch(error){
      avatarStatus.textContent=!remove && (error?.reason==='offline' || error instanceof TypeError || error?.name==='TimeoutError')
        ? 'LedgerLine couldn’t confirm the upload. Your picture is still selected. Reconnect and press Save picture again.'
        : error.message || 'Could not save the profile picture.';
      if(!remove)avatarUpload.setFeedback({phase:'failed',file,title:'Picture not saved',detail:avatarStatus.textContent});
    }
    finally{controls.forEach(control=>control.disabled=false);}
  }
  avatarForm.onsubmit=event=>{event.preventDefault();void saveAvatar(false);};
  avatarForm.querySelector('[data-remove-avatar]').onclick=()=>saveAvatar(true);
  editorStatus.textContent='Loading your profile details…';
  try {
    savedProfile=await request('/api/onboarding','GET');
    paintSaved(savedProfile);
    fillDetails(savedProfile);
    details.querySelector('[type=submit]').disabled=false;
    editorStatus.textContent='';
  } catch(error) {
    editorStatus.textContent=error.message || 'Could not load your profile details.';
    throw error;
  }
  const rules=page.querySelector('[data-edit="rules"]');
  for(const field of rules.elements) {
    if(!field.name) continue;
    if(field.type==='checkbox') field.checked=savedProfile[field.name]?.includes(field.value) ?? false;
    else if(field.type==='radio') field.checked=field.value===(savedProfile[field.name] ?? 'manual');
    else field.value=savedProfile[field.name] ?? '';
  }
  details.onsubmit=event=>submit(event,details.querySelector('[role=status]'),async values=>{
    const data=new FormData(details);
    const payload={section:'account',displayName:values.displayName.trim(),markets:data.getAll('markets')};
    if(!payload.markets.length) throw new Error('Choose at least one market.');
    await request('/api/onboarding','PUT',payload);
    if (!signal?.aborted && page.isConnected) void playUiSound('success');
    savedProfile={...savedProfile,displayName:payload.displayName,markets:payload.markets};
    paintSaved(savedProfile);
    paintDraft();
    return 'Changes saved.';
  });
  rules.onsubmit=event=>submit(event,rules.querySelector('[role=status]'),async()=>{
    const data=new FormData(rules);
    const payload={section:'rules',hardRules:data.getAll('hardRules'),risk:Number(data.get('risk')),loss:Number(data.get('loss')),trades:Number(data.get('trades'))};
    await request('/api/onboarding','PUT',payload);
    if (!signal?.aborted && page.isConnected) void playUiSound('success');
    return 'Changes saved.';
  });
}
