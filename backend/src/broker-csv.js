import {createHash} from 'node:crypto';
import {readJson,send} from './http.js';
import {validCashCurrency} from '../../src/config/trade-cash.js';

const markets=new Set(['stocks','options','futures','forex','crypto']);
const fail=(status,message)=>Object.assign(new Error(message),{status});
const maxTrades=100;
const minDate=Date.UTC(2000,0,1);
const plainAmount=/^-?(?:0|[1-9]\d{0,11})(?:\.\d{1,8})?$/;
const canonicalAmount=value=>value.includes('.')?value.replace(/0+$/,'').replace(/\.$/,'').replace(/^-0$/,'0'):value.replace(/^-0$/,'0');

function iso(value,now) {
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))return false;
 const t=Date.parse(value);
 return Number.isFinite(t)&&t>=minDate&&t<=now&&new Date(t).toISOString()===value;
}

function keyFor(source,id) {
 const h=createHash('sha256').update(JSON.stringify(['ledgerline-closed-csv-v1',source,id])).digest('hex').slice(0,32);
 return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}

export function validateBrokerCsv(data,now=Date.now()) {
 const account=typeof data?.account==='string'?data.account.normalize('NFKC').trim().replace(/ +/g,' ').toLowerCase():'';
 if(!/^[\p{L}\p{N}][\p{L}\p{N} ._:/()-]{0,79}$/u.test(account))
  throw fail(400,'Enter a stable source name with an account alias, such as Firm A - Evaluation 1.');
 if(!Array.isArray(data?.trades)||!data.trades.length||data.trades.length>maxTrades)
  throw fail(400,'Import 1–100 closed trades at a time.');
 const ids=new Set();
 return data.trades.map((item,i)=>{
  const line=i+2;
  const id=typeof item?.id==='string'?item.id.trim():'';
  if(!id||id.length>120||/[\p{C}]/u.test(id))throw fail(400,`Row ${line}: enter a valid, stable closed-trade ID.`);
  if(ids.has(id))throw fail(400,`Row ${line}: this trade ID appears twice. Use one row per completed trade, not individual orders or fills.`);
  ids.add(id);
  const symbol=typeof item?.symbol==='string'?item.symbol.trim().toUpperCase():'';
  const {side,market,openedAt,closedAt,amount,currency}=item;
  if(!/^[A-Z0-9][A-Z0-9 .:/_-]{0,47}$/.test(symbol)||!['long','short'].includes(side)||!markets.has(market))
   throw fail(400,`Row ${line}: check symbol, side, and market.`);
  if(!iso(openedAt,now)||!iso(closedAt,now)||closedAt<openedAt)
   throw fail(400,`Row ${line}: check the open and close times (year 2000 onward, neither in the future).`);
  if(!validCashCurrency(currency)||typeof amount!=='string'||!plainAmount.test(amount))
   throw fail(400,`Row ${line}: enter net cash P&L and its three-letter currency, with at most 8 decimal places.`);
  return {line,key:keyFor(account,id),symbol,side,market,openedAt,closedAt,amount:canonicalAmount(amount),currency};
 });
}

function equivalent(prior,version) {
 return prior.broker_ref===null && prior.r_multiple===null && prior.symbol===version.symbol &&
  prior.market===version.market && prior.side===version.side &&
  new Date(prior.opened_at).toISOString()===version.openedAt &&
  new Date(prior.closed_at).toISOString()===version.closedAt &&
  typeof prior.cash_amount==='string' && canonicalAmount(prior.cash_amount)===version.amount && prior.cash_currency===version.currency;
}

async function newRows(db,uid,rows,{write}) {
 const {rows:existing}=await db.query(
  `SELECT client_request_id::text AS key,broker_ref,r_multiple,symbol,market,side,opened_at,closed_at,manual_cash->>'amount' AS cash_amount,manual_cash->>'currency' AS cash_currency
      FROM trades WHERE user_id=$1 AND client_request_id=ANY($2::uuid[])${write?' FOR SHARE':''}`,[uid,rows.map(item=>item.key)]);
 const byKey=new Map(existing.map(item=>[item.key,item]));
 return rows.filter(item=>{
  const old=byKey.get(item.key);
  if(!old)return true;
  if(!equivalent(old,item))throw fail(409,`Row ${item.line}: this source and trade ID already exist with different details. Nothing was changed. Review the existing trade or correct the CSV.`);
  return false;
 });
}

export function createBrokerCsvHandler(pool,authenticate,{clock=Date.now}={}) {
 return async (request,response)=>{
  const claims=await authenticate(request,response);
  if(!claims)return;
  const {data,error}=await readJson(request,120_000);
  if(error)return send(response,error,{error:'Choose a smaller, valid CSV batch.'});
  if(!['preview','import'].includes(data?.action))return send(response,400,{error:'Choose preview or import.'});
  let db;
  try{
   const rows=validateBrokerCsv(data,clock());
   if(data.action==='preview'){
    const fresh=await newRows(pool,claims.uid,rows,{write:false});
    return send(response,200,{newCount:fresh.length,duplicateCount:rows.length-fresh.length});
   }
   if(data.confirm!==true)throw fail(400,'Confirm these are your closed trades and the cash amounts are net of fees.');
   db=await pool.connect();
   await db.query('BEGIN');
   // Scoped to the authenticated journal; no CSV value changes the destination account.
   await db.query("SELECT pg_advisory_xact_lock(hashtextextended('broker-csv:' || $1,0))",[claims.uid]);
   const fresh=await newRows(db,claims.uid,rows,{write:true});
   if(fresh.length){
    const {rowCount}=await db.query(`INSERT INTO trades(user_id,client_request_id,symbol,market,side,opened_at,closed_at,manual_cash)
      SELECT $1,key,symbol,market,side,"openedAt","closedAt",jsonb_build_object('amount',amount,'currency',currency)
      FROM jsonb_to_recordset($2::jsonb) AS v(key uuid,symbol text,market text,side text,"openedAt" timestamptz,
       "closedAt" timestamptz,amount numeric,currency text)
      ORDER BY key
      ON CONFLICT (user_id,client_request_id) DO NOTHING`,[claims.uid,JSON.stringify(fresh)]);
    if(rowCount!==fresh.length) throw fail(409,'Another import changed this batch. Nothing was added. Preview and try again.');
   }
   await db.query('COMMIT');
   send(response,200,{saved:fresh.length,duplicates:rows.length-fresh.length});
  }catch(e){
   if(db)await db.query('ROLLBACK').catch(()=>{});
   if(e.status)return send(response,e.status,{error:e.message});
   console.error('Broker CSV import failed ('+(e.code??'unknown')+').');
   return send(response,503,{error:'The CSV could not be imported. No partial batch was saved. You can preview again safely.'});
  }finally{db?.release();}
 };
}
