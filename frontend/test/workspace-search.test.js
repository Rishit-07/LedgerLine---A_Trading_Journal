import test from 'node:test';
import assert from 'node:assert/strict';
import { rankWorkspacePages } from '../src/pages/workspace-search.js';

const pages = [
  {path:'/dashboard',label:'Dashboard'},
  {path:'/mentor/join',label:'Join a mentor'},
  {path:'/journal',label:'Trade journal'},
  {path:'/history',label:'Trade history'},
  {path:'/calendar',label:'Trading calendar'},
  {path:'/messages',label:'Messages'},
  {path:'/people',label:'People'},
  {path:'/settings',label:'Settings'},
  {path:'/subscriptions',label:'Subscriptions'},
];

const paths = query => rankWorkspacePages(pages,query).map(({path})=>path);

test('page finder keeps browse order and prioritizes exact titles and prefixes over aliases',()=>{
  assert.deepEqual(rankWorkspacePages(pages,'  '),pages);
  assert.deepEqual(paths('   trade   journal '),['/journal']);
  assert.deepEqual(paths('TRADE'),['/journal','/history','/people']);
});
test('page finder accepts familiar alternate names and multiword searches',()=>{
  assert.deepEqual(paths('billing'),['/subscriptions']);
  assert.deepEqual(paths('broker mt5'),['/settings']);
  assert.deepEqual(paths('trade review'),['/history']);
  assert.deepEqual(paths('does not exist'),[]);
});
