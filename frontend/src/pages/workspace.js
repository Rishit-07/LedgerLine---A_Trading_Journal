import { bindWorkspaceGuide } from './workspace-guide.js';
import {billing} from '../features/billing/page.js';
import { mountWorkspace, paintTradingShell, bindSocialPin } from './workspace-shell.js';
import { formatResetCountdown } from './workspace-ui.js';
import { history, mistake } from './workspace-analysis.js';
import { reports } from '../features/reports/index.js';
import { sizing, forecast } from './workspace-tools.js';
import { people } from './community.js';
import { spaces } from '../features/spaces/index.js';
import { clubs } from '../features/clubs/index.js';
import { plan } from './workspace-community.js';
import { coach } from './coach-page.js';
import { portfolio } from './workspace-portfolio.js';
import {application} from '../features/spaces/application.js';
import {rewardsPage} from '../features/rewards/page.js';
import {streakHubPage} from '../features/streak/page.js';
import {messagesPage} from '../features/chat/page.js';
import {ticketsPage} from '../features/tickets/user.js';
import {mentorshipPage,mentorJoinPage} from '../features/mentorship/page.js';
import {notificationsPage} from '../features/notifications/page.js';
import { calendar } from './workspace-calendar.js';
import { button } from './workspace-ui.js';
import { showSkeleton, routeSkeleton } from '../skeleton.js';
import { eventPages } from '../features/events/index.js';
import { eventPageKey } from '../features/events/routes.js';

const pages = { subscriptions:billing, history, mistake, reports, sizing, forecast, plan, coach, people, spaces, clubs, portfolio, calendar, "mentor-verification":application,tickets:ticketsPage,rewards:rewardsPage,streak:streakHubPage,messages:messagesPage,notifications:notificationsPage,mentorship:mentorshipPage,"mentor/join":mentorJoinPage,...eventPages };

const pageKey = (path) => eventPageKey(path) ?? path.slice(1);
export function workspaceEndpoint(path) {
  const mode = pageKey(path);
  if (pages[mode].load) return null; // event pages load through their own function
  return pages[mode].endpoint ?? '/api/workspace?' + new URLSearchParams({ page: mode });
}

export function beginWorkspaceRoute(landing, { path, request, uid, name, email, plan, photoUrl, signOut, signal, morph, prefetched, openWithinWorkspace }) {
  const key=pageKey(path);
  const screen=pages[key];
  const mode=screen.shell??key;
  const endpoint=workspaceEndpoint(path);
  const page=mountWorkspace(landing,{...screen,mode,name,email,plan,photoUrl,signOut,signal,morph});
  page.classList.toggle('learn-page',['coach','mistake','reports','sizing','forecast'].includes(mode));
  bindSocialPin(page,request,signal);
  const status=page.querySelector('[data-workspace-status]');
  const content=[];
  for(let sibling=status.nextElementSibling;sibling;sibling=sibling.nextElementSibling)content.push(sibling);
  const pendingActions=[...page.querySelectorAll('.workspace-heading button:not([inert])')];
  content.forEach((element)=>{element.hidden=true;});
  pendingActions.forEach((element)=>{element.inert=true;});
  page.dataset.workspacePending='';
  status.textContent='Loading ' + screen.title.toLowerCase() + '…';
  const hideSkeleton=showSkeleton(status,routeSkeleton(path,location.search,location.hash).layout);
  const endLoading=()=>{
    hideSkeleton();
    delete page.dataset.workspacePending;
  };
  const ready = (async () => {
    try {
      const roomId=screen.endpoint && location.pathname.split('/')[2];
      const reload=screen.load?()=>screen.load(request,path):()=>request(roomId?endpoint+'?'+new URLSearchParams({id:roomId}):endpoint,'GET');
      const save=(details)=>request(endpoint,'POST',details);
      const data=await (prefetched ?? reload());
      if (signal?.aborted) return;
      if (page.querySelector('[data-workspace-streak]')) {
        paintTradingShell(page, {}, data.account?.streak);
        void request('/api/dashboard','GET').then((dashboard)=>paintTradingShell(page,dashboard)).catch(()=>{});
      }
      // Several binders measure the mounted content. Remove its placeholder
      // before revealing it so both layouts cannot be painted at once.
      endLoading();
      status.textContent='';
      content.forEach((element)=>{element.hidden=false;});
      await screen.bind(page,{data,request,save,reload,uid,signal,morph,openWithinWorkspace});
      if (signal?.aborted) return;
      pendingActions.forEach((element)=>{element.inert=false;});
      bindWorkspaceGuide(page,path,request,signal);
      if(data.usage){const chip=document.createElement('p'),link=document.createElement('a');chip.className='usage-chip';
        const resetText = formatResetCountdown(data.usage.resetsAt);
        const periodText = resetText ? ` (${resetText})` : data.usage.window === '3 days' ? ' (resets every 3 days)' : ' this month';
        chip.textContent=`${data.usage.feature}${periodText}: ${data.usage.used} of ${data.usage.limit} used. `;
        if(data.usage.plan==='free'){link.href='/subscriptions?from=reports';link.textContent='Get more with Pro';chip.append(link);}
        status.after(chip);}
    } catch (error) {
      if (signal?.aborted) return;
      endLoading();
      content.forEach((element)=>{element.hidden=true;});
      pendingActions.forEach((element)=>{element.hidden=true;});
      status.classList.add('ws-load-error');
      const summary = document.createElement('span');
      summary.textContent=error.message || 'This page could not load. Try again.';
      status.replaceChildren(summary,button('Try again',()=>location.reload()));
    } finally {
      endLoading();
    }
  })();
  return { page, ready };
}

export async function renderWorkspace(landing, options) {
  await beginWorkspaceRoute(landing, options).ready;
}
