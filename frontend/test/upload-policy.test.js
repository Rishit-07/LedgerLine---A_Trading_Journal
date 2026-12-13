import {describeUploadRules,matchesUploadAccept,uploadFileProblem,uploadFileType} from '../src/components/upload-policy.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';

test('upload policy permits extension-based files when OS omits their MIME type',()=>{
  const report={name:'history.CSV',type:'',size:80};
  assert.equal(matchesUploadAccept(report,'.html,.csv,text/csv'),true);
  assert.equal(uploadFileProblem(report,{accept:'.csv,text/csv',maxBytes:120000}),'');
});

test('upload policy preserves exact-MIME and wildcard allowlists',()=>{
  const image={name:'wrong.csv',type:'image/png',size:32};
  assert.equal(matchesUploadAccept(image,'image/*'),true);
  assert.equal(matchesUploadAccept(image,'image/jpeg,image/webp'),false);
  assert.equal(uploadFileProblem(image,{accept:'image/jpeg,image/webp'}),'CSV isn’t an accepted format.');
  assert.equal(matchesUploadAccept({...image,type:''},'image/png'),false);
  assert.equal(matchesUploadAccept(image,'*'),true);
});

test('upload rules expose actual distinct types and decimal limits',()=>{
  assert.equal(describeUploadRules('.htm,.html,.csv,.txt',1_500_000,5),'HTML, CSV, TXT · Up to 1.5 MB each · Up to 5 files');
  assert.equal(describeUploadRules('.csv,text/csv',120_000),'CSV · Up to 120 KB');
  assert.equal(describeUploadRules('image/jpeg,image/png,image/webp',2*1024*1024),'JPEG, PNG, WebP · Up to 2 MB');
});

test('empty, oversize and unsupported are distinct and empty can preserve a caller policy',()=>{
  const f={name:'event.jpg',type:'image/jpeg',size:0};
  assert.equal(uploadFileProblem(f,{accept:'image/jpeg'}),'This file is empty.');
  assert.equal(uploadFileProblem(f,{accept:'image/jpeg',allowEmpty:true}),'');
  assert.equal(uploadFileProblem({...f,size:3*1024*1024},{accept:'image/jpeg',maxBytes:2*1024*1024}),'This file exceeds the 2 MB limit.');
  assert.equal(uploadFileType({type:'application/pdf'}),'PDF');
});
