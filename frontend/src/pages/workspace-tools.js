import { paginate } from './pagination.js';
import { select, node, stat, metric, rate, button, message, submit, formatDate, number } from './workspace-ui.js';

/* Sequence: a series of trades worked out in your own cash, tracked win by win. The risk per trade is the Kelly fraction for
   your expected wins and reward:risk, taken from your current cash each time, so it compounds. The numbers stay on this device.
   Cash has no currency on purpose: use whatever you trade in. It is a planning aid, not a prediction. */
function bindTradePlan(host){
  const KEY='ledgerline:trade-plan';
  const blank={cash:10000,trades:10,wins:4,rr:2,fraction:.25};
  let plan={...blank},run=null;   // run: { start, cash, history: ['W'|'L'] }
  try{const saved=JSON.parse(localStorage.getItem(KEY)??'null');if(saved?.plan)plan={...blank,...saved.plan};if(saved?.run)run=saved.run;}catch{/* private mode */}
  const keep=()=>{try{localStorage.setItem(KEY,JSON.stringify({plan,run}));}catch{/* private mode */}};
  const money=new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const valid=(v)=>Number.isFinite(v.cash)&&v.cash>0&&Number.isInteger(v.trades)&&v.trades>=1&&v.trades<=1000&&Number.isInteger(v.wins)&&v.wins>=0&&v.wins<=v.trades&&Number.isFinite(v.rr)&&v.rr>0&&v.rr<=100;
  function fractionOf(v){const p=v.wins/v.trades;return Math.max(0,p-(1-p)/v.rr)*v.fraction;}
  const fields=[['cash','Initial cash','number','any',.01],['trades','Total trades','number','1',1],['wins','Expected wins (k)','number','1',0],['rr','Reward : risk','number','any',.01]];
  const form=document.createElement('form');form.className='n-out ws-card sz-plan-form';form.noValidate=true;
  form.append(node('h2','Your plan'));
  const inputs={};
  for(const [key,label,type,step,min] of fields){const l=document.createElement('label');l.append(label);const i=document.createElement('input');i.className='n-in';i.type=type;i.step=step;i.min=min;i.value=plan[key];i.name=key;i.inputMode='decimal';inputs[key]=i;l.append(i);form.append(l);}
  const fr=document.createElement('label');fr.append('Fraction of Kelly');const sel=document.createElement('select');sel.className='n-in';for(const [v,t] of [[1,'Full'],[.5,'Half'],[.25,'Quarter']]){const o=new Option(t,String(v));if(v===plan.fraction)o.selected=true;sel.append(o);}fr.append(sel);form.append(fr);
  const row=node('div','','sz-plan-actions');const calc=button('Calculate',()=>{});calc.type='submit';calc.classList.replace('btn-secondary','btn-primary');
  const reset=button('Reset',()=>{run=null;plan={...blank};for(const [k,i] of Object.entries(inputs))i.value=plan[k];sel.value=String(plan.fraction);keep();paint();});row.append(calc,reset);form.append(row);
  const note=node('p','','ws-note sz-plan-msg');note.setAttribute('role','status');form.append(note);
  const board=node('section','','n-out ws-card sz-plan-board');
  host.append(Object.assign(node('div','','ws-columns'),{}));host.firstChild.append(form,board);
  function readForm(){return {cash:Number(inputs.cash.value),trades:Number(inputs.trades.value),wins:Number(inputs.wins.value),rr:Number(inputs.rr.value),fraction:Number(sel.value)};}
  form.addEventListener('submit',(event)=>{event.preventDefault();const next=readForm();
    if(!valid(next)){note.textContent='Check your numbers: cash above 0, whole numbers of trades and wins (wins no more than trades), and a reward:risk above 0.';return;}
    plan=next;run={start:plan.cash,cash:plan.cash,history:[]};note.textContent='';keep();paint();});
  const cell=(label,value,cls)=>{const c=node('div','','n-in sz-cell'+(cls?' '+cls:''));c.append(node('span',label),node('b',value));return c;};
  function paint(){
    board.replaceChildren();
    if(!run){board.append(node('h2','Your sequence'),node('p','Enter your numbers and press Calculate. Then tap Win or Loss after each trade and the plan updates the next risk from your cash.','ws-note'));return;}
    const played=run.history.length,wins=run.history.filter((h)=>h==='W').length,losses=played-wins,done=played>=plan.trades;
    const f=fractionOf(plan),risk=run.cash*f,tp=risk*plan.rr;
    const left=plan.trades-played,rw=Math.min(left,Math.max(0,plan.wins-wins)),rl=left-rw;
    const est=run.cash*Math.pow(1+plan.rr*f,rw)*Math.pow(1-f,rl),estPct=(est/run.start-1)*100;
    const top=node('div','','sz-plan-top');for(const [l,v] of [['Events played',played+' / '+plan.trades],['Wins',String(wins)],['Losses',String(losses)]]){const d=node('div');d.append(node('span',l),node('b',v));top.append(d);}
    const bar=node('div','','n-in sz-plan-bar');bar.setAttribute('role','progressbar');bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax',String(plan.trades));bar.setAttribute('aria-valuenow',String(played));bar.setAttribute('aria-label','Trades played');const fill=document.createElement('i');fill.style.width=(played/plan.trades*100)+'%';bar.append(fill);
    const grid=node('div','','sz-plan-grid');grid.append(cell('Current cash',money.format(run.cash)),cell('Next risk',done?'—':money.format(risk)),cell('Est. result',(estPct>=0?'+':'')+money.format(estPct)+'%',estPct>=0?'is-up':'is-down'));
    const target=node('div','','n-in sz-plan-tp');target.append(node('span','Take profit (TP) distance'),node('b',done?'—':money.format(tp)));
    const acts=node('div','','sz-plan-actions');
    const win=button('Win',()=>{run.cash+=risk*plan.rr;run.history.push('W');keep();paint();});win.classList.replace('btn-secondary','btn-primary');
    const loss=button('Loss',()=>{run.cash-=risk;run.history.push('L');keep();paint();});loss.classList.add('is-loss');
    win.disabled=loss.disabled=done||f===0;
    const undo=button('Undo last',()=>{run.history.pop();run.cash=replay();keep();paint();});undo.disabled=!played;
    acts.append(win,loss,undo);
    board.append(node('h2','Sequence'),top,bar,grid,target,acts);
    if(f===0)board.append(node('p','With '+plan.wins+' wins in '+plan.trades+' trades at '+plan.rr+' : 1 there is no edge, so the plan risks nothing. Raise the expected wins or the reward : risk.','ws-note'));
    else board.append(node('p','Risk each trade is '+money.format(f*100)+'% of your current cash ('+(plan.fraction===1?'full':plan.fraction===.5?'half':'quarter')+' Kelly for '+plan.wins+' wins in '+plan.trades+').','ws-note'));
    board.append(node('p','Status: '+(done?'Complete. Start again with Calculate.':'Active'),'ws-note'));
    board.append(node('p','Kept on this device only. A planning aid that uses your own numbers, not a prediction.','ws-note'));
  }
  // Cash after the recorded results, always taken from the plan so Undo cannot drift.
  function replay(){let c=run.start;const f=fractionOf(plan);for(const h of run.history){const r=c*f;c+=h==='W'?r*plan.rr:-r;}return c;}
  paint();
}
export const sizing={
  title:'Sizing lab',description:'Kelly sizing and a sequence plan, worked from your own numbers.',
  content:`<div class="ws-notice"><strong>Planning tools</strong><p>Estimates use your inputs and assume independent outcomes. They do not predict trades.</p></div>
  <div class="n-in ws-segments" data-sizing-tabs><button type="button" class="btn btn-ghost" data-tool="kelly">Kelly</button>
    <button type="button" class="btn btn-ghost" data-tool="sequence">Sequence</button></div>
  <div data-plan hidden></div>
  <div class="ws-columns" data-sizing-columns><section class="n-out ws-card"><h2>Your numbers</h2>
    <form class="ws-form" data-sizing-form>
      <div class="sizing-adjust"><label for="sizing-win">Win chance (%)</label><div>
        <button class="btn btn-secondary" type="button" data-size-field="win" data-size-step="-1" aria-label="Decrease win chance">−</button>
        <input class="n-in" id="sizing-win" name="win" type="number" min="0" max="100" step=".1" required>
        <button class="btn btn-secondary" type="button" data-size-field="win" data-size-step="1" aria-label="Increase win chance">+</button></div></div>
      <div class="sizing-adjust"><label for="sizing-payoff">Win pays (R)</label><div>
        <button class="btn btn-secondary" type="button" data-size-field="payoff" data-size-step="-.1" aria-label="Decrease win payoff">−</button>
        <input class="n-in" id="sizing-payoff" name="payoff" type="number" min=".01" max="100" step=".01" required>
        <button class="btn btn-secondary" type="button" data-size-field="payoff" data-size-step=".1" aria-label="Increase win payoff">+</button></div></div>
      <fieldset class="sizing-fraction"><legend>Fraction of Kelly</legend>
        <label class="n-out"><input type="radio" name="fraction" value="1">Full</label>
        <label class="n-out"><input type="radio" name="fraction" value=".5">Half</label>
        <label class="n-out"><input type="radio" name="fraction" value=".25" checked>Quarter</label>
      </fieldset>
      <div class="n-in sizing-formula" data-kelly-formula>f* = p − (1 − p) / b</div>
      <button class="btn btn-primary">Save preset</button>
    </form><p role="status" data-sizing-status></p></section>
    <section class="n-out ws-card ws-sizing-result"><h2>Kelly fraction</h2><div data-sizing-results></div></section></div>`,
  bind(page,{data,save}){
    const form=select(page,'[data-sizing-form]');
    const controls=[...page.querySelectorAll('[data-tool]')];
    const result=select(page,'[data-sizing-results]');
    const gauge=document.createElement('template');
    gauge.innerHTML=`<div class="n-in sizing-gauge"><svg viewBox="0 0 230 230" aria-hidden="true"><circle cx="115" cy="115" r="96" />
      <circle cx="115" cy="115" r="96" pathLength="100" data-sizing-arc /></svg><div><strong data-sizing-percent></strong><small>of account per trade</small></div></div>`;
    const planHost=select(page,'[data-plan]');let planBound=false;
    for(const [name,value] of Object.entries(data.preset??{})) {
      if(name==='fraction')form.elements.fraction.value=({1:'1',0.5:'.5',0.25:'.25'})[value];
      else if(form.elements[name]&&name!=='fraction')form.elements[name].value=value;
    }
    let tool='kelly';
    function render(){
      const {win,payoff,fraction}=Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,Number(value)]));
      const p=win/100;
      controls.forEach((control)=>control.setAttribute('aria-pressed',String(control.dataset.tool===tool)));
      planHost.hidden=tool!=='sequence';select(page,'[data-sizing-columns]').hidden=tool==='sequence';
      if(tool==='sequence'){if(!planBound){planBound=true;bindTradePlan(planHost);}return;}
      const ready=form.elements.win.value!=='' && form.elements.win.validity.valid && form.elements.payoff.validity.valid;
      result.replaceChildren();
      if(!ready){
        const image=gauge.content.cloneNode(true);
        select(image,'[data-sizing-percent]').textContent='—';
        select(image,'[data-sizing-arc]').setAttribute('stroke-dasharray','0 100');
        result.append(image,message('Enter your win chance and typical winning R to calculate this result.'));return;
      }
      const full=p-(1-p)/payoff;
      const value=100*Math.max(0,full)*fraction;
      const image=gauge.content.cloneNode(true);
      select(image,'[data-sizing-percent]').textContent=rate(value);
      select(image,'[data-sizing-arc]').setAttribute('stroke-dasharray',value+' 100');
      select(page,'[data-kelly-formula]').textContent=`f* = p − (1 − p) / b · Full Kelly ${rate(100*full)}`;
      result.append(image,node('p',fraction===1?'Full Kelly':fraction===.5?'Half Kelly':'Quarter Kelly','sizing-gauge-label'));
    }
    controls.forEach((control)=>control.addEventListener('click',()=>{tool=control.dataset.tool;render();}));
    for(const control of page.querySelectorAll('[data-size-field]'))control.addEventListener('click',()=>{
      const field=form.elements[control.dataset.sizeField];
      const next=Math.min(Number(field.max),Math.max(Number(field.min),Number(field.value)+Number(control.dataset.sizeStep)));
      field.value=Number(next.toFixed(2));render();
    });
    form.addEventListener('input',render);
    form.addEventListener('submit',(event)=>submit(event,select(page,'[data-sizing-status]'),async(values)=>{
      const preset=Object.fromEntries(['win','payoff','fraction'].map((key)=>[key,Number(values[key])]));
      await save(preset);return 'Sizing preset saved.';
    }));
    render();
  }
};

