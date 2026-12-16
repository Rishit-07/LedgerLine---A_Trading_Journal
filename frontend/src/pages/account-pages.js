import { openPortfolioShare } from './portfolio-share-card.js';
import { portfolioPath } from './portfolio-preferences.js';
import { communityAvatar, paintAvatarPhoto } from './profile-picture.js';
import { node, stat, signedR, rate, formatDate, markets } from './workspace-ui.js';
import { accountAction, accountInitials, accountTags, animateAccountEntry, bindAccountSignOut } from './account-ui.js';
import './account-pages.css';
import './portfolio-preview.css';

const thresholds = [7, 14, 30, 60, 100];
const catalog = thresholds.map(days => ({ key: 'streak-' + days, title: days + '-day streak', target: days, mark: String(days) }));
catalog.push({key:'process-cup', title:'Process Cup', target:30, mark:'Cup'});

function medal(item, earned) {
  const tile = node('span', item.mark, 'account-medal' + (earned ? ' earned' : ''));
  tile.setAttribute('aria-hidden','true');
  tile.classList.toggle('cup',item.key==='process-cup');
  return tile;
}
const shelfRows = state => catalog.map(item => ({
  ...item, earned: state.badges.find(badge => badge.key === item.key),
  progress: Math.min(item.target, item.key === 'process-cup' ? state.perfectBest ?? 0 : state.best)
}));

const profileActions = [
  { title:'Edit profile', detail:'Update your display name, profile picture, and markets.', icon:'edit', href:'/settings#account-edit' },
  { title:'Manage portfolio', detail:'Edit your trading card and choose what visitors can see.', icon:'portfolio', href:'/portfolio' },
  { title:'View shared portfolio', detail:'Open the version that visitors with access see.', icon:'link', href:'/portfolio', attrs:'data-visitor hidden' },
  { title:'Share card', detail:'Create and share a LedgerLine profile card.', icon:'share', attrs:'data-share-profile' },
];
const settingsActions = [
  { title:'Settings', detail:'Appearance, notifications, trading rules, and privacy.', icon:'settings', href:'/settings' },
  { title:'Sign-in and security', detail:'Manage two-step sign-in and your signed-in devices.', icon:'security', href:'/settings#security' },
  { title:'Subscriptions', detail:'See your plan, usage, and payment receipts.', icon:'payment', href:'/subscriptions' },
  { title:'Sign out', detail:'End your LedgerLine session on this device.', icon:'signout', attrs:'data-account-signout', danger:true },
];

export const profileMarkup = `<div class="account-board trader-profile-board">
  <div class="trader-profile-split">
    <article class="n-out trader-profile-card" aria-labelledby="trader-card-name">
      <div class="trader-profile-portrait">
        <svg class="trader-profile-lines" aria-hidden="true" viewBox="0 0 360 300" preserveAspectRatio="xMidYMid slice"><g fill="none" stroke="currentColor"><circle cx="180" cy="153" r="60"/><circle cx="180" cy="153" r="91"/><circle cx="180" cy="153" r="123"/><circle cx="180" cy="153" r="155"/><path d="M0 153h360M180 0v300" stroke-dasharray="4 8"/></g></svg>
        <span class="account-eyebrow trader-profile-label">LedgerLine trader card</span>
        <div class="trader-profile-avatar" data-avatar aria-hidden="true"><span>L</span></div>
        <div class="trader-profile-record account-tags" data-card-chips></div>
      </div>
      <div class="trader-profile-info">
        <h2 id="trader-card-name" data-person>Trader</h2>
        <small data-profile-meta></small>
        <p data-bio hidden></p>
        <div class="trader-profile-market account-tags" data-markets></div>
        <div class="trader-profile-facts" data-card-stats></div>
      </div>
    </article>
    <div class="trader-profile-actions">
      <section aria-labelledby="profile-actions-title"><h2 id="profile-actions-title">Your profile</h2><div class="account-action-list">${profileActions.map(accountAction).join('')}</div></section>
      <section aria-labelledby="account-actions-title"><h2 id="account-actions-title">Your account</h2><div class="account-action-list">${settingsActions.map(accountAction).join('')}</div></section>
    </div>
  </div>
  <section class="trader-profile-details" aria-labelledby="trader-details-title">
    <h2 id="trader-details-title">Trading activity</h2>
    <nav class="account-tabs" aria-label="Profile sections"></nav><div class="account-overview" data-profile-body></div>
  </section></div>`;

