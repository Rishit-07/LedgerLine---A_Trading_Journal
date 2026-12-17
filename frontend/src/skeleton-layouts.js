// Shared, dependency-free geometry for the pre-bundle HTML and mounted loaders.
// These are fixed application strings, never data or editable content.
import { adminPages, appPages } from './routes.js';

export function createSkeletonMarkup() {
  const span = className => '<span class="' + className + '"></span>';
  const div = (className, ...children) => '<div class="' + className + '">' + children.join('') + '</div>';
  const repeat = (length, build) => Array.from({ length }, (_, i) => build(i));
  const line = (size = '') => span('skel-line' + (size ? ' skel-line--' + size : ''));
  const block = (size = '') => span('skel-block' + (size ? ' skel-block--' + size : ''));
  const button = () => span('skel skel-pill');
  const circle = (size = '') => span('skel-circle' + (size ? ' skel-circle--' + size : ''));
  const stack = (...items) => div('skel-stack', ...items);
  const panel = (semantic, ...items) => div('skel-panel skel-' + semantic, ...items);
  const split = (ratio, ...items) => div('skel-split skel-split--' + ratio, ...items);
  const tabs = (n = 3) => div('skel-tabs', ...repeat(n,button));
  const search = () => div('skel-search', block('control'),button());
  const field = (type = 'input') => div('skel-field', line('short'),block(type));
  const fields = (n = 2) => div('skel-fields',...repeat(n,() => field()));
  const notice = () => div('skel-notice',line('short'),line('mid'));
  const title = () => line('title');
  const heading = () => div('skel-page-heading',title(),line('mid'));
  const row = (avatar = false) => div('skel-row',avatar ? circle() : '',stack(line('mid'),line('short')));
  const rows = (n=3, avatar=false) => repeat(n,() => row(avatar));
  const entries = (n=3, avatar=false) => div('skel-rows',...rows(n,avatar));
  const metric = () => div('skel-metric',line('mid'),line('value'),line('short'));
  const metrics = (n=4) => div('skel-metrics skel-metrics--'+n,...repeat(n,metric));
  const lineChart = () => div('skel-chart',...repeat(4,()=>span('skel-chart-rule')));
  const bars = (n=4) => div('skel-bars',...repeat(n,()=>stack(line('short'),line('mid'))));
  const chart = () => panel('chart-panel',title(),line('mid'),lineChart());
  const calendar = (n=35) => panel('calendar-panel',div('skel-toolbar',title(),tabs(2)),
    div('skel-weekdays',...repeat(7,()=>line('short'))),
    div('skel-calendar',...repeat(n,()=>span('skel'))));
  const table = (n=5) => div('skel-table',...repeat(n,()=>div('skel-table-row',line('mid'),line(),line(),line('short'))));
  const historyTable = () => div('skel-table skel-history-table',...repeat(6,()=>div('skel-table-row',
    line('mid'),stack(line('mid'),line('short')),line('mid'),line('short'),line('short'),button())));
  const tiles = (n=4) => div('skel-tiles',...repeat(n,()=>stack(block('tile'),line('mid'))));
  const bubble = (i) => div('skel-bubble' + (i%2 ? ' skel-bubble--out' : ''),line('mid'),i%2 ? '' : line('short'));
  const inboxList = () => panel('message-list',title(),search(),tabs(4),entries(5,true));
  const messageThread = () => panel('message-thread',row(true),div('skel-message-body',...repeat(4,bubble)),div('skel-compose',block('control'),circle('button')));
  const form = (...items) => panel('form',title(),line('mid'),...items,button());
  const paymentRow = (receipt = false) => div('skel-payment-row',
    div('skel-payment-identity',line('mid'),line('short')),
    div('skel-payment-amount',line('short'),span('skel skel-payment-status')),
    receipt ? div('skel-receipt-actions',button(),button()) : '');

  const layouts = {
    default: () => panel('fallback',title(),line('mid'),line(),line('short')),
    auth: () => panel('auth-form',title(),line('mid'),button(),field(),field(),button()),
    onboarding: () => panel('auth-form',tabs(3),title(),line('mid'),fields(),field('textarea'),button()),
    article: () => panel('article-copy',title(),line('mid'),line(),line(),line('mid'),title(),line(),line('short')),
    about: () => div('skel-stack',panel('about-intro',title(),line('mid'),line('short'),tabs(2)),split('even',panel('about-story',title(),line(),line('mid')),panel('about-visual',block('feature')))),
    support: () => div('skel-stack',search(),split('even',panel('help-topics',title(),entries(4)),form(field(),field(),field('textarea')))),
    publicPortfolio: () => div('skel-stack',panel('profile-cover',block('cover'),row(true)),metrics(3),panel('profile-stats',title(),bars())),
    sharedStreak: () => panel('shared-streak',row(true),metrics(3),div('skel-heatmap',...repeat(28,()=>span('skel')))),
    invite: () => panel('auth-form',circle(),title(),line('mid'),line('short'),button()),
    dashboard: () => div('skel-stack',panel('dashboard-hero',split('wide-left',stack(title(),line('mid'),tabs(2)),metrics(2))),metrics(4),split('wide-left',calendar(),panel('dashboard-trades',title(),entries(4)))),
    forecast: () => div('skel-stack',notice(),metrics(5),
      split('even skel-forecast-main',
        panel('forecast-form',title(),line('mid'),field('textarea'),fields(3),field('slider'),field(),button()),
        panel('forecast-open',title(),entries(3))),
      split('even skel-forecast-ledger',panel('forecast-resolved',title(),entries(3)),panel('forecast-calibration',title(),line('mid'),bars()))),
    history: () => div('skel-stack',panel('trade-filters',search()),metrics(4),
      split('wide-left',chart(),panel('history-setups',title(),line('mid'),bars())),
      split('even',panel('history-outcomes',title(),div('skel-donut',circle('ring'),entries(3))),
        panel('history-activity',title(),div('skel-heatmap',...repeat(28,()=>span('skel'))))),
      panel('history-trades',div('skel-toolbar',title(),button()),historyTable())),
    calendar: () => div('skel-stack',metrics(4),split('wide-left',stack(calendar(),panel('calendar-events',title(),tabs(2),entries(3))),
      stack(panel('calendar-agenda',title(),entries(4)),panel('calendar-news',title(),tabs(),entries(3))))),
    coach: () => div('skel-split skel-split--wide-right skel-coach',
      panel('coach-threads',button(),entries(4)),panel('coach-conversation',row(true),
        div('skel-coach-body',bubble(0),bubble(1),bubble(2)),div('skel-compose',circle('button'),block('control'),circle('button')))),
    messages: () => div('skel-split skel-split--wide-right skel-messages',inboxList(),messageThread()),
    messageThread: () => div('skel-split skel-split--wide-right skel-messages skel-messages--thread',inboxList(),messageThread()),
    messagePane: messageThread,
    calendarDay: () => div('skel-stack',line('value'),line('mid'),entries(3)),
    notifications: () => div('skel-stack',tabs(),split('wide-left',panel('inbox',div('skel-toolbar',title(),button()),search(),entries(5,true)),panel('notification-types',title(),entries(4,true)))),
    journal: () => div('skel-stack',tabs(2),split('wide-left',form(fields(3),fields(2),field('textarea'),fields(2)),stack(panel('journal-plan',title(),entries(3)),panel('journal-rest',title(),field(),button())))),
    journalReview: () => div('skel-stack',tabs(2),metrics(3),panel('journal-trade-log',div('skel-toolbar',title(),tabs(2)),table()),split('even',panel('journal-review',title(),fields(),field('textarea')),panel('journal-breakdown',title(),bars()))),
    plan: () => split('wide-left',stack(tabs(4),panel('plan-form',title(),line('mid'),div('skel-bias',...repeat(3,()=>stack(line('mid'),line('short')))),tabs(),field('textarea'),button())),
      stack(panel('plan-outline',title(),entries(3)),panel('plan-history',title(),entries(3)))),
    sizing: () => div('skel-stack',notice(),tabs(2),split('wide-left',form(fields(),fields(3),field('textarea')),panel('sizing-sequence',title(),metrics(2),table(4)))),
    mistake: () => div('skel-stack',metrics(4),split('even',panel('mistake-groups',title(),line('mid'),entries(5)),stack(panel('habit',title(),line('mid'),bars(3)),form(fields(),field('textarea'))))),
    reports: () => div('skel-stack',div('skel-toolbar',tabs(3),button()),metrics(4),split('even',chart(),panel('report-analysis',title(),entries(4))),panel('report-summary',title(),line(),line('mid'),button())),
    billing: () => div('skel-stack',panel('current-plan',div('skel-toolbar',stack(title(),line('short')),button()),line('mid')),
      tabs(3),div('skel-price-cards',...repeat(3,()=>panel('price',title(),line('value'),entries(3),button()))),
      panel('billing-receipts',title(),table(3))),
    billingPayments: () => panel('billing-payments',
      div('skel-payment-topbar',div('skel-payment-summary',line('short'),line('short')),tabs(3)),
      div('skel-payment-history',title(),div('skel-payment-rows',paymentRow(true),paymentRow())),
      div('skel-billing-details',title(),div('skel-billing-form',field(),field(),field(),line('mid'),button())),
      div('skel-billing-details',title(),line('mid')),
      div('skel-payment-footer',line('mid'))),
    profile: () => div('skel-stack',panel('profile-cover',block('cover'),row(true),tabs(2)),metrics(3),
      split('even',panel('profile-stats',title(),bars()),panel('profile-friends',title(),entries(4,true)))),
    portfolio: () => div('skel-stack',notice(),split('even',stack(panel('portfolio-editor',title(),tabs(3),entries(3)),form(fields())),panel('portfolio-preview',title(),block('feature'),tabs(2)))),
    settings: () => div('skel-stack',tabs(4),split('wide-right',panel('settings-menu',entries(5)),stack(panel('settings-account',title(),row(true),fields()),form(fields(),field())))),
    people: () => div('skel-stack',panel('people-hero',title(),line('mid'),search()),tabs(3),div('skel-people-grid',...repeat(4,()=>panel('person-card',row(true),line('mid'),button())))),
    clubs: () => div('skel-stack',panel('clubs-hero',title(),line('mid'),tabs(2)),tabs(3),
      split('wide-left',stack(panel('club-post-editor',field('textarea'),tabs(2)),...repeat(2,()=>panel('club-post',row(true),line(),line('mid'),tabs(2)))),panel('club-sidebar',title(),entries(4,true)))),
    events: () => div('skel-stack',tabs(4),split('wide-left',stack(...repeat(3,()=>panel('event-row',row(true),line(),line('mid')))),panel('event-globe',block('feature')))),
    eventForm: () => form(block('cover'),fields(),field('textarea'),field()),
    spaces: () => div('skel-stack',panel('spaces-hero',title(),line('mid'),tabs(2)),div('skel-people-grid',...repeat(3,()=>panel('space-card',block('cover'),row(true),button())))),
    mentorship: () => div('skel-stack',panel('mentor-hero',title(),line('mid'),tabs(2)),split('wide-left',panel('mentor-list',title(),search(),entries(4,true)),panel('mentor-resources',title(),entries(4)))),
    mentorJoin: () => form(row(true),notice(),field(),field()),
    mentorVerification: () => form(tabs(3),row(true),fields(),field('textarea'),block('dropzone')),
    tickets: () => panel('ticket-list',div('skel-toolbar',title(),button()),tabs(3),table()),
    badges: () => div('skel-stack',panel('badge-progress',title(),line('mid'),metrics(3)),tabs(4),panel('badge-shelf',title(),tiles(8))),
    rewards: () => div('skel-stack',panel('reward-hero',title(),line('mid'),block('control')),panel('reward-catalog',title(),tiles(4))),
    streak: () => div('skel-stack',panel('streak-hero',title(),metrics(3),div('skel-weekdays',...repeat(7,()=>circle('button')))),split('even',panel('streak-quests',title(),entries(4)),panel('streak-calendar',title(),div('skel-heatmap',...repeat(28,()=>span('skel')))))),
    adminHome: () => div('skel-stack',metrics(4),split('even',panel('admin-attention',title(),entries(4)),panel('admin-recent',title(),table(4)))),
    adminUsers: () => panel('admin-users',search(),tabs(3),table(6)),
    adminMentors: () => panel('admin-mentors',tabs(3),entries(5,true)),
    adminTickets: () => panel('admin-tickets',tabs(3),search(),table(5)),
    adminChat: () => panel('admin-chat',tabs(2),entries(5)),
    adminEvents: () => panel('admin-events',tabs(3),entries(4)),
    adminBilling: () => div('skel-stack',metrics(3),panel('admin-billing',search(),tabs(3),table(5))),
    adminNewsletter: () => div('skel-stack',metrics(3),split('even',form(field(),field('textarea')),panel('admin-newsletter-history',title(),table(4)))),
    adminAudit: () => panel('admin-audit',tabs(4),table(7)),
    adminAnalytics: () => div('skel-stack',metrics(4),split('even',chart(),panel('admin-top-pages',title(),table(5)))),
    adminProfile: () => panel('admin-profile',row(true),fields(),button()),
    adminSettings: () => div('skel-stack',panel('admin-access',title(),entries(3)),panel('admin-devices',title(),entries(4,true))),
  };

  return { layouts, heading };
}

