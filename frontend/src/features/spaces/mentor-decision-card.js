import {node,button} from '../../pages/workspace-ui.js';
import {planPromptMascot} from '../billing/plan-prompt-mascot.js';
import '../billing/plan-prompt.css';
import '../../two-step-welcome-card.css';
import './mentor-decision-card.css';

function symbol(approved) {
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
 path.setAttribute('d',approved?'M4 12l5 5L20 6':'M12 8v5m0 3h.01M12 3 2 20h20L12 3Z');
 path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');
 path.setAttribute('stroke-width','2');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');
 svg.append(path);return svg;
}
function actionLink(label,href,primary=true) {
 const link=node('a',label,'btn '+(primary?'btn-primary':'btn-ghost'));link.href=href;
 link.dataset.buttonIcon=href==='/spaces'?'compass':href==='/mentor-verification?retry=1'?'edit':label.startsWith('Back')?'back':'next';
 return link;
}

export function mentorDecisionCard(decision,{popup=false,onRetry,onClose}={}) {
 const approved=decision.status==='approved', needsInfo=decision.status==='needs_info', onApplication=typeof onRetry==='function';
 const date=decision.retry_at?new Date(decision.retry_at):null;
 const cooling=!approved&&date?.getTime()>Date.now();
 const titleId='mentor-decision-'+(popup?'popup':'status');
 const article=node('article','','plan-prompt-paper mentor-decision-paper');
 article.dataset.ink=approved?'pine':needsInfo?'navy':'oxblood';
 const mast=node('header','','plan-prompt-mast');
 const brand=node('span','','plan-prompt-brand');
 brand.append(symbol(approved),'LedgerLine');
 mast.append(brand,node('span','Mentor verification','plan-prompt-meta'));
 const hero=node('div','','plan-prompt-hero'), intro=node('div');
 const kicker=node('p',approved?'Decision: approved':needsInfo?'Action needed':'Decision: declined','plan-prompt-meta');
 const title=node('h2',approved?'You’re verified to teach.':needsInfo?'More information needed':'Your application wasn’t approved.');
 title.id=titleId;title.tabIndex=-1;
 intro.append(kicker,title);hero.append(intro,planPromptMascot('mentor'));
 article.append(mast,hero);
 const detail=node('p',approved
  ?'Your verification is complete. Continue to Mentorship to check your plan and set up your space.'
  : needsInfo?'Your reviewer needs a few more details. Read their note and update your existing application.':cooling?'You’ve used both attempts. Your next application unlocks after the cooldown.'
  :'Review the note below, make the changes, and apply again.','plan-prompt-details');
 article.append(detail);
 if(!approved&&decision.reviewer_note) {
  const note=node('div','','plan-prompt-quote mentor-decision-note');
  note.append(node('strong','Message from the reviewer'),node('p',decision.reviewer_note));
  article.append(note);
 }
 if(cooling){
  const next=node('p',needsInfo?'You can update your application after ':'You can reapply after ','plan-prompt-note mentor-decision-next');
  const time=node('time',new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(date));
  time.dateTime=date.toISOString();next.append(time,'.');article.append(next);
 }
 const updateLabel=needsInfo?'Update application':'Reapply with changes';
 const actions=node('footer','','plan-prompt-actions mentor-decision-actions');
 if(popup){
  const dismiss=button('Not now',onClose);dismiss.className='btn btn-ghost';dismiss.dataset.buttonIcon='close';dismiss.autofocus=true;
  actions.append(dismiss);
 }
 if(approved)actions.append(actionLink('Continue to Mentorship','/mentorship'));
 else if(cooling) {
  if(!onApplication)actions.append(actionLink('View application','/mentor-verification'));
  else if(!popup)actions.append(actionLink('Back to Mentorship','/mentorship'));
 }else if(onApplication) {
  const retry=button(updateLabel,()=>{onClose?.();onRetry();});retry.className='btn btn-primary';retry.dataset.buttonIcon='edit';actions.append(retry);
 }else actions.append(actionLink(updateLabel,'/mentor-verification?retry=1'));
 if(!popup)actions.append(actionLink('Browse Spaces','/spaces',false));
 article.append(actions);
 return article;
}

export function openMentorDecision(decision,{signal,onRetry}={}) {
 if(signal?.aborted||document.querySelector('dialog[open]'))return false;
 const dialog=node('dialog','','plan-prompt two-step-welcome mentor-decision-dialog');
 dialog.setAttribute('aria-labelledby','mentor-decision-popup');
 const opener=document.activeElement;
 const close=()=>dialog.close();
 const article=mentorDecisionCard(decision,{popup:true,onRetry,onClose:close});
 for(const link of article.querySelectorAll('a'))link.addEventListener('click',close);
 dialog.append(article);
 dialog.addEventListener('click',e=>{if(e.target===dialog)close();});
 dialog.addEventListener('close',()=>{
  signal?.removeEventListener('abort',close);
  dialog.remove();
  if(!signal?.aborted&&opener?.isConnected&&document.activeElement===document.body)opener.focus({preventScroll:true});
 },{once:true});
 signal?.addEventListener('abort',close,{once:true});
 document.body.append(dialog);
 try {dialog.showModal();return true;} catch {
  signal?.removeEventListener('abort',close);dialog.remove();return false;
 }
}
