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
import { showSkeleton } from '../skeleton.js';

const pages = { subscriptions:billing, history, mistake, reports, sizing, forecast, plan, coach, people, spaces, clubs, portfolio, calendar, "mentor-verification":application,tickets:ticketsPage,rewards:rewardsPage,streak:streakHubPage,messages:messagesPage,notifications:notificationsPage,mentorship:mentorshipPage,"mentor/join":mentorJoinPage };

export function workspaceEndpoint(path) {
  const mode = path.slice(1);
  return pages[mode].endpoint ?? '/api/workspace?' + new URLSearchParams({ page: mode });
}

export function beginWorkspaceRoute(landing, { path, request, uid, name, email, plan, photoUrl, signOut, signal, morph, prefetched, openWithinWorkspace }) {
  const mode=path.slice(1);
  const screen=pages[mode];
  const endpoint=workspaceEndpoint(path);
  const page=mountWorkspace(landing,{...screen,mode,name,email,plan,photoUrl,signOut,signal,morph});
  page.classList.toggle('learn-page',['coach','mistake','reports','sizing','forecast'].includes(mode));
  bindSocialPin(page,request,signal);
  const status=page.querySelector('[data-workspace-status]');
  const content=[...page.querySelector('.workspace-content').children].slice(3);
  content.forEach((element)=>{element.hidden=true;});
  status.textContent='Loading your workspace…';
  const hideSkeleton=showSkeleton(status,['people','clubs','spaces','tickets','notifications','mentorship','mentor/join'].includes(mode)?'list':'cards');
  const ready = (async () => {
    try {
      const roomId=screen.endpoint && location.pathname.split('/')[2];
      const reload=()=>request(roomId?endpoint+'?'+new URLSearchParams({id:roomId}):endpoint,'GET');
      const save=(details)=>request(endpoint,'POST',details);
      const data=await (prefetched ?? reload());
      if (signal?.aborted) return;
      if (page.querySelector('[data-workspace-streak]')) {
        paintTradingShell(page, {}, data.account?.streak);
        void request('/api/dashboard','GET').then((dashboard)=>paintTradingShell(page,dashboard)).catch(()=>{});
      }
      content.forEach((element)=>{if(element.tagName!=='DIALOG')element.hidden=false;else element.removeAttribute('hidden');});
      await screen.bind(page,{data,request,save,reload,uid,signal,morph,openWithinWorkspace});
      if (signal?.aborted) return;
      hideSkeleton();
      status.textContent='';
      bindWorkspaceGuide(page,path,request,signal);
      if(data.usage){const chip=document.createElement('p'),link=document.createElement('a');chip.className='usage-chip';
        const resetText = formatResetCountdown(data.usage.resetsAt);
        const periodText = resetText ? ` (${resetText})` : data.usage.window === '3 days' ? ' (resets every 3 days)' : ' this month';
        chip.textContent=`${data.usage.feature}${periodText}: ${data.usage.used} of ${data.usage.limit} used. `;
        if(data.usage.plan==='free'){link.href='/subscriptions?from=reports';link.textContent='Get more with Pro';chip.append(link);}
        status.after(chip);}
    } catch (error) {
      if (signal?.aborted) return;
      hideSkeleton();
      content.forEach((element)=>{element.hidden=true;});
      status.textContent=error.message;
      status.append(' ',button('Try again',()=>location.reload()));
    }
  })();
  return { page, ready };
}

export async function renderWorkspace(landing, options) {
  await beginWorkspaceRoute(landing, options).ready;
}