const routeOverrides = {
  '/mentor/join':'mentorJoin','/mentor-verification':'mentorVerification','/subscriptions':'billing',
  '/admin':'adminHome','/admin/users':'adminUsers','/admin/mentors':'adminMentors','/admin/tickets':'adminTickets',
  '/admin/chat':'adminChat','/admin/events':'adminEvents','/admin/billing':'adminBilling','/admin/newsletter':'adminNewsletter','/admin/audit':'adminAudit',
  '/admin/analytics':'adminAnalytics','/admin/profile':'adminProfile','/admin/settings':'adminSettings',
  '/billing':'billing','/settings/billing':'billing','/replay':'history','/ai-reports':'reports',
  '/streak/share':'sharedStreak','/streak/invite':'invite','/about':'about','/support':'support',
  '/auth':'auth','/onboarding':'onboarding','/privacy':'article','/terms':'article','/cookies':'article','/legal':'article',
  '/events':'events','/events/mine':'events','/events/new':'eventForm','/e/*':'events','/p/*':'publicPortfolio','/newsletter/*':'article','/clubs/*':'clubs','/spaces/*':'spaces','/community/*':'clubs',
};

const appTitles = {...appPages,...adminPages};
export const routeLayouts = Object.freeze(Object.fromEntries([
  ...Object.entries(appTitles).map(([path,label])=>[path,{kind:'app',layout:routeOverrides[path]??path.slice(1),label}]),
  ...Object.entries(routeOverrides).filter(([path])=>!Object.hasOwn(appTitles,path)).map(([path,layout])=>[
    path,{kind:['auth','onboarding','invite'].includes(layout)?'auth':[
      'article','about','support','publicPortfolio','sharedStreak'].includes(layout)?'article':'app',layout,label:{
      billing:'Subscriptions',history:'Trade history',reports:'AI reports',sharedStreak:'Shared streak',invite:'Invitation',
      about:'About',support:'Help center',auth:'Sign in',onboarding:'Setup',article:'Page',publicPortfolio:'Portfolio',
      clubs:'Clubs',spaces:'Mentor spaces',events:'Events',eventForm:'Create event',
    }[layout]??'Ledgerline'}]),
]));

