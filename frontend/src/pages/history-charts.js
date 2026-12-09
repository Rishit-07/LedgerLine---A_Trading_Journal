import { node, signedR } from './workspace-ui.js';

const DAY = 864e5;
const NS = 'http://www.w3.org/2000/svg';
const monthDay = new Intl.DateTimeFormat('en-IN', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fullDay = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });

export function equitySeries(closed) {
  let equity = 0, peak = 0, drawdown = 0;
  const points = [0];
  for (const {result} of closed) {
    equity += result;
    peak = Math.max(peak, equity);
    drawdown = Math.min(drawdown, equity - peak);
    points.push(equity);
  }
  return {points, drawdown};
}

export function outcomeCounts(trades) {
  const result = { win: 0, loss: 0, flat: 0, unrecorded: 0, open: 0 };
  for (const trade of trades) {
    if (!trade.closedAt) result.open++;
    else if (!Number.isFinite(trade.result)) result.unrecorded++;
    else if (trade.result > 0) result.win++;
    else if (trade.result < 0) result.loss++;
    else result.flat++;
  }
  return result;
}

export function tradeHeatmap(trades, timeZone) {
  const date = new Intl.DateTimeFormat('en-CA', {timeZone, year:'numeric', month:'2-digit', day:'2-digit'});
  const counts = new Map();
  let latest = -Infinity;
  for (const trade of trades) {
    if (!trade.openedAt || !Number.isFinite(Date.parse(trade.openedAt))) continue;
    const parts = Object.fromEntries(date.formatToParts(new Date(trade.openedAt)).map(({type,value})=>[type,value]));
    const day = Date.UTC(+parts.year,+parts.month-1,+parts.day);
    latest = Math.max(latest, day);
    counts.set(day,(counts.get(day) ?? 0)+1);
  }
  if (latest === -Infinity) return [];
  return Array.from({length:28},(_,i)=>{
    const day = latest - (27-i)*DAY;
    return {day,count:counts.get(day) ?? 0};
  });
}

export function lineGeometry(points, width, height, box = {left:0,right:0,top:0,bottom:0}) {
  const min = Math.min(0,...points), max = Math.max(0,...points);
  const pad = min===max ? 1 : 0;
  const x = i => box.left + i / Math.max(1,points.length-1)*(width-box.left-box.right);
  const y = n => box.top + (max+pad-n)/(max-min+2*pad)*(height-box.top-box.bottom);
  return { min:min-pad,max:max+pad,x,y,path:points.map((value,i)=>(i?'L':'M')+x(i).toFixed(2)+' '+y(value).toFixed(2)).join(' ') };
}

function svg(tag, attrs) {
  const el = document.createElementNS(NS,tag);
  for (const [name,value] of Object.entries(attrs)) el.setAttribute(name,String(value));
  return el;
}

export function paintEquity(chart, points) {
  chart.replaceChildren();
  chart.hidden=points.length < 2;
  if (points.length < 2) return;
  const width=550, height=220, box={left:56,right:18,top:18,bottom:30};
  const {min,max,x,y,path}=lineGeometry(points,width,height,box);
  const graphic=svg('svg',{viewBox:`0 0 ${width} ${height}`,'aria-hidden':true});
  const levels=[max,(min+max)/2,min].filter(value=>Math.abs(y(value)-y(0))>24);
  for (const value of [0,...levels]) {
    const zero=value===0;
    graphic.append(svg('line',{x1:box.left,x2:width-box.right,y1:y(value),y2:y(value),class:zero?'hc-baseline':'hc-grid'}));
    const label=svg('text',{x:box.left-8,y:y(value)+4,'text-anchor':'end'});
    label.textContent=signedR(value);graphic.append(label);
  }
  const last=points.length-1;
  graphic.append(svg('path',{d:`${path} L${x(last)} ${y(0)} H${x(0)} Z`,class:'hc-fill'}));
  graphic.append(svg('path',{d:path,class:'hc-line'}),svg('circle',{cx:x(last),cy:y(points[last]),r:4,class:'hc-dot'}));
  for(const [i,label,anchor] of [[0,'Start','start'],[last,last===1?'1 trade':last+' trades','end']]){
    const text=svg('text',{x:x(i),y:height-10,'text-anchor':anchor});text.textContent=label;graphic.append(text);
  }
  chart.append(graphic);
}

export function sparkline(points) {
  const graphic=svg('svg',{viewBox:'0 0 130 30',class:'hc-spark','aria-hidden':true});
  if(points.length>1) graphic.append(svg('path',{d:lineGeometry(points,130,30,{left:2,right:2,top:3,bottom:3}).path,class:'hc-line'}));
  return graphic;
}

export function paintOutcomes(target,trades) {
  target.replaceChildren();
  if (!trades.length) {target.append(node('p','No trades match these filters.','ws-empty'));return;}
  const counts=outcomeCounts(trades), legend=node('ul','','hc-legend');
  const ring=svg('svg',{viewBox:'0 0 120 120',class:'hc-ring','aria-hidden':true});
  ring.append(svg('circle',{cx:60,cy:60,r:46,class:'hc-ring-base'}));
  let offset=0;
  for(const [key,label] of [['win','Wins'],['loss','Losses'],['flat','Break-even'],['unrecorded','Closed without R'],['open','Open']]){
    const value=counts[key], length=value/trades.length*100;
    const row=node('li','','hc-'+key);
    row.append(node('i'),node('span',label),node('strong',String(value)));
    legend.append(row);
    if(!value)continue;
    ring.append(svg('circle',{cx:60,cy:60,r:46,pathLength:100,class:'hc-ring-segment hc-'+key,'stroke-dasharray':`${length} ${100-length}`,'stroke-dashoffset':-offset,transform:'rotate(-90 60 60)'}));
    offset+=length;
  }
  const total=svg('text',{x:60,y:64,'text-anchor':'middle'});total.textContent=String(trades.length);ring.append(total);
  target.append(ring,legend);
}

export function paintTradeHeatmap(target,trades,timeZone) {
  target.replaceChildren();
  const days=tradeHeatmap(trades,timeZone);
  if(!days.length){target.append(node('p','No entry dates are available for these trades.','ws-empty'));return;}
  const summary=node('p',monthDay.format(days[0].day)+' to '+monthDay.format(days.at(-1).day)+' · '+days.reduce((n,d)=>n+d.count,0)+' trades opened','hc-heat-summary');
  const grid=node('div','','hc-heat');grid.setAttribute('aria-hidden','true');
  const data=node('details','','hc-heat-access');
  const tally=node('ul','','hc-legend');
  const max = Math.max(1,...days.map(({count})=>count));
  for(const {day,count} of days) {
    const label=fullDay.format(day)+': '+count+' '+(count===1?'trade':'trades');
    const cell=node('span');cell.title=label;cell.dataset.heat=String(count ? Math.max(1,Math.ceil(count/max*4)) : 0);grid.append(cell);
    tally.append(node('li',label));
  }
  data.append(node('summary','Daily counts'),tally);
  target.append(summary,grid,data);
}
