import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {test} from 'node:test';
import {clubPresenceTtl,createClubPresenceHandler,createClubPresenceStore} from '../src/club-presence.js';

const a='00000000-0000-0000-0000-000000000001';
const b='00000000-0000-0000-0000-000000000002';
const v1='00000000-0000-0000-0000-000000000011';
const v2='00000000-0000-0000-0000-000000000012';

test('ephemeral markers are room-specific, expire, and cannot be cleared by a previous visit',()=>{
  let time=0;
  const store=createClubPresenceStore({now:()=>time,limit:2});
  store.heartbeat('m',a,v1);
  assert.deepEqual(store.online(a,['m','other']),['m']);
  assert.deepEqual(store.online(b,['m']),[]);
  store.heartbeat('m',b,v2);
  store.clear('m',a,v1);
  assert.deepEqual(store.online(b,['m']),['m']);
  store.clear('m',b,v1);
  assert.deepEqual(store.online(b,['m']),['m']);
  time=clubPresenceTtl;
  assert.deepEqual(store.online(b,['m']),[]);
  store.heartbeat('x',a,v1);
  store.heartbeat('y',a,v1);
  store.heartbeat('z',a,v1);
  assert.deepEqual(store.online(a,['x','y','z']),['y','z']);
});

test('only authenticated current members can report or read roster-scoped presence',async()=>{
  const roster=new Map([[a,new Set(['amy','bob'])],[b,new Set(['chloe'])]]);
  const sharing=new Set();
  const pool={query:async(sql,[room,uid,ids])=>{
    if(sql.startsWith('SELECT EXISTS'))return {rows:[{enabled:sharing.has(room)}]};
    if(sql.startsWith('INSERT')){sharing.add(room);return {rows:[]};}
    if(sql.startsWith('DELETE')){sharing.delete(room);return {rows:[]};}
    assert.match(sql,/JOIN viewer v USING\(club_id\)/);
    const allowed=roster.get(room)?.has(uid)===true;
    return {rows:[{allowed,sharing:sharing.has(uid),ids:allowed?ids.filter(id=>roster.get(room).has(id)&&sharing.has(id)):[]}]};
  }};
  const handler=createClubPresenceHandler(pool,async(req,res)=>{
    if(req.uid)return {uid:req.uid};
    res.writeHead(401);res.end('{}');
  });
  const call=async(uid,input)=>{
    const req=Readable.from([Buffer.from(JSON.stringify(input))]);
    req.uid=uid;req.headers={'content-type':'application/json'};
    let status,body;
    await handler(req,{writeHead(code){status=code;},end(value){body=JSON.parse(value);}});
    return [status,body];
  };
  const poll=(uid,club,action,ids=[],visit=v1)=>call(uid,{club,action,visit,ids});
  assert.equal((await poll(null,a,'read',['amy']))[0],401);
  assert.equal((await poll('chloe',a,'online',['amy']))[0],403);
  assert.deepEqual(await poll('amy',a,'read',['amy','bob','chloe']),[200,{online:[]}]);
  assert.deepEqual(await call('bob',{action:'get_preference'}),[200,{enabled:false}]);
  assert.deepEqual(await poll('bob',a,'online',['bob']),[200,{online:[]}]);
  assert.deepEqual(await call('bob',{action:'set_preference',enabled:'true'}),[400,{error:'Choose whether to show your online status.'}]);
  assert.deepEqual(await call('bob',{action:'set_preference',enabled:true,uid:'amy'}),[200,{enabled:true}]);
  assert.deepEqual(await call('amy',{action:'get_preference'}),[200,{enabled:false}]);
  assert.deepEqual(await poll('bob',a,'online',['bob']),[200,{online:['bob']}]);
  assert.deepEqual(await poll('amy',a,'read',['amy','bob','chloe','bob']),[200,{online:['bob']}]);
  assert.equal((await poll('amy',a,'read',Array(81).fill('bob')))[0],400);
  assert.deepEqual(await call('bob',{action:'set_preference',enabled:false}),[200,{enabled:false}]);
  assert.deepEqual(await poll('amy',a,'read',['bob']),[200,{online:[]}]);
  await call('bob',{action:'set_preference',enabled:true});
  assert.deepEqual(await poll('amy',a,'read',['bob']),[200,{online:[]}]);
  await poll('bob',a,'online',['bob']);
  roster.get(a).delete('bob');
  assert.deepEqual(await poll('amy',a,'read',['bob']),[200,{online:[]}]);
  assert.deepEqual(await poll('bob',a,'clear'),[200,{online:[]}]);
  roster.get(a).add('bob');
  assert.deepEqual(await poll('amy',a,'read',['bob']),[200,{online:[]}]);
});
