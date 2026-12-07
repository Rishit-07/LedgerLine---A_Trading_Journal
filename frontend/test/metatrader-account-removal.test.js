import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {afterAccountRemoval} from '../src/features/metatrader/accounts.js';

const original={
 accounts:[{id:'7',login:'101'},{id:'8',login:'202'}],
 batches:[{id:'11',accountLogin:'101'},{id:'12',accountLogin:'202'}],
 links:[{id:'19'}],
};
test('confirmed broker deletion immediately removes only that account and its imports from view',()=>{
 const updated=afterAccountRemoval(original,{kind:'account',id:'7',login:'101'});
 assert.deepEqual(updated.accounts,[original.accounts[1]]);
 assert.deepEqual(updated.batches,[original.batches[1]]);
 assert.strictEqual(updated.links,original.links);
 assert.equal(original.accounts.length,2);
 assert.equal(afterAccountRemoval(updated,{kind:'account',id:'8',login:'202'}).accounts.length,0);
});
test('confirming an import deletion leaves the broker account in the list',()=>{
 const updated=afterAccountRemoval(original,{kind:'batch',id:'11'});
 assert.deepEqual(updated.batches,[original.batches[1]]);
 assert.strictEqual(updated.accounts,original.accounts);
});
test('broker confirmation displays the quoted phrase as a label, not a disappearing placeholder',async()=>{
 const source=await readFile(new URL('../src/features/metatrader/accounts.js',import.meta.url),'utf8');
 assert.match(source,/el\('label', 'Type “' \+ typed \+ '” to confirm\.'\)/);
 assert.doesNotMatch(source,/input\.placeholder = typed/);
});
