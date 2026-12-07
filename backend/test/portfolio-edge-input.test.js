import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createWorkspaceApi } from '../src/workspace.js';

test('portfolio writes preserve emoji and refuse an oversized bio before changing SQL state', async () => {
  const mutations = [];
  const pool = {query: async (sql,params) => {
    assert.match(sql,/INSERT INTO portfolios/);
    mutations.push(params);
    return {rows:[{displayName:params[3],about:params[4]}]};
  }};
  const { workspace } = createWorkspaceApi(pool,async()=>({uid:'owner'}));
  const base={action:'customize',displayName:'👩🏽‍💻 🇮🇳',about:'',headline:'',design:'marginalia'};
  async function post(values) {
    const request = Readable.from([Buffer.from(JSON.stringify({...base,...values}))]);
    Object.assign(request,{url:'/api/workspace?page=portfolio',method:'POST',headers:{'content-type':'application/json'}});
    let status, data;
    await workspace(request,{writeHead:code=>{status=code;},end:body=>{data=JSON.parse(body);}});
    return {status,data};
  }
  const oversize = await post({about:'word '.repeat(5000)});
  assert.equal(oversize.status,400);
  assert.match(oversize.data.error,/Keep your bio to 1,000 characters/);
  assert.deepEqual(mutations,[]);
  const accepted = await post({about:'x'.repeat(1000)});
  assert.equal(accepted.status,200);
  assert.equal(accepted.data.portfolio.displayName,base.displayName);
  assert.equal(accepted.data.portfolio.about.length,1000);
  assert.equal(mutations.length,1);
});
