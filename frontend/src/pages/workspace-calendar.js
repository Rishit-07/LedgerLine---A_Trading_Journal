import { calendarCash, calendarTradeCash } from './calendar-cash.js';
import { paginate } from './pagination.js';
import { showSkeleton } from '../skeleton.js';
import './audit-workspace.css';
import dashboardMarkup from './dashboard.html?raw';
import { bindTradingCalendar } from './trading-calendar.js';
import { node, select, tradeResultLabel, formatDate } from './workspace-ui.js';

const zone = 'Asia/Kolkata';
const ist = new Intl.DateTimeFormat('en-IN', { timeZone:zone, dateStyle:'medium', timeStyle:'short' });
const istTime = new Intl.DateTimeFormat('en-IN', { timeZone:zone, timeStyle:'short' });
const istDate = new Intl.DateTimeFormat('en-CA', { timeZone:zone, dateStyle:'short' });
const dayOf = (event) => event.date ?? istDate.format(new Date(event.at));
const isDollarNews = (event) => /^(?:USD|US\$|\$)$/i.test(event?.currency ?? '')
  || /^(?:United States(?: of America)?|US|USA|U\.S\.)$/i.test(event?.country ?? '');
const isCalendarEvent = (event) => ['economic','earnings','dividend','holiday','expiry'].includes(event.kind) || isDollarNews(event);

function eventCard(event) {
  const usd = isDollarNews(event);
  const card = node('article','','n-in ws-list-card calendar-event' + (usd ? ' is-usd-event' : ''));
  const head = node('div', '', 'calendar-event-head');
  if (usd) {
    const badge = node('span', '$ USD', 'calendar-usd-badge');
    badge.title = event.impact===3?'High-impact USD release':'United States / USD';
    head.append(badge);
  }
  head.append(node('small',(event.at ? ist.format(new Date(event.at)) : formatDate(event.date))+' · '+event.source));
  const title = node(event.url ? 'a' : 'strong', event.title);
  if (event.url) { title.href=event.url; title.target='_blank'; title.rel='noopener noreferrer'; }
  card.append(head, title);
  if(event.kind==='holiday')card.append(node('small','Market holiday'));
  if ([1,2,3].includes(event.impact)) {
    const impactText = ['','Low impact','Medium impact','High impact'][event.impact];
    card.append(node('small', impactText, event.impact===3?'is-loss':''));
  }
  if (event.forecast != null || event.actual != null) {
    card.append(node('small','Expected '+(event.forecast??'—')+' · Actual '+(event.actual??'—')+
      (event.resultsSource?' · '+event.resultsSource:'')));
  }
  return card;
}

function calendarMarkup() {
  const template = document.createElement('template');
  template.innerHTML = dashboardMarkup;
  const calendar = template.content.querySelector('#trading-calendar');
  const metrics = calendar.querySelector('[data-calendar-metrics]');
  metrics.className = 'ws-metric-grid ws-calendar-metric-grid';
  metrics.setAttribute('data-workspace-calendar-metrics','');
  metrics.remove();
  const header = calendar.querySelector('.dash-calendar-header');
  header.classList.add('ws-visually-hidden');
  const options = document.createElement('div');
  options.className = 'ws-actions ws-calendar-toggles';
  options.innerHTML = '<button class="btn btn-secondary" type="button" data-calendar-today>Today</button>';
  const controls = node('div','','ws-calendar-header');
  const monthNav = calendar.querySelector('.dash-month-nav');
  monthNav.before(controls);
  controls.append(monthNav,options);
  const marketEvents = header.querySelector('[data-calendar-events]');
  const legend = node('p','','ws-calendar-legend');
  legend.innerHTML = '<span class="is-win">● Win day</span><span class="is-loss">● Loss day</span><span class="calendar-legend-mark">● Rule break</span><span class="calendar-legend-event">● Market event</span><span class="calendar-legend-usd">$ USD news</span><span class="calendar-legend-rest">● Rest day</span>';
  const table=calendar.querySelector('table');
  const scroll=node('div','','calendar-grid-scroll');scroll.tabIndex=0;
  scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Trading calendar grid');
  const agenda=node('a','Jump to selected day','calendar-agenda-link');agenda.href='#calendar-day-agenda';
  table.before(agenda,scroll);scroll.append(table);scroll.after(legend);
  calendar.append(marketEvents);
  return { metrics:metrics.outerHTML, calendar:calendar.outerHTML, dialog:template.content.querySelector('[data-calendar-dialog]').outerHTML };
}

