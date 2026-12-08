import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const file = new URL('../src/features/metatrader/mt5-wizard.js', import.meta.url);

test('pairing motion celebrates one matching terminal check-in, not code issuance or first trade', async () => {
  function node(tag, textContent, className) {
    return { tag, textContent, className, children:[], classList:{ replace(){} }, dataset:{}, isConnected:true,
      append(...children){ this.children.push(...children); }, setAttribute(){}, };
  }
  const button = (text, click) => ({ ...node('button',text), click });
  const effects = [];
  const createImportMotion = () => ({ element:node('aside'), begin(options){
    effects.push(['begin', options]);
    return { success(data){effects.push(['success', data]);}, stop(){effects.push(['stop']);} };
  }});
  let source = await readFile(file, 'utf8');
  source = source.replace(/^import .*;$/gm, '').replace('export function createMt5Wizard','function createMt5Wizard');
  const at = new Date().toISOString();
  const create = vm.runInNewContext(source+'\ncreateMt5Wizard', {
    node,button,createImportMotion,setTimeout:()=>1,clearTimeout:()=>{},
  });
  const wizard = create({
    requestCode:async ()=>({ pairingId:'target', code:'do-not-animate-this-code', expiresAt:new Date(Date.now()+60_000).toISOString() }),
    checkNow:async()=>{},
  });
  const flatten = (element) => [element, ...element.children.flatMap(flatten)];
  flatten(wizard.element).find(el=>el.textContent==='Connect MT5').click();
  flatten(wizard.element).find(el=>el.textContent==='Generate code').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(effects.map(([type])=>type),['begin']);
  assert.equal(effects[0][1].stream,false);
  assert.equal(effects[0][1].rows,undefined);
  assert.doesNotMatch(JSON.stringify(effects[0][1]), /do-not-animate-this-code/);

  wizard.update([{ id:'target', pairedAt:at },{ id:'another', lastSeenAt:at }],true);
  assert.deepEqual(effects.map(([type])=>type),['begin']);
  wizard.update([{ id:'target', pairedAt:at, lastSeenAt:at }],true);
  assert.deepEqual(effects.map(([type])=>type),['begin','success']);
  assert.equal(effects[1][1].title,'MT5 connected');
  assert.equal(effects[1][1].count,undefined);
  assert.ok(flatten(wizard.element).find(el=>el.textContent==='First trade not imported yet'));

  wizard.update([{ id:'target', pairedAt:at, lastSeenAt:at, firstTradeImportedAt:at }],true);
  assert.deepEqual(effects.map(([type])=>type),['begin','success']);
  assert.ok(flatten(wizard.element).find(el=>el.textContent==='First trade imported'));
});
