import {node,markets} from '../../pages/workspace-ui.js';
import {fileCard} from '../../components/file-actions.js';
import {parseBrokerCsv,mapBrokerCsv,BROKER_CSV_BYTES} from './broker-csv-parser.js';
import {createImportMotion} from './import-motion.js';
import {paintTradeState,importReceipt} from '../../pages/trade-state.js';

const endpoint='/api/broker-csv';
const fields=[
 ['id','Stable closed-trade ID'],['symbol','Symbol'],['side','Direction (Buy/Sell or Long/Short)'],
 ['open','Open time'],['close','Close time'],['net','Net cash P&L after fees'],['currency','Currency code (optional column)'],
];
const field=(label,control)=>{const wrap=node('label',label);wrap.append(control);return wrap;};
const input=(type,max)=>{const n=node('input');n.type=type;if(max)n.maxLength=max;return n;};
const selectOptions=(items)=>{const n=node('select');for(const [value,text] of items)n.append(new Option(text,value));return n;};
const action=(text,type='button',kind='secondary')=>{const n=node('button',text,'btn btn-'+kind);n.type=type;return n;};

export function bindBrokerCsv(root,{request,onSaved,onViewHistory}){
 const status=node('p','','trade-state');status.setAttribute('role','status');status.hidden=true;
 const setState=(state,copy='',detail='')=>paintTradeState(status,state,copy,detail);
 const chooseAgain=action('Choose corrected CSV');chooseAgain.hidden=true;
 chooseAgain.addEventListener('click',()=>file.click());
 const showHistory=action('View Trade History');showHistory.hidden=true;
 showHistory.addEventListener('click',()=>onViewHistory?.());
 const chooser=node('form','','ws-form');
 const file=input('file');file.name='file';file.accept='.csv,text/csv';file.required=true;
 const separator=selectOptions([['comma','Comma'],['semicolon','Semicolon'],['tab','Tab']]);
 const open=action('Choose columns','submit','primary');
 chooser.append(field('CSV with one row per closed trade',file),field('Column separator',separator),open);
 fileCard(chooser,{label:'Upload a closed-trade CSV',maxBytes:BROKER_CSV_BYTES});
 const step=node('div','','ws-stack'),result=node('div','','ws-stack');
 const motion=createImportMotion({screen:true});
 root.replaceChildren(node('p','Use a closed-trade export from any broker, prop firm, or terminal. Do not use order or fill history. If the same trades are already in your journal via MT5 or another source, don’t import them again.'),chooser,step,status,chooseAgain,showHistory,result,motion.element);
 let generation=0, saving=false;
 function reset(){
  generation++;step.replaceChildren();result.replaceChildren();setState('ready');
  chooseAgain.hidden=true;showHistory.hidden=true;
  if(!saving)motion.reset();
 }
 chooser.addEventListener('change',()=>{if(!saving)reset();});
 chooser.addEventListener('submit',async event=>{
  event.preventDefault();if(saving||open.disabled)return;
  reset();
  setState('loading','Reading the CSV…','No trades are being saved.');
  const run=generation,chosen=file.files?.[0];
  open.disabled=true;
  try{
   if(!chosen||chosen.size>BROKER_CSV_BYTES)throw new Error('Choose a UTF-8 CSV under 120 KB.');
   const parsed=parseBrokerCsv(await chosen.text(),separator.value);
   if(run!==generation)return;
   settings(parsed);
   setState('ready','Match your CSV columns. Nothing has been imported.');
  }catch(e){if(run===generation){setState('error','Could not read this CSV',e.message);chooseAgain.hidden=false;}}
  finally{open.disabled=false;}
 });
 function settings(parsed){
  const mappingForm=node('form','','ws-form');
  const account=input('text',80);account.required=true;account.placeholder='Firm A - Evaluation 1';
  const market=selectOptions([['','Choose a market'],...Object.entries(markets)]);market.required=true;
  const decimal=selectOptions([['','Choose one'],['dot','Decimal point (123.45)'],['comma','Decimal comma (123,45)']]);decimal.required=true;
  const timezone=selectOptions([['','Choose one'],['embedded','Each timestamp already contains Z or a UTC offset'],['fixed','Timestamps have no offset; use one offset for this file']]);timezone.required=true;
  const utc=input('text',6);utc.placeholder='+05:30';utc.pattern=String.raw`(?:\+|-)[0-9]{2}:[0-9]{2}`;const offsetLabel=field('Fixed UTC offset (one offset throughout)',utc);offsetLabel.hidden=true;
  const mapping=Object.fromEntries(fields.map(([key,label])=>{
   const n=selectOptions([['',key==='currency'?'Use one currency for all rows':'Choose a column'],...parsed.header.map((value,i)=>[i,(i+1)+'. '+(value||'(no name)')])]);
   n.required=key!=='currency';
   return [key,{n,wrap:field(label,n)}];
  }));
  const currency=input('text',3);currency.required=true;currency.placeholder='USD';currency.pattern='[A-Za-z]{3}';
  const currencyLabel=field('Currency for the entire file',currency);
  const preview=action('Preview import','submit','primary');
  const hint=node('p','','trade-state');hint.id='broker-csv-preview-hint';
  hint.dataset.tradeState='disabled';hint.setAttribute('role','status');
  preview.setAttribute('aria-describedby',hint.id);
  let previewing=false;
  function updatePreview(){
   const selected=Object.values(mapping).map(({n})=>n.value).filter(value=>value!=='');
   const missing=Object.values(mapping).find(({n})=>n.required && !n.value);
   const duplicate=new Set(selected).size!==selected.length;
   const invalid=[...mappingForm.elements].some(el=>el.willValidate&&!el.validity.valid);
   preview.disabled=previewing||invalid||duplicate;
   const reason=missing ? 'Choose the '+missing.wrap.firstChild.textContent+' column to continue.'
    : duplicate ? 'Choose a different column for each field.'
    : invalid ? 'Complete the source and file settings to preview this import.' : '';
   paintTradeState(hint,'disabled',reason);
  }
  function invalidate(){
   generation++;result.replaceChildren();setState('ready');motion.reset();
   chooseAgain.hidden=true;showHistory.hidden=true;
   offsetLabel.hidden=timezone.value!=='fixed';utc.required=!offsetLabel.hidden;
   currencyLabel.hidden=mapping.currency.n.value!=='';currency.required=!currencyLabel.hidden;
   updatePreview();
  }
  mappingForm.append(
   field('Source name and account alias',account),
   node('p','For duplicate protection, reuse the same alias for the same source and account. Use a different alias for each account; don’t put a full account number here.','dash-muted'),
   field('Market for this file',market),field('Number format',decimal),field('Timestamp format',timezone),offsetLabel,
   node('p','Use year-month-day and the four-digit year. Files spanning different time offsets must include an offset on each timestamp.','dash-muted'),
   ...Object.values(mapping).map(({wrap})=>wrap),currencyLabel,hint,preview);
  step.replaceChildren(mappingForm);
  updatePreview();
  mappingForm.addEventListener('input',invalidate);mappingForm.addEventListener('change',invalidate);
  mappingForm.addEventListener('submit',async event=>{
   event.preventDefault(); if(preview.disabled||saving)return;
   if(!navigator.onLine){setState('offline','Reconnect to check your CSV. Your column choices are still here.');return;}
   invalidate();
   const run=generation;previewing=true;updatePreview();
   setState('loading','Checking rows and duplicates…','No trades are being saved.');
   try{
    const columns=Object.fromEntries(Object.entries(mapping).map(([key,{n}])=>[key,n.value===''?null:Number(n.value)]));
    const trades=mapBrokerCsv(parsed,{mapping:columns,market:market.value,decimal:decimal.value,
     offset:timezone.value==='embedded'?'embedded':utc.value.trim(),currency:currency.value.trim().toUpperCase()});
    const payload={account:account.value, trades};
    const info=await request(endpoint,'POST',{...payload,action:'preview'});
    if(run!==generation||!root.isConnected)return;
    renderPreview(payload,info,run,mappingForm);
    setState('ready','Review the converted rows and choose Import to save them.');
   }catch(e){if(run===generation){
    setState(e.reason==='offline'?'offline':'error','Could not preview this CSV',e.message);
    chooseAgain.hidden=e.reason==='offline'||!/^Row [0-9]+:/.test(e.message);
   }}
   finally{previewing=false;updatePreview();}
  });
 }
 function renderPreview(payload,info,run,mappingForm){
  const table=node('table','','history-trades'),head=node('thead'),headRow=node('tr'),body=node('tbody');
  for(const title of ['Trade ID','Symbol','Side','Opened (UTC)','Closed (UTC)','Net cash']){const th=node('th',title);th.scope='col';headRow.append(th);}
  head.append(headRow);
  for(const t of payload.trades){
   const item=node('tr');
   for(const value of [t.id,t.symbol,t.side,t.openedAt,t.closedAt,t.amount+' '+t.currency])item.append(node('td',value));
   body.append(item);
  }
  table.append(head,body);
  const wrap=node('div','','ws-table-wrap');wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label','Converted trades');wrap.append(table);
  const heading=node('h3','Check your import');heading.tabIndex=-1;
  result.append(heading,node('p',`${info.newCount} new · ${info.duplicateCount} already imported. Cash is kept as net cash. No R result is inferred.`),wrap);
  if(info.newCount===0){heading.focus();return;}
  const form=node('form','','ws-form');
  const verify=input('checkbox');verify.required=true;
  const go=action('Import '+info.newCount+(info.newCount===1?' trade':' trades'),'submit','primary');
  form.append(field('These are my completed trades and the cash amounts are net of fees.',verify),go);
  result.append(form);heading.focus();
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(saving||run!==generation||!verify.checked)return;
   if(!navigator.onLine){setState('offline','Reconnect before importing. Your preview is still here.');return;}
   saving=true;
   const motionRun=motion.begin({rows:payload.trades,trigger:go});
   const locked=[...chooser.elements,...mappingForm.elements];
   const states=locked.map(el=>Boolean(el.disabled));
   for(const el of locked)el.disabled=true;
   go.disabled=true;verify.disabled=true;setState('loading','Importing trades…','Waiting for the journal to confirm the batch.');
   try{
    const saved=await request(endpoint,'POST',{...payload,action:'import',confirm:true});
    chooser.reset();reset();
    setState('success',saved.saved>0?'Import complete':'No new trades',importReceipt(saved.saved,saved.duplicates));
    showHistory.hidden=!onViewHistory;
    if(saved.saved>0)motionRun.success({count:saved.saved,detail:saved.duplicates ? saved.duplicates + ' already in your journal' : 'Added to your journal'});
    else motionRun.stop('No new trades were added. These rows are already in your journal.');
    try{await onSaved();}catch{
     setState('success','Import confirmed',importReceipt(saved.saved,saved.duplicates)+' Reload Trade History to see the updated list.');
    }
   }catch(e){
    const reason=e.message||'Could not import this CSV. Try again.';
    motionRun.stop(reason);
    setState(e.reason==='offline'?'offline':'error',e.attemptedWrite?'Import not yet confirmed':'Could not import this CSV',reason);
   }
   finally{saving=false;go.disabled=false;verify.disabled=false;locked.forEach((el,i)=>{el.disabled=states[i];});}
  });
 }
 return () => {if(!saving)reset();};
}
