import assert from 'node:assert/strict';
import test from 'node:test';
import { appendFormattedText, formattedParts, normalizeHashtag } from '../../frontend/src/features/community/formatted-text.js';

test('formatted community copy preserves lines and punctuation without parsing HTML or unsafe URLs',()=>{
  assert.deepEqual(formattedParts('Line 1\n(https://example.org/path_(ok)). #Trading\nwww.example.org!'),[
    {value:'Line 1\n('},{value:'https://example.org/path_(ok)',href:'https://example.org/path_(ok)'},
    {value:').'}, {value:' '},{value:'#Trading',tag:'trading'},
    {value:'\n'},{value:'www.example.org',href:'https://www.example.org/'},{value:'!'},
  ]);
  for(const value of ['<img src=x onerror=alert(1)>','javascript:alert(1)','data:text/html,evil','http://foo@example.org','foo#inline','##heading','#'+'a'.repeat(51)]){
    assert.deepEqual(formattedParts(value),[{value}]);
  }
  assert.deepEqual(formattedParts('https://example.org/#risk'),[{value:'https://example.org/#risk',href:'https://example.org/#risk'}]);
  assert.equal(normalizeHashtag('#Cafe\u0301'),'café');
});

test('formatted copy uses safe DOM links and optionally highlights private tags without navigation',()=>{
  const output=[];
  const parent={ownerDocument:{createElement(tag){return {tag};}},classList:{add(){}},append(item){output.push(item);}};
  appendFormattedText(parent,'<b>\n#Private https://example.org',{hashtags:false});
  assert.equal(output[0],'<b>\n');
  assert.deepEqual(output[1],{tag:'span',textContent:'#Private',className:'formatted-hashtag'});
  assert.equal(output[3].rel,'noopener noreferrer ugc');
  assert.equal(output[3].href,'https://example.org/');
});