// Also serialized by Vite for the inline, first-paint path. Keep self-contained.
export function pickRouteSkeleton(routes, pathname, search = '', hash = '') {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return {kind:'landing',layout:'default',label:'Ledgerline'};
  const prefix = path.split('/')[1];
  const route = (Object.hasOwn(routes,path) && routes[path]) ||
    (prefix && path.includes('/',1) && Object.hasOwn(routes,'/'+prefix+'/*') && routes['/'+prefix+'/*']);
  if (!route) return {kind:'article',layout:'default',label:'Page'};
  if (route.layout === 'billing' && hash === '#invoices') return {...route,layout:'billingPayments'};
  const params = new URLSearchParams(search);
  if (route.layout === 'messages' && params.get('chat')) return {...route,layout:'messageThread'};
  if (route.layout === 'journal' && (hash === '#review' || (params.has('tradeId') && hash !== '#log'))) {
    return {...route,layout:'journalReview'};
  }
  return route;
}

export const routeSkeleton = (pathname, search, hash) => pickRouteSkeleton(routeLayouts,pathname,search,hash);
const model = createSkeletonMarkup();
export const skeletonLayoutNames = Object.freeze(Object.keys(model.layouts));
export const skeletonHeading = model.heading;
export const renderSkeletonLayout = kind => (Object.hasOwn(model.layouts,kind) ? model.layouts[kind] : model.layouts.default)();

// Inline the model and lookup once. Generate only the requested skeleton, rather
// than shipping the fully rendered markup for every route on every page.
export function startupSkeletonModel() {
  return 'var pickRouteSkeleton = '+pickRouteSkeleton.toString()+';\n' +
    'var createSkeletonMarkup = '+createSkeletonMarkup.toString()+';\n' +
    'var skeletonRouteMap = '+JSON.stringify(routeLayouts)+';\n';
}
