import {node,button} from './workspace-ui.js';
import { mountTourSpotlight, visibleSpotlightTarget } from './tour-spotlight.js';
import './dashboard-tour.css';

const steps=[
  {
    title:'Log your first trade',
    copy:'Record what you planned and which rules you followed. You can add the result when the trade closes.',
    target:'#overview [data-log-trade]',
  },
  {
    title:'Read your Trader Score',
    copy:'Trader Score reflects how consistently you follow your rules. It’s separate from whether a trade wins or loses.',
    target:'.dash-score-tile',
  },
  {
    title:'Review what you learned',
    copy:'Open your Journal to revisit your trades and spot habits worth repeating or changing.',
    target:'.dash-navigation a[href="/journal"]',
    alternate:'[data-nav-trigger], [data-dash-menu]',
  },
];

export function bindDashboardTour(page,request){
  const slot=page.querySelector('[data-dashboard-tour]');
  const log=page.querySelector(steps[0].target);
  if(!request||!slot||!log)return ()=>{};
  slot.dataset.claimingDashboardTour='';
  let dismissed=false,index=0,spotlight=null;
  const tour=node('section','','n-out dashboard-tour');
  tour.setAttribute('aria-labelledby','dashboard-tour-heading');
  const dismiss=(restore=false)=>{
    if(dismissed)return;
    dismissed=true;
    document.removeEventListener('visibilitychange',whenVisible);
    spotlight?.destroy();
    delete slot.dataset.claimingDashboardTour;
    slot.replaceChildren();
    if(restore)log.focus({preventScroll:true});
  };
  function render(moveFocus=false){
    const step=steps[index];
    const header=node('div','','dashboard-tour-top');
    const eyebrow=node('p','Dashboard tour','dashboard-tour-kicker');
    const progress=node('span',(index+1)+' of '+steps.length,'dashboard-tour-count');
    progress.setAttribute('aria-label','Step '+(index+1)+' of '+steps.length);
    header.append(eyebrow,progress);
    const heading=node('h2',step.title);
    heading.id='dashboard-tour-heading';heading.tabIndex=-1;
    const actions=node('div','','dashboard-tour-actions');
    const skip=button(index===steps.length-1?'Done':'Skip tour',()=>dismiss(true));
    skip.classList.add('dashboard-tour-skip');
    actions.append(skip);
    if(index>0){
      const back=button('Back',()=>{index--;render(true);});
      back.classList.add('btn-sm');actions.append(back);
    }
    if(index<steps.length-1){
      const next=button('Next',()=>{index++;render(true);});
      next.classList.add('btn-sm');actions.append(next);
    }
    if(index===0){
      const first=button('Log a trade',()=>{dismiss();log.click();});
      first.className='btn btn-primary btn-sm';actions.append(first);
    }
    if(index===steps.length-1){
      const journal=node('a','Open Journal','btn btn-primary btn-sm');
      journal.href='/journal';actions.append(journal);
    }
    tour.replaceChildren(header,heading,node('p',step.copy,'dashboard-tour-copy'),actions);
    spotlight?.step(()=>visibleSpotlightTarget(page,[step.target,step.alternate].filter(Boolean),log));
    if(moveFocus)heading.focus({preventScroll:true});
  }
  async function show(){
    if(dismissed||!slot.isConnected)return;
    try{
      const result=await request('/api/dashboard-tour','POST',{});
      if(!result?.show||dismissed||!slot.isConnected)return;
      // Claiming is account-wide. Never move focus or block the first real action.
      slot.append(tour);
      render();
      spotlight=mountTourSpotlight(tour,dismiss);
      spotlight.step(()=>log);
    }catch{/* Optional tour, never an error on the dashboard. */}
    finally { delete slot.dataset.claimingDashboardTour; }
  }
  function whenVisible(){
    if(document.hidden)return;
    document.removeEventListener('visibilitychange',whenVisible);
    void show();
  }
  if(document.hidden)document.addEventListener('visibilitychange',whenVisible);
  else void show();
  return dismiss;
}