export const calendar = {
  title:'Trading calendar',description:'Every day at a glance. Tap a day to see its trades and review.',
  action:'<button class="btn btn-secondary" type="button" data-calendar-export>Export month</button>',
  get content() {
    const { metrics, calendar, dialog } = calendarMarkup();
    return metrics + `<div class="ws-calendar-board"><div class="calendar-column">${calendar}
      <section class="n-out ws-card"><div class="ws-section-head"><h2>Economic events, this week</h2><div class="ws-actions">
        <button type="button" class="btn btn-secondary" data-event-impact="all" aria-pressed="true">All impacts</button>
        <button type="button" class="btn btn-secondary" data-event-impact="high" aria-pressed="false">High only</button></div></div>
        <div class="ws-actions"><button type="button" class="btn btn-secondary" data-event-currency="usd" aria-pressed="false">USD only</button></div>
        <p>Scheduled releases · IST</p><div class="ws-stack" data-calendar-week-events></div></section>
      </div><div class="calendar-column"><aside id="calendar-day-agenda" class="n-out ws-card calendar-day-review" data-calendar-selected aria-label="Selected trading day" tabindex="-1"></aside>
      <section class="n-out ws-card"><h2>Market news</h2><p>Latest headlines from connected sources</p>
        <div class="ws-actions calendar-news-filters" data-motion-tabs><button type="button" class="btn btn-secondary" data-news-country="all" aria-pressed="true">All</button>
          <button type="button" class="btn btn-secondary" data-news-country="india" aria-pressed="false">India</button>
          <button type="button" class="btn btn-secondary" data-news-country="global" aria-pressed="false">Global</button></div>
        <div class="ws-stack" data-calendar-catalysts></div></section>
    </div></div>` + dialog;
  },
  bind(page,{data,request,signal}) {
    const loadCalendar = () => request('/api/calendar','GET');
    const panel=select(page,'[data-calendar-selected]');
    const economic=select(page,'[data-calendar-week-events]'),corporate=select(page,'[data-calendar-catalysts]');
    let activeDay, dayData, dayError, marketHours, feed, feedFailed, selectedImpact='all', selectedCountry='all', usdOnly=false;
    let dayVersion=0;
    const loadDay=(date,market)=>request('/api/calendar/day?'+new URLSearchParams({date,...(market?{view:'market'}:{})}),'GET');

    const executionNumber = new Intl.NumberFormat(undefined,{maximumFractionDigits:8});
    const executionValue = value => Number.isFinite(value) ? executionNumber.format(value) : 'Not recorded';
    function paintDay() {
      if (!activeDay) return;
      const date = new Date(activeDay+'T00:00:00Z');
      const weekday = new Intl.DateTimeFormat('en-IN',{weekday:'long',timeZone:'UTC'}).format(date);
      const heading = new Intl.DateTimeFormat('en-US',{day:'numeric',month:'short',timeZone:'UTC'}).format(date);
      panel.replaceChildren(node('small',weekday+(dayData?.timezone?' · '+dayData.timezone:''),'calendar-kicker'),node('h2',heading+' agenda'));
      if (!dayData) {
        const status=node('p',dayError?'Could not load this day.':'Loading journal…','ws-empty');
        status.setAttribute('role','status');
        panel.append(status);
        if (dayError) {
          const retry=node('button','Try again','btn btn-secondary');
          retry.onclick=()=>selectDay(activeDay);
          panel.append(retry);
        } else showSkeleton(status,'calendarDay');
      }
      const journal=dayData??{trades:[],notes:[]};
      const closed=journal.trades.filter((trade)=>trade.closedOnDay ?? (trade.closedAt && istDate.format(new Date(trade.closedAt))===activeDay));
      const journalTime = dayData?.timezone ? new Intl.DateTimeFormat('en-IN',{timeZone:dayData.timezone,timeStyle:'short'}) : istTime;
      const executionTime = new Intl.DateTimeFormat(undefined,{timeZone:dayData?.timezone ?? zone,dateStyle:'medium',timeStyle:'medium'});
      const cash=calendarCash(closed.map(trade=>calendarTradeCash(trade.brokerDetails,trade.manualCash)),closed.length);
      const breaks=closed.reduce((total,trade)=>total+(trade.breaks??0),0);
      if(dayData&&activeDay<=data.today) panel.append(node('strong',cash.text,'calendar-day-net '+(cash.state>0?'is-win':cash.state<0?'is-loss':'')),
        node('small',cash.note,'dash-muted'),
        node('p',closed.length+' closed · '+breaks+' rule '+(breaks===1?'break':'breaks')));
      const trades=node('div','','calendar-day-list');
      if (closed.length) panel.append(node('h3','Closed trades'),trades);
      for (const trade of closed) {
        const action=node('a','','n-in calendar-day-trade');
        action.href='/history?'+new URLSearchParams({tradeId:trade.id});
        const amount=calendarCash([calendarTradeCash(trade.brokerDetails,trade.manualCash)],1);
        action.append(node('small',journalTime.format(new Date(trade.closedAt))),
          node('span',trade.symbol),node('strong',amount.text,amount.state>0?'is-win':amount.state<0?'is-loss':''));
        {
          const detail=node('div','','calendar-trade-execution');
          detail.append(
            node('small',(trade.side==='long'?'Buy':trade.side==='short'?'Sell':'Side not recorded')+
              ' · '+(Number.isFinite(trade.qty)?executionValue(trade.qty)+' lots':'Size not recorded')),
            node('small','Entry: '+executionValue(trade.entry)+' · Exit: '+executionValue(trade.exit)),
            node('small','Opened: '+(trade.openedAt?executionTime.format(new Date(trade.openedAt)):'Not recorded')),
            node('small','Closed: '+executionTime.format(new Date(trade.closedAt))));
          action.append(detail);
        }
        if(amount.partial) action.append(node('small',amount.note));
        else if(amount.text==='—') action.append(node('small',Number.isFinite(trade.result)
          ? tradeResultLabel(trade)+' · cash not recorded' : 'Cash not recorded'));
        trades.append(action);
      }
      if (closed.length) paginate(trades,'Daily trades');
      if (dayData && !closed.length && activeDay<=data.today) panel.append(node('p','No trades closed this day.','ws-empty'));
      const openedOnly=journal.trades.filter(trade=>!closed.includes(trade));
      if (openedOnly.length) {
        const entries=node('div','','calendar-day-list');
        panel.append(node('h3','Opened this day'),entries);
        for(const trade of openedOnly) {
          const link=node('a','','n-in calendar-day-trade');
          link.href='/history?'+new URLSearchParams({tradeId:trade.id});
          link.append(node('small',journalTime.format(new Date(trade.openedAt))),node('span',trade.symbol));
          entries.append(link);
        }
        paginate(entries,'Daily openings');
      }
      if (['live','published'].includes(marketHours?.status)) {
        for (const {exchange,opensAt,closesAt} of marketHours.data) {
          if (!opensAt||!closesAt) continue;
          panel.append(node('p',exchange+' · '+istTime.format(new Date(opensAt))+' – '+istTime.format(new Date(closesAt))+' IST','n-in ws-list-card'));
        }
      }
      const events=(feed?.events.filter(event=>dayOf(event)===activeDay&&isCalendarEvent(event))??[])
        .sort((a,b)=>(b.impact??0)-(a.impact??0)||(a.at??'').localeCompare(b.at??''));
      panel.append(node('h3','Events this day'));
      if(events.length) {
        const list=node('div','','ws-stack');panel.append(list);list.append(...events.map(eventCard));paginate(list,'Daily events');
      }
      else panel.append(node('p',feed?'No events listed in the connected feeds.':feedFailed?'Event feeds could not load.':'Loading events…','ws-empty'));
      const notes=journal.notes.filter(({note})=>note);
      if (journal.notes.some(({isRestDay})=>isRestDay)) panel.append(node('p','Rest day logged','n-in ws-list-card'));
      if(notes.length) {
        const list=node('div','','ws-stack');panel.append(node('h3','Journal notes'),list);
        list.append(...notes.map(({symbol,note})=>node('p',(symbol?symbol+' · ':'')+note,'n-in ws-list-card')));
        paginate(list,'Daily notes');
      }
      if(activeDay<=data.today) {
        const report=node('a','Open day report','btn btn-primary');
        report.href='/reports?'+new URLSearchParams({date:activeDay});
        panel.append(report);
      }
    }

    async function selectDay(day) {
      const version=++dayVersion;
      activeDay=day;dayData=undefined;marketHours=undefined;dayError=false;paintDay();
      if (day>=new Date(Date.parse(data.today)-34*86400000).toISOString().slice(0,10)
        && day<=new Date(Date.parse(data.today)+14*86400000).toISOString().slice(0,10)) {
        void loadDay(day,true).then((next)=>{
          if(version===dayVersion){marketHours=next.marketHours;paintDay();}
        }).catch(()=>{});
      }
      try {
        const next=day>data.today?{trades:[],notes:[]}:await loadDay(day,false);
        if(version!==dayVersion)return;
        dayData=next;
      } catch {
        if(version!==dayVersion)return;
        dayError=true;
      }
      paintDay();
    }
    function paintEventMarkers() {
      const dates=new Set(feed?.events.filter(isCalendarEvent).map(dayOf));
      const usdDates=new Set(feed?.events.filter(isDollarNews).map(dayOf));
      for(const button of page.querySelectorAll('[data-day]')) {
        const hasEvent=dates.has(button.dataset.day);
        const hasUsd=usdDates.has(button.dataset.day);
        button.classList.toggle('calendar-has-event',hasEvent);
        button.classList.toggle('calendar-has-usd',hasUsd);
        button.querySelector('.calendar-usd-marker')?.remove();
        if (hasUsd) {
          const icon = node('span', '$', 'calendar-usd-marker');
          icon.title = 'USD events';
          icon.setAttribute('aria-hidden', 'true');
          button.append(icon);
        }
        button.setAttribute('aria-label',button.title+(hasUsd?' · USD news':hasEvent?' · Market events':''));
      }
    }
    const paintCalendar=bindTradingCalendar(page,{
      loadCalendar,signal,
      loadCalendarMonth:(month)=>request('/api/calendar/month?'+new URLSearchParams({month,includeNews:'1'}),'GET'),
      loadCalendarDay:loadDay,
      onDaySelected:selectDay,
      onMonthRendered:paintEventMarkers,
      renderTrades:(container,trades,empty)=>{
        container.replaceChildren();
        if(!trades.length){container.append(node('p',empty,'ws-empty'));return;}
        const list=node('ul','','dash-agenda-list');
        for(const trade of trades){
          const row=node('li','','n-in'), body=node('div');
          body.append(node('strong',trade.symbol),node('small',tradeResultLabel(trade)));
          row.append(body);list.append(row);
        }
        container.append(list);
      },
    });
    paintCalendar({day:data.today});
    economic.textContent=corporate.textContent='Loading connected feeds…';
    const monday = Date.parse(data.today)-((new Date(data.today).getUTCDay()+6)%7)*86400000;
    const first = new Date(monday).toISOString().slice(0,10);
    const end = new Date(monday+6*86400000).toISOString().slice(0,10);
    function paintFeeds() {
      if (!feed) return;
      const {events,sources}=feed;
      const releases=events.filter((event)=>event.kind==='economic' && dayOf(event)>=first && dayOf(event)<=end &&
        (!usdOnly||isDollarNews(event))&&(selectedImpact==='all'||event.impact===3)).sort((a,b)=>(a.at??a.date).localeCompare(b.at??b.date));
      const headlines=events.filter((event)=>['news','catalyst','earnings','dividend'].includes(event.kind) && dayOf(event)<=data.today &&
        (selectedCountry==='all'||(selectedCountry==='india'?event.country==='India':event.country&&event.country!=='India')))
        .sort((a,b)=>(b.at??b.date).localeCompare(a.at??a.date));
      economic.replaceChildren(...releases.map(eventCard));
      corporate.replaceChildren(...headlines.map(eventCard));
      paginate(economic,'Weekly releases',5,selectedImpact+String(usdOnly));
      paginate(corporate,'Market news',5,selectedCountry);
      if(!releases.length) economic.textContent=['bea','economic','usa'].some((key)=>['live','partial'].includes(sources[key]?.status))
        ? 'No matching releases in the connected feeds this week.' : 'Economic releases are temporarily unavailable.';
      if(!headlines.length) corporate.textContent='No matching headlines from the connected feeds.';
    }
    for(const button of page.querySelectorAll('[data-event-impact],[data-news-country]')){
      button.addEventListener('click',()=>{
        if (button.dataset.eventImpact) selectedImpact=button.dataset.eventImpact;
        else selectedCountry=button.dataset.newsCountry;
        for (const sibling of button.parentElement.querySelectorAll('button')) sibling.setAttribute('aria-pressed',String(sibling===button));
        paintFeeds();
      });
    }
    const currency=page.querySelector('[data-event-currency]');
    currency.onclick=()=>{usdOnly=!usdOnly;currency.setAttribute('aria-pressed',String(usdOnly));paintFeeds();};
    async function refreshFeeds() {
      try { feed=await loadCalendar();feedFailed=false;paintFeeds();paintEventMarkers(); }
      catch { feedFailed=true;if(!feed)economic.textContent=corporate.textContent='Market feeds could not load.'; }
      paintDay();
    }
    void refreshFeeds();
    const refresh=setInterval(()=>{if(!page.isConnected)clearInterval(refresh);else if(!document.hidden)void refreshFeeds();},300000);
    window.addEventListener('pagehide',()=>clearInterval(refresh),{once:true,signal});
    signal?.addEventListener('abort',()=>clearInterval(refresh),{once:true});
  },
};
