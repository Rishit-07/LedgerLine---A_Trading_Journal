import test from 'node:test';
import assert from 'node:assert/strict';
import {chatLinks} from '../../src/config/chat-links.mjs';

test('chat links retain source offsets and surrounding prose, including punctuation',()=>{
  const body='See (https://paper.example/notes_(trade)). More at www.ledgerline.dev/path, thanks.';
  const links=chatLinks(body);
  assert.deepEqual(links.map(x=>x.href),['https://paper.example/notes_(trade)','https://www.ledgerline.dev/path']);
  assert.deepEqual(links.map(x=>body.slice(x.start,x.end)),links.map(x=>x.label));
  assert.equal(chatLinks('First https://ledgerline.dev then http://www.market.example.').length,2);
});
test('chat URLs only recognize web links, not credentials, email, or other schemes',()=>{
  assert.deepEqual(chatLinks('mailto:ana@www.mail.example and javascript:call() and https://user:pwd@market.example'),[]);
  assert.equal(chatLinks('https://market.example/?name=%F0%9F%93%8A')[0].hostname,'market.example');
});