function panel(title) {
  const section = node('section','','n-out account-panel');
  section.append(node('h2',title));
  return section;
}
function link(label,path) {
  const a = node('a',label,'btn btn-secondary');
  a.href=path;
  return a;
}
export function paintProfile(page,state,dashboard,portfolio,name,photoUrl,friends,battles,{ animate = true } = {}) {
  const profile=portfolio.portfolio ?? {};
  const display=dashboard.displayName || name || 'Trader';
  page.querySelector('[data-person]').textContent=display;
  const memberSince=portfolio.memberSince?new Intl.DateTimeFormat('en-IN',{month:'short',year:'numeric'}).format(new Date(portfolio.memberSince)):'';
  page.querySelector('[data-profile-meta]').textContent=memberSince?'Member since '+memberSince:'';
  const bio=page.querySelector('[data-bio]');
  bio.textContent=profile.about || profile.headline || '';
  bio.hidden=!bio.textContent;
  const avatar=page.querySelector('[data-avatar]');
  avatar.replaceChildren(node('span',accountInitials(display)));
  if(typeof photoUrl==='string' && /^(https:\/\/|data:image\/jpeg;base64,)/i.test(photoUrl)) {
    const img=document.createElement('img'); img.alt=''; img.referrerPolicy='no-referrer';
    avatar.append(img);
    paintAvatarPhoto(img, photoUrl);
  }
  accountTags(page.querySelector('[data-card-chips]'),['Level '+state.level, state.current+'-day streak']);
  accountTags(page.querySelector('[data-markets]'),(dashboard.markets ?? []).map(m=>markets[m] || m));
  page.querySelector('[data-card-stats]').replaceChildren(stat('Trader Score',dashboard.traderScore?.value ?? '—'),stat('Clubs',portfolio.clubCount ?? 0));
  const visitor=page.querySelector('[data-visitor]');
  visitor.hidden=!(profile.slug && ['link','public'].includes(profile.visibility));
  visitor.href=visitor.hidden?'/portfolio':portfolioPath(profile.slug)+'?view=visitor';
  page.querySelector('[data-share-profile]').onclick=()=>openPortfolioShare(profile,{...portfolio.stats,streak:state.current,avatar:portfolio.avatar},display);
  bindAccountSignOut(page);
  const intro=page.querySelector('.trader-profile-split');
  if (intro.dataset.entered === undefined) {
    intro.dataset.entered='';
    if (animate) animateAccountEntry(intro.children);
  }
  const tabs=page.querySelector('.account-tabs');
  const current=tabs.querySelector('[aria-pressed=true]')?.textContent ?? 'Overview';
  const body=page.querySelector('[data-profile-body]');
  const score=dashboard.traderScore;
  function view(tab) {
    for(const button of tabs.children) button.setAttribute('aria-pressed',String(button.textContent===tab));
    body.replaceChildren();
    body.dataset.profileTab=tab;
    if(tab==='Overview') {
      const process=panel('Trader Score');
      process.append(node('strong',String(score?.value ?? '—'),'account-score'));
      if(score?.value==null)process.append(node('p','Log and review trades to see your Trader Score.'));
      if(score?.components?.length===5) process.append(scorePlot(score.components));
      for(const component of score?.components ?? []) {
        const row=node('div','','account-score-row');
        row.append(node('span',component.label),node('b',component.value==null?'—':component.value+'%'));
        process.append(row);
      }
      const badges=panel('Badges');
      const preview=node('div','','account-tags');
      shelfRows(state).slice(0,3).forEach(item=>preview.append(medal(item,!!item.earned)));
      const shown=(portfolio.badges??[]).filter(b=>b.shared!==false).length;
      badges.append(preview,node('p',state.badges.length+' earned'+(state.badges.length?', '+shown+' shown on your portfolio':'')),link('Choose what to share','/badges'));
      const streak=panel('Streaks together');
      const active=friends?.friends?.filter(item=>item.status==='active') ?? [];
      for(const friend of active.slice(0,3)){
        const row=node('div','','account-score-row account-friend-row');row.append(communityAvatar(friend.name,friend.avatar),node('strong',friend.name || 'Ledgerline member'),node('span',friend.current+' days'));streak.append(row);
      }
      if(!active.length)streak.append(node('p','Invite a friend to keep a journal streak together.'));
      streak.append(link('Open journal streak','/dashboard#streak'));
      const challenges=panel('Streak battles');
      challenges.classList.add('profile-challenges');
      if(battles?.length){
        for(const battle of battles.slice(0,4)){
          const row=node('div','','account-score-row');
          row.append(node('strong',battle.name || 'Ledgerline member'),node('span',battle.lengthDays+' days · '+({won:'Won',lost:'Lost',tie:'Tie'}[battle.result]??'In progress')));
          challenges.append(row);
        }
      }else challenges.append(node('p',battles?'Challenge a friend to see who can keep their streak going.':'No streak battles to show.'));
      challenges.append(link('Challenge a friend','/dashboard#streak'));
      body.append(process,badges,streak,challenges);
    } else if(tab==='Performance') {
      const totals=node('div','','account-summary profile-totals');
      totals.append(stat('Net result',signedR(dashboard.monthlyBooked),'This month'),stat('Win rate',rate(dashboard.winRate)),stat('Rules followed',rate(portfolio.stats?.adherence)),stat('Max drawdown',dashboard.curve?.length?signedR(dashboard.drawdown):'—'));
      const monthly=panel('Monthly result');
      const months=new Map();
      let equity=0;
      for(const point of dashboard.curve ?? []){
        const month=point.date.slice(0,7);
        months.set(month,(months.get(month)??0)+point.equity-equity);
        equity=point.equity;
      }
      if(!months.size)monthly.append(node('p','Closed trades will appear here.'));
      for(const [month,r] of [...months].slice(-6)){
        const row=node('div','','account-score-row');row.append(node('span',month),node('strong',signedR(r)));monthly.append(row);
      }
      const setup=panel('Setup mix'),weekday=panel('Weekday edge');
      for(const [box,rows] of [[setup,dashboard.breakdown?.setup],[weekday,dashboard.breakdown?.weekday]]){
        if(!rows?.length)box.append(node('p','Close a trade to see this breakdown.'));
        for(const item of (rows??[]).slice(0,6)){
          const row=node('div','','account-score-row');
          row.append(node('span',item.label),node('strong',signedR(item.average)));
          box.append(row);
        }
      }
      body.append(totals,monthly,setup,weekday);
    } else {
      const activity=panel('Recent activity');
      const rows=(dashboard.recentTrades ?? []).filter(trade=>trade.closedAt);
      if(!rows.length) activity.append(node('p','Your logged trades will appear here.'));
      rows.slice(0,5).forEach(trade=>activity.append(link(trade.symbol+' · '+formatDate(trade.openedAt),'/journal?tradeId='+encodeURIComponent(trade.id))));
      activity.append(link('Trade history','/history')); body.append(activity);
    }
  }
  tabs.replaceChildren(...['Overview','Performance','Activity'].map(tab=>{const button=node('button',tab,'btn btn-ghost');button.type='button';button.onclick=()=>view(tab);return button;}));
  view(current);
}

