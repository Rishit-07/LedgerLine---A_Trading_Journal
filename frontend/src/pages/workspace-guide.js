import { workspaceGuides } from '../../../src/config/workspace-guides.js';
import { node, button } from './workspace-ui.js';
import { mountTourSpotlight, visibleSpotlightTarget } from './tour-spotlight.js';
import { workspaceGuideTargets } from './workspace-guide-targets.js';
import './workspace-guide.css';

export function bindWorkspaceGuide(page,path,request,signal) {
  if (!Object.hasOwn(workspaceGuides,path)||!request) return;
  const head=page.querySelector('main > :is(.workspace-heading,.streak-page-header,.ad-head)');
  if (!head) return;
  const guide=node('section','','n-out workspace-guide');
  guide.setAttribute('aria-labelledby','workspace-guide-title');
  guide.dataset.workspaceGuide=path;
  const [title,copy]=workspaceGuides[path];
  const intro=node('div','','workspace-guide-copy');
  const kicker=node('p','First visit','workspace-guide-kicker');
  const heading=node('h2',title);heading.id='workspace-guide-title';
  intro.append(kicker,heading,node('p',copy));
  const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
  icon.setAttribute('viewBox','0 0 24 24');
  icon.setAttribute('aria-hidden','true');
  const parts=document.createElementNS(icon.namespaceURI,'path');
  parts.setAttribute('d','M12 7v13m0-13C9 4 6 4 3 5v12c4-1 7 0 9 3 2-3 5-4 9-3V5c-3-1-6-1-9 2Z');
  icon.append(parts);
  const figure=node('span','','workspace-guide-icon');figure.append(icon);
  let spotlight;
  const dismiss=(restore)=>{
    const mainHeading=head.querySelector('h1');
    spotlight?.destroy();
    guide.remove();
    if(restore&&mainHeading){
      if(!mainHeading.hasAttribute('tabindex')) mainHeading.tabIndex=-1;
      mainHeading.focus({preventScroll:true});
    }
  };
  const finish=button('Got it',()=>dismiss(true));
  finish.classList.add('btn-sm','workspace-guide-dismiss');
  finish.setAttribute('aria-label','Dismiss this page guide');
  guide.append(figure,intro,finish);
  async function show(){
    if(document.hidden)return;
    document.removeEventListener('visibilitychange',show);
    if(!head.isConnected)return;
    try {
      const result=await request('/api/workspace-tour','POST',{page:path});
      if(result?.show===true&&head.isConnected){
        if(result.replay)kicker.textContent='Tour preview';
        head.after(guide);
        spotlight=mountTourSpotlight(guide,dismiss);
        spotlight.step(()=>visibleSpotlightTarget(page,workspaceGuideTargets[path]??[],head.querySelector('h1')??head));
      }
    } catch {/* Optional guidance never prevents the page from working. */}
  }
  if(document.hidden)document.addEventListener('visibilitychange',show,{signal});
  else void show();
}