export const forecast={
  title:'Forecast ledger',description:'Write the call, state the odds, track the assumptions, get scored.',
  content:`<div class="ws-notice"><strong>Private notes</strong><p>Forecasts stay in your journal and can be resolved on or after their review date.</p></div>
  <div class="ws-metric-grid" data-forecast-metrics></div>
  <div class="ws-columns ws-forecast-first"><section class="n-out ws-card"><h2>New forecast</h2><p>Write it down before you know.</p>
    <form class="ws-form" data-forecast-form>
      <label>Thesis and assumptions<textarea name="thesis" maxlength="1500" rows="4" required></textarea></label>
      <div class="ws-filter-grid">
      <label>Instrument<input name="symbol" list="forecast-instruments" maxlength="48" required></label><datalist id="forecast-instruments"></datalist>
      <label>Direction<select name="direction"><option value="up">Up</option><option value="down">Down</option><option value="flat">Flat</option></select></label>
      <label>Category<select name="category"><option>Macro</option><option>Earnings</option><option>Technical</option></select></label></div>
      <div class="sizing-adjust"><label for="forecast-probability">Your probability (%)</label><div>
        <button type="button" class="btn btn-secondary" data-probability="-1" aria-label="Decrease probability">−</button>
        <input class="n-in" id="forecast-probability" name="probability" type="number" min="1" max="99" required>
        <button type="button" class="btn btn-secondary" data-probability="1" aria-label="Increase probability">+</button></div></div>
      <label>Review on<input name="dueOn" type="date" required></label>

      <button class="btn btn-primary">Lock this forecast</button>
    </form><p role="status" data-forecast-status></p></section>
    <section class="n-out ws-card"><h2>Open theses</h2><div class="ws-stack" data-forecast-open></div></section></div>
  <div class="ws-columns"><section class="n-out ws-card"><h2>Resolved forecasts</h2><div class="ws-stack" data-forecast-resolved></div></section>
    <section class="n-out ws-card"><h2>Calibration by bucket</h2><p>Said versus happened</p><div class="ws-stack" data-calibration></div></section></div>`,
  bind(page,{data,save,reload}){
    const form=select(page,'[data-forecast-form]');
    select(page,'#forecast-instruments').replaceChildren(...(data.instruments ?? []).map(item=>new Option(item.symbol)));
    form.elements.dueOn.min=new Date(Date.parse(data.today)+86400000).toISOString().slice(0,10);
    const status=select(page,'[data-forecast-status]');
    for(const control of form.querySelectorAll('[data-probability]'))control.addEventListener('click',()=>{
      const input=form.elements.probability;
      input.value=Math.min(99,Math.max(1,Number(input.value)+Number(control.dataset.probability)));
    });
    let records=data.forecasts;
    function render(){
      const open=select(page,'[data-forecast-open]'),closed=select(page,'[data-forecast-resolved]');
      open.replaceChildren();closed.replaceChildren();
      const settled=records.filter((item)=>item.resolvedAt);
      const score=(items)=>items.length?items.reduce((sum,item)=>sum+(item.probability/100-Number(item.outcome))**2,0)/items.length:null;
      const brier=score(settled);
      const hit=settled.length?settled.filter((item)=>item.outcome).length*100/settled.length:null;
      const confidence=settled.length?settled.reduce((sum,item)=>sum+item.probability,0)/settled.length:null;
      const categories=['Macro','Earnings','Technical'].map((name)=>[name,score(settled.filter((item)=>item.category===name))])
        .filter(([,value])=>value!==null).sort((a,b)=>a[1]-b[1]);
      const best=categories[0];
      select(page,'[data-forecast-metrics]').replaceChildren(
        metric('Resolved',String(settled.length),(records.length-settled.length)+' still open'),
        metric('Hit rate',rate(hit),confidence===null?'':'vs '+rate(confidence)+' average confidence'),
        metric('Brier score',brier===null?'—':number.format(brier),'Lower is better'),
        metric('Confidence gap',hit===null?'—':number.format(confidence-hit)+' pts','Confidence minus outcomes'),
        metric('Best area',best?.[0]??'—',best?'Brier '+number.format(best[1]):''));
      for(const item of records){
        const row=node('article','','n-in ws-list-card');
        const head=node('header','','forecast-thesis-head');
        head.append(node('strong',item.symbol+' · '+item.direction),node('b',rate(item.probability),'n-in'));
        row.append(head,node('p',item.thesis),node('small',item.category+' · Review '+formatDate(item.dueOn)));
        const meter=node('progress');meter.max=100;meter.value=item.probability;meter.setAttribute('aria-label','Stated probability');row.append(meter);
        if(item.resolvedAt)row.append(node('small',item.outcome?'Occurred':'Did not occur'));
        if(!item.resolvedAt && item.dueOn<=data.today){
          const actions=node('div','','ws-actions');
          for(const outcome of [true,false])actions.append(button(outcome?'Occurred':'Did not occur',async()=>{
            for(const control of actions.children)control.disabled=true;
            try{await save({action:'resolve',id:item.id,outcome});records=(await reload()).forecasts;render();status.textContent='Forecast resolved.';}
            catch(error){status.textContent=error.message;for(const control of actions.children)control.disabled=false;}
          }));
          row.append(actions);
        }
        (item.resolvedAt?closed:open).append(row);
      }
      paginate(open,'Open theses',4);
      paginate(closed,'Resolved forecasts',4);
      if(!open.children.length)open.append(message('No open forecasts.'));
      if(!closed.children.length)closed.append(message('Resolve a forecast to see its result here.'));
      const calibration=select(page,'[data-calibration]');
      const cards=[];
      if(settled.length){
        cards.push(stat('Brier score',number.format(brier),'Lower is better · '+settled.length+' resolved'));
        for(const [min,max] of [[1,39],[40,69],[70,99]]){
          const bucket=settled.filter(({probability})=>probability>=min&&probability<=max);
          if(bucket.length)cards.push(stat(min+'–'+max+'% confidence',rate(100*bucket.filter(({outcome})=>outcome).length/bucket.length),bucket.length+' resolved · observed frequency'));
        }
      }
      calibration.replaceChildren(...cards);
      if(!cards.length)calibration.append(message('Calibration starts after you resolve a forecast.'));
    }
    form.addEventListener('submit',(event)=>submit(event,status,async(values)=>{
      await save({...values,probability:Number(values.probability)});records=(await reload()).forecasts;form.reset();render();return 'Forecast locked.';
    }));
    render();
  }
};