function scorePlot(components) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 180 160');
  svg.setAttribute('class','account-performance-plot');
  svg.setAttribute('aria-hidden','true');
  const polygon=(values,fill,stroke)=>{
    const shape=document.createElementNS(svg.namespaceURI,'polygon');
    const points=values.map((v,i)=>{
      const angle=i*Math.PI*2/5-Math.PI/2;
      return [90+v*.7*Math.cos(angle),80+v*.7*Math.sin(angle)].join(',');
    });
    shape.setAttribute('points',points.join(' '));shape.setAttribute('fill',fill);shape.setAttribute('stroke',stroke);svg.append(shape);
  };
  for(const limit of [25,50,75,100]) polygon(Array(5).fill(limit),'none','var(--track)');
  if(components.every(c=>c.value!==null)) polygon(components.map(c=>c.value),'var(--glow)','var(--acc)');
  else components.forEach((c,i)=>{
    if(c.value==null)return;
    const angle=i*Math.PI*2/5-Math.PI/2;
    const mark=document.createElementNS(svg.namespaceURI,'circle');
    mark.setAttribute('cx',90+c.value*.7*Math.cos(angle));mark.setAttribute('cy',80+c.value*.7*Math.sin(angle));
    mark.setAttribute('r',4);mark.setAttribute('fill','var(--acc)');svg.append(mark);
  });
  return svg;
}
