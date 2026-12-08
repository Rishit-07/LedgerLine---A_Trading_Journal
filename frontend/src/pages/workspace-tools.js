import { acknowledgeUndo } from '../microinteractions.js';
import { paginate } from './pagination.js';
import { sequenceState, validSequence } from './sequence.js';
import { select, node, stat, metric, rate, button, message, submit, formatDate, number } from './workspace-ui.js';

/* Sequence follows the supplied Masaniello source. Settings and outcomes stay on this device.
   The new storage version keeps older Kelly-based histories separate from matrix-based runs. */
function bindTradePlan(host){
  const KEY='ledgerline:sequence:v2';
  const blank={cash:10000,trades:10,wins:4,odds:3,compounding:false};
  let plan={...blank},run=null;   // Recompute cash from the recorded outcomes, including after Undo.
  try{const saved=JSON.parse(localStorage.getItem(KEY)??'null');if(saved?.plan)plan={...blank,...saved.plan};if(saved?.run)run=saved.run;}catch{/* private mode */}
  const keep=()=>{try{localStorage.setItem(KEY,JSON.stringify({plan,run}));}catch{/* private mode */}};
  const money=new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  if (!validSequence(plan) || (run && (!Array.isArray(run.history) || run.history.some(h => !['W','L'].includes(h))))) { plan={...blank};run=null; }
  const fields=[['cash','Initial Balance ($)','number','any',.01],['trades','Total trades','number','1',1],['wins','No. of TPs Expected','number','1',1],['reward','Risk-Reward (1:2R = 2R)','number','any',0]];
  const fieldValue=key=>key==='reward'?Number((plan.odds-1).toPrecision(15)):plan[key];
  const form=document.createElement('form');form.className='n-out ws-card sz-plan-form';form.noValidate=true;
  form.append(node('h2','Your plan'));
  const inputs={};
  for(const [key,label,type,step,min] of fields){const l=document.createElement('label');l.append(label);const i=document.createElement('input');i.className='n-in';i.type=type;i.step=step;i.min=min;i.value=fieldValue(key);i.name=key;i.inputMode='decimal';inputs[key]=i;l.append(i);form.append(l);}
  const row=node('div','','sz-plan-actions');const calc=button('Calculate',()=>{});calc.type='submit';calc.classList.replace('btn-secondary','btn-primary');
  const reset=button('Reset',()=>{run=null;plan={...blank};for(const [k,i] of Object.entries(inputs))i.value=fieldValue(k);note.textContent='';keep();paint();});row.append(calc,reset);form.append(row);
  const note=node('p','','ws-note sz-plan-msg');note.setAttribute('role','status');form.append(note);
  const board=node('section','','n-out ws-card sz-plan-board');
  host.append(Object.assign(node('div','','ws-columns'),{}));host.firstChild.append(form,board);
  function readForm(){return {cash:Number(inputs.cash.value),trades:Number(inputs.trades.value),wins:Number(inputs.wins.value),odds:1+Number(inputs.reward.value),compounding:false};}
  form.addEventListener('submit',(event)=>{event.preventDefault();const next=readForm();
    if(!validSequence(next)){note.textContent='Use an initial balance above $0, 1–100 whole trades, 1 or more expected TPs up to the number of trades, and a risk-reward value above 0 up to 100.';return;}
    plan=next;run={history:[]};note.textContent='';keep();paint();});
  const cell=(label,value,cls)=>{const c=node('div','','n-in sz-cell'+(cls?' '+cls:''));c.append(node('span',label),node('b',value));return c;};
  function paint(){
    const priorControl=board.contains(document.activeElement)?document.activeElement?.dataset.sequenceAction:null;
    board.replaceChildren();
    if(!run){board.append(node('h2','Your sequence'),node('p','Enter your numbers and press Calculate. Record Take profit or Stop loss after each trade to update the next risk amount.','ws-note'));return;}
    const state=sequenceState(plan,run.history);
    const {played,won:wins,stake:risk,cash}=state,losses=played-wins;
    const tp=risk*(plan.odds-1);
    const estimatedProfit=state.targetCash-state.start;
    const top=node('div','','sz-plan-top');for(const [l,v] of [['Trades remaining',String(plan.trades-played)],['TP',String(wins)],['SL',String(losses)]]){const d=node('div');d.append(node('span',l),node('b',v));top.append(d);}
    const bar=node('div','','n-in sz-plan-bar');bar.setAttribute('role','progressbar');bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax',String(plan.trades));bar.setAttribute('aria-valuenow',String(played));bar.setAttribute('aria-label','Trades played');const fill=document.createElement('i');fill.style.width=(played/plan.trades*100)+'%';bar.append(fill);
    const grid=node('div','','sz-plan-grid');grid.append(cell('Initial Balance',money.format(state.start)),cell('Next risk',money.format(risk)),cell('Current Balance',money.format(cash)));
    const profit=node('div','','sz-plan-profit');
    profit.setAttribute('role','status');
    profit.append(node('span','Estimated profit'),node('b',(estimatedProfit<0?'-':'')+'$'+money.format(Math.abs(estimatedProfit))));
    const target=node('div','','n-in sz-plan-tp');target.append(node('span','Take profit (TP)'),node('b',money.format(tp)));
    const acts=node('div','','sz-plan-actions');
    const win=button('Take profit (TP)',()=>{run.history.push('W');keep();paint();});win.classList.replace('btn-secondary','btn-primary');
    const loss=button('Stop loss (SL)',()=>{run.history.push('L');keep();paint();});loss.classList.add('is-loss');
    win.dataset.sequenceAction='tp';loss.dataset.sequenceAction='sl';
    win.disabled=loss.disabled=risk<=0;
    const undo=button('Undo last',()=>{run.history.pop();keep();paint();acknowledgeUndo(board.querySelector('.sz-plan-grid'));});undo.disabled=!run.history.length;
    undo.dataset.sequenceAction='undo';
    acts.append(win,loss,undo);
    const heading=node('h2','Sequence');heading.tabIndex=-1;
    board.append(heading,top,bar,grid,profit,target,acts);
    board.append(node('p','Masaniello matrix for '+plan.wins+' wins in '+plan.trades+' trades at '+fieldValue('reward')+' times the risk per win.','ws-note'));
    if (plan.trades-played===plan.wins-wins) board.append(node('p','Every remaining trade must win. The source risks all remaining cash at this stage.','ws-note'));
    board.append(node('p','Sequence '+(state.completed+1)+' active.','ws-note'));
    if(state.last)board.append(node('p','Last sequence '+(state.last.reached?'reached its win target':'ended below its win target')+' with '+state.last.won+' wins in '+state.last.played+' trades. Final cash '+money.format(state.last.cash)+'. '+(plan.compounding&&state.last.cash>0?'The next sequence uses that balance.':'The next sequence uses the initial balance.'),'ws-note'));
    board.append(node('p','The estimate assumes the required wins are reached using each calculated stake. Cash and risk use the same unit as your initial input.','ws-note'));
    board.append(node('p','Kept on this device only. A planning aid that uses your own numbers, not a prediction.','ws-note'));
    if(priorControl){
      const preferred=[win,loss,undo].find(control=>control.dataset.sequenceAction===priorControl&&!control.disabled);
      (preferred??[undo,win].find(control=>!control.disabled)??heading).focus({preventScroll:true});
    }
  }
  paint();
}
export const sizing={
  title:'Sizing lab',description:'A sequence plan and Kelly sizing, worked from your own numbers.',
  content:`<div class="ws-notice"><strong>Planning tools</strong><p>Estimates use your inputs and assume independent outcomes. They do not predict trades.</p></div>
  <div class="n-in ws-segments" data-sizing-tabs role="group" aria-label="Sizing tools">
    <button type="button" class="btn btn-ghost" data-tool="sequence" aria-controls="sizing-sequence" aria-pressed="true">Sequence</button>
    <button type="button" class="btn btn-ghost" data-tool="kelly" aria-controls="sizing-kelly" aria-pressed="false">Kelly</button></div>
  <div id="sizing-sequence" data-sizing-sequence></div>
  <div id="sizing-kelly" class="ws-columns" data-sizing-columns hidden><section class="n-out ws-card"><h2>Your numbers</h2>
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
    const controls=[...select(page,'[data-sizing-tabs]').querySelectorAll('[data-tool]')];
    const result=select(page,'[data-sizing-results]');
    const gauge=document.createElement('template');
    gauge.innerHTML=`<div class="n-in sizing-gauge"><svg viewBox="0 0 230 230" aria-hidden="true"><circle cx="115" cy="115" r="96" />
      <circle cx="115" cy="115" r="96" pathLength="100" data-sizing-arc /></svg><div><strong data-sizing-percent></strong><small>of account per trade</small></div></div>`;
    const planHost=select(page,'[data-sizing-sequence]');
    const kellyHost=select(page,'[data-sizing-columns]');
    bindTradePlan(planHost);
    for(const [name,value] of Object.entries(data.preset??{})) {
      if(name==='fraction')form.elements.fraction.value=({1:'1',0.5:'.5',0.25:'.25'})[value];
      else if(form.elements[name]&&name!=='fraction')form.elements[name].value=value;
    }
    let tool='sequence';
    function render(){
      const isSequence=tool==='sequence';
      controls.forEach((control)=>control.setAttribute('aria-pressed',String(control.dataset.tool===tool)));
      planHost.hidden=!isSequence;
      kellyHost.hidden=isSequence;
      if(isSequence)return;
      const {win,payoff,fraction}=Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,Number(value)]));
      const p=win/100;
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
  <div class="ws-columns ws-forecast-first"><section class="n-out ws-card"><h2>New forecast</h2><p>State what would count as the call coming true, and how confident you are.</p>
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
    <section class="n-out ws-card"><h2>Calibration by bucket</h2><p>Compare your stated confidence with how often forecasts came true.</p><div class="ws-stack" data-calibration></div></section></div>`,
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
        if(item.resolvedAt)row.append(node('small',item.outcome?'Outcome: occurred':'Outcome: did not occur'));
         else row.append(node('small',item.dueOn<=data.today?'Ready to resolve':'Waiting for review date'));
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
      if(!open.children.length)open.append(message(records.length?'No forecasts are waiting for review.':'No forecasts yet. Write your first call and choose a review date.'));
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
