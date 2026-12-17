import {validCashCurrency} from '../../../../src/config/trade-cash.js';

export const BROKER_CSV_BYTES=120_000;
const LIMIT=100;
const delimiters={comma:',',semicolon:';',tab:'\t'};
const columns=['id','symbol','side','open','close','net'];

export function parseBrokerCsv(text,separator) {
 const delimiter=delimiters[separator];
 if(!delimiter||typeof text!=='string'||text.includes('\uFFFD')||text.includes('\u0000'))
   throw new Error('Choose an uncorrupted UTF-8 CSV and its delimiter.');
 text=text.replace(/^\uFEFF/,'');
 const rows=[];
 let row=[],cell='',inQuote=false,closedQuote=false;
 function addField(){row.push(cell);cell='';closedQuote=false;}
 function addRow(){addField();if(row.some(part=>part.trim()))rows.push(row);row=[];}
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(inQuote){
   if(c!=='"')cell+=c;
   else if(text[i+1]==='"'){cell+='"';i++;}
   else{inQuote=false;closedQuote=true;}
  }else if(c===delimiter)addField();
  else if(c==='\r'||c==='\n'){
   if(c==='\r'&&text[i+1]==='\n')i++;
   addRow();
  }else if(c==='"'&&!cell&&!closedQuote)inQuote=true;
  else if(c==='"'||closedQuote)throw new Error('The CSV has invalid quotes. Try re-exporting the file.');
  else cell+=c;
  if(rows.length>LIMIT+1||row.length>70)throw new Error('Use at most 100 trades with no more than 70 columns per file.');
 }
 if(inQuote)throw new Error('A quoted CSV field was not closed.');
 addRow();
 const header=rows.shift()?.map(c=>c.trim())??[];
 if(header.length<columns.length||header.length>70||header.some(c=>c.length>120)||!rows.length||rows.length>LIMIT)
  throw new Error('Use a CSV with a header and 1–100 closed trades. Check the chosen delimiter.');
 for(const [i,data] of rows.entries())if(data.length!==header.length)
  throw new Error(`Row ${i+2}: column count doesn’t match the header. Check the delimiter and quoting.`);
 return {header,rows};
}

function timestamp(value,zone) {
 const m=/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d\d:\d\d)?$/i.exec(value);
 if(!m|| (zone==='embedded'?!m[5]:!!m[5]))throw new Error('use YYYY-MM-DD HH:mm[:ss] with the selected offset format');
 const local=m[1]+'T'+m[2]+':'+(m[3]??'00')+'.'+(m[4]??'').padEnd(3,'0');
 const civil=Date.parse(local+'Z');
 if(!Number.isFinite(civil)||new Date(civil).toISOString()!==local+'Z')throw new Error('invalid date or clock time');
 const offset=zone==='embedded'?m[5].toUpperCase():zone;
 if(!/^(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(offset))throw new Error('use a UTC offset between -14:00 and +14:00');
 return new Date(Date.parse(local+offset)).toISOString();
}
function amount(value,decimal) {
 const pattern=decimal==='comma'?/^[+-]?\d{1,12}(?:,\d{1,8})?$/:/^[+-]?\d{1,12}(?:\.\d{1,8})?$/;
 if(!pattern.test(value))throw new Error('net cash must be a plain signed number without currency symbols or thousands separators');
 return value.replace('+','').replace(',','.').replace(/^(-?)0+(?=\d)/,'$1');
}

export function mapBrokerCsv(parsed,settings) {
 const isIndex=i=>Number.isInteger(i)&&i>=0&&i<parsed.header.length;
 const mapping=settings.mapping;
 const selected=columns.map(k=>mapping[k]);
 if(mapping.currency!=null)selected.push(mapping.currency);
 if(!selected.every(isIndex)||new Set(selected).size!==selected.length)
   throw new Error('Choose a separate column for each field, or a single currency for the entire file.');
 if(!['dot','comma'].includes(settings.decimal)||!['stocks','options','futures','forex','crypto'].includes(settings.market))
  throw new Error('Choose the market and decimal format.');
 if(mapping.currency==null&&!validCashCurrency(settings.currency))throw new Error('Enter the currency as a three-letter code, such as USD.');
 return parsed.rows.map((row,i)=>{
  try{
   const field=k=>row[mapping[k]].trim();
   const sideValue=field('side').toLowerCase();
   const side=['buy','long'].includes(sideValue)?'long':['sell','short'].includes(sideValue)?'short':null;
   if(!side)throw new Error('side must be Buy, Sell, Long or Short');
   const id=field('id'),symbol=field('symbol').toUpperCase();
   if(!id||id.length>120||/[\p{C}]/u.test(id)||! /^[A-Z0-9][A-Z0-9 .:/_-]{0,47}$/.test(symbol))throw new Error('check the trade ID and symbol');
   const currency=mapping.currency==null?settings.currency:field('currency').toUpperCase();
   if(!validCashCurrency(currency))throw new Error('currency must be a supported three-letter code');
   const open=field('open'),close=field('close');
   if(!open)throw new Error('open time is missing');
   if(!close)throw new Error('close time is missing');
   const openedAt=timestamp(open,settings.offset),closedAt=timestamp(close,settings.offset);
   if(closedAt<openedAt)throw new Error('close time comes before open time');
   return {id,symbol,side,market:settings.market,openedAt,closedAt,amount:amount(field('net'),settings.decimal),currency};
  }catch(error){throw new Error(`Row ${i+2}: ${error.message}.`);}
 });
}
