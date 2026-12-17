import { bindWorkspaceGuide } from './workspace-guide.js';
import { mountWorkspace, paintTradingShell, bindSocialPin } from './workspace-shell.js';
import { formatResetCountdown } from './workspace-ui.js';
import { button } from './workspace-ui.js';
import { showSkeleton, routeSkeleton } from '../skeleton.js';
import { revealLoadedContent } from '../microinteractions.js';
import { eventPageKey } from '../features/events/routes.js';

const pages = {
  'subscriptions': () => import('../features/billing/page.js').then(module => module.billing),
  'history': () => import('./workspace-analysis.js').then(module => module.history),
  'mistake': () => import('./workspace-analysis.js').then(module => module.mistake),
  'reports': () => import('../features/reports/index.js').then(module => module.reports),
  'sizing': () => import('./workspace-tools.js').then(module => module.sizing),
  'forecast': () => import('./workspace-tools.js').then(module => module.forecast),
  'plan': () => import('./workspace-community.js').then(module => module.plan),
  'coach': () => import('./coach-page.js').then(module => module.coach),
  'people': () => import('./community.js').then(module => module.people),
  'spaces': () => import('../features/spaces/index.js').then(module => module.spaces),
  'clubs': () => import('../features/clubs/index.js').then(module => module.clubs),
  'portfolio': () => import('./workspace-portfolio.js').then(module => module.portfolio),
  'calendar': () => import('./workspace-calendar.js').then(module => module.calendar),
  'mentor-verification': () => import('../features/spaces/application.js').then(module => module.application),
  'tickets': () => import('../features/tickets/user.js').then(module => module.ticketsPage),
  'rewards': () => import('../features/rewards/page.js').then(module => module.rewardsPage),
  'streak': () => import('../features/streak/page.js').then(module => module.streakHubPage),
  'messages': () => import('../features/chat/page.js').then(module => module.messagesPage),
  'notifications': () => import('../features/notifications/page.js').then(module => module.notificationsPage),
  'mentorship': () => import('../features/mentorship/page.js').then(module => module.mentorshipPage),
  'mentor/join': () => import('../features/mentorship/page.js').then(module => module.mentorJoinPage),
};

const pageKey = (path) => eventPageKey(path) ?? path.slice(1);
export function loadWorkspaceScreen(path) {
  const event = eventPageKey(path);
  return event ? import('../features/events/index.js').then(module => module.eventPages[event]) : pages[pageKey(path)]();
}

export function workspaceEndpoint(path, screen) {
  const mode = pageKey(path);
  if (screen.load) return null; // event pages load through their own function
  return screen.endpoint ?? '/api/workspace?' + new URLSearchParams({ page: mode });
}

export function beginWorkspaceRoute(landing, { path, request, uid, name, email, plan, photoUrl, signOut, signal, morph, prefetched, openWithinWorkspace, screen }) {
  const key=pageKey(path);
  const mode=screen.shell??key;
  const endpoint=workspaceEndpoint(path, screen);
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
  const loadingAt=performance.now();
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
      if (!morph && performance.now() - loadingAt >= 220) revealLoadedContent(content);
      await screen.bind(page,{data,request,save,reload,uid,viewer:{name,photoUrl},signal,morph,openWithinWorkspace});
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
      const historyOffline=mode==='history' && (error.reason==='offline' || !navigator.onLine);
      summary.textContent=historyOffline
        ? 'You’re offline, and no trade history was loaded on this page. Reconnect to view your trades.'
        : error.message || 'This page could not load. Try again.';
      status.replaceChildren(summary,button('Try again',()=>location.reload()));
    } finally {
      endLoading();
    }
  })();
  return { page, ready };
}

export async function renderWorkspace(landing, options) {
  const screen = await loadWorkspaceScreen(options.path);
  await beginWorkspaceRoute(landing, { ...options, screen }).ready;
}
