import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const chat = readFileSync(new URL('../src/features/chat/page.js', import.meta.url), 'utf8');
const view = chat.slice(chat.indexOf('  function voiceCard('),chat.indexOf('  /* ---------- composer ---------- */'));
const compose = chat.slice(chat.indexOf('  function composer('),chat.indexOf('  async function toggleRecord('));
const capture = chat.slice(chat.indexOf('  async function toggleRecord('));

test('Messages mounts the shared glow last and starts native playback with the existing blob',()=>{
  assert.match(compose,/ch-compose ll-voice-host/);
  assert.match(compose,/form\.append\(meter,row,glow\.element\)/);
  assert.match(view,/ch-voice-card/);
  const watch = view.indexOf('glow.watchAudio(player,{blob})');
  assert.ok(watch > view.indexOf('box.replaceChildren(label,duration,player,glow.element)'));
  assert.ok(watch < view.indexOf('player.play()'));
  assert.match(view,/unwatch\?\.\(\)/);
  assert.match(view,/URL\.revokeObjectURL\(url\)/);
});

test('Messages measures the real mic and cancels without dispatching if the record did not stop normally',()=>{
  assert.match(capture,/getUserMedia\(\{audio:true\}\)/);
  assert.match(capture,/glow\.setStream\(stream\)/);
  assert.match(capture,/glow\.setState\('listening'\)/);
  assert.match(capture,/glow\.setState\('thinking'\)/);
  assert.match(capture,/if\(!stopping\|\|!active\(\)\|\|!blob\.size\)/);
  assert.match(capture,/if\(pageEnded\|\|!page\.isConnected\)return;[\s\S]*?kind:'voice'/);
  assert.doesNotMatch(capture,/drafts\.delete/);
  assert.match(chat,/addEventListener\('pagehide',suspendVoicePage/);
  assert.match(chat,/signal\?\.addEventListener\('abort',endVoicePage/);
});

function fakeVoiceSession(extra={}){
  const log=[], submitted=[];
  let now=10_000, pulse;
  const meter={hidden:true},duration={textContent:'0:00'};
  const text={placeholder:'Type your message…',value:'Keep this draft'};
  const track=new EventTarget();track.stop=()=>log.push('track stopped');
  const stream={getTracks:()=>[track]};
  class Recorder {
    constructor(){this.state='inactive';this.mimeType='audio/webm';}
    start(){this.state='recording';log.push('recording');}
    stop(){
      this.state='inactive';
      queueMicrotask(()=>{
        now+=5000; // A delayed encoder/stop event is not recording time.
        this.ondataavailable?.({data:new Blob(['speech'])});
        this.onstop?.();
      });
    }
  }
  const control={isConnected:true,disabled:false,replaceChildren(){},classList:{add(){},remove(){}},setAttribute(){}};
  const form={};
  const glow={setState:value=>log.push(value),setStream:value=>log.push(value),reset:()=>log.push('reset')};
  const context=createContext({
    log, submitted, syncComposer(){control.disabled= Boolean(context.recording && !context.recording.ready);},refreshComposer(){}, current:'chat-a',pageEnded:false,page:{isConnected:true},recording:null,
    navigator:{mediaDevices:{getUserMedia:async()=>stream}},MediaRecorder:Recorder,AbortController,Blob,
    setTimeout,clearTimeout,setInterval:callback=>{pulse=callback;return 1;},clearInterval:()=>{pulse=undefined;},
    performance:{now:()=>now},MIN_VOICE_MS:650,MAX_VOICE_BYTES:1.5*1024*1024,stopTracks:s=>s?.getTracks().forEach(t=>t.stop()),sends:new Set(),
    replies:new Map([['chat-a',{id:'reply-a'}]]),MAX_VOICE_SECONDS:120,historyView:null,searchOpen:false,
    say:x=>log.push(x),svg:()=>null,fail:e=>log.push(e.message),main:{querySelector:()=>null},
    paintThread:async()=>{},refreshList:async()=>{},toBase64:async()=> 'dm9pY2U=',
    request:async(path,method,body)=>submitted.push({path,method,body}),...extra,
  });
  runInContext(capture.slice(0,capture.indexOf('\n  paintList();')), context);
  return {context,control,glow,ui:{form,meter,duration,text},advance(ms){now+=ms;pulse?.();},log,submitted,track,stream, t:{id:'chat-a',repliesEnabled:true}};
}

test('normal Stop sends once to the original conversation and releases the mic before upload', async()=>{
  const x=fakeVoiceSession();
  await x.context.toggleRecord(x.control,x.t,x.glow,x.ui);
  assert.equal(x.context.recording!==null,true);
  assert.ok(x.log.includes(x.stream));
  assert.equal(x.ui.meter.hidden,false);
  assert.equal(x.ui.text.placeholder,'');
  assert.equal(x.ui.text.value,'Keep this draft');
  x.advance(2260);
  assert.equal(x.ui.duration.textContent,'0:02');
  x.context.recording.stop();
  x.context.recording.stop();
  await new Promise(setImmediate);
  assert.equal(x.submitted.length,1);
  assert.equal(x.submitted[0].body.id,'chat-a');
  assert.equal(x.submitted[0].body.replyTo,'reply-a');
  assert.equal(x.submitted[0].body.seconds,2);
  assert.equal(x.ui.meter.hidden,true);
  assert.equal(x.ui.text.placeholder,'Type your message…');
  assert.equal(x.ui.text.value,'Keep this draft');
  assert.ok(x.log.includes('Voice message sent.'));
  assert.ok(x.log.indexOf('track stopped')<x.log.indexOf('Sending voice message…'));
  assert.equal(x.context.recording,null);
});

test('disconnect stops capture without sending and late permissions are discarded after navigation',async()=>{
  let resolvePermission;
  const x=fakeVoiceSession({navigator:{mediaDevices:{getUserMedia:()=>new Promise(resolve=>{resolvePermission=resolve;})}}});
  const waiting=x.context.toggleRecord(x.control,x.t,x.glow,x.ui);
  x.context.recording.cancel();
  x.context.page.isConnected=false;
  resolvePermission(x.stream);
  await waiting;
  assert.ok(x.log.includes('track stopped'));
  assert.equal(x.submitted.length,0);
  const y=fakeVoiceSession();
  await y.context.toggleRecord(y.control,y.t,y.glow,y.ui);
  y.track.dispatchEvent(new Event('ended'));
  await new Promise(setImmediate);
  assert.ok(y.log.includes('track stopped'));
  assert.equal(y.context.recording,null);
  assert.equal(y.submitted.length,0);
});

test('an accidental tap or denied mic does not post an empty voice note',async()=>{
  const quick=fakeVoiceSession();
  await quick.context.toggleRecord(quick.control,quick.t,quick.glow,quick.ui);
  quick.advance(120);
  quick.context.recording.stop();
  await new Promise(setImmediate);
  assert.equal(quick.submitted.length,0);
  assert.match(quick.log.at(-1),/too short/);
  assert.equal(quick.ui.meter.hidden,true);
  const denied=fakeVoiceSession({navigator:{mediaDevices:{async getUserMedia(){
    throw new DOMException('Denied','NotAllowedError');
  }}}});
  await denied.context.toggleRecord(denied.control,denied.t,denied.glow,denied.ui);
  assert.equal(denied.submitted.length,0);
  assert.match(denied.log.at(-1),/Allow it in your browser/);
  assert.equal(denied.control.disabled,false);
  assert.equal(denied.ui.text.placeholder,'Type your message…');
});

test('thread updates reuse a visible playing card and leave periodic reads enabled',()=>{
  const poll=chat.slice(chat.indexOf('async function paintThread(force)'),chat.indexOf('const canDelete='));
  assert.doesNotMatch(poll,/recording\)return|activePlayback|loadingVoices/);
  assert.match(chat,/clearVoiceView\(Boolean\(heldComposer\),currentView\.messages\)/);
  assert.match(chat,/!visible\.has\(id\)\|\|visible\.get\(id\)\.file_id!==player\.file/);
  assert.match(view,/if\(existing\)return existing\.box/);
  assert.match(compose,/duration\.setAttribute\('role','timer'\)/);
});

test('composer only exposes Send for trimmed drafts and never hides a live recorder',()=>{
  const controls={
    '.ch-input':{value:''}, '.ch-send':{},
    '[data-chat-control=attach]':{}, '[data-chat-control=camera]':{}, '[data-chat-control=mic]':{},
  };
  const [text,send,attach,camera,mic]=Object.values(controls);
  let pending=false,exhausted=false;
  const form={dataset:{chatId:'demo'},querySelector:s=>controls[s],hasAttribute:name=>name==='data-media-pending'?pending:name==='data-request-exhausted'&&exhausted};
  const reveals=[];
  const context=createContext({recording:null,sends:new Set(),revealComposerGlyph:control=>reveals.push(control)});
  const sync=chat.slice(chat.indexOf('  function syncComposer('),chat.indexOf('  function composer('));
  runInContext(sync,context);
  function assertControls(value,shown,disabled=[]){
    text.value=value;
    context.syncComposer(form);
    const tools={attach,camera,mic,send};
    assert.deepEqual(Object.keys(tools).filter(k=>!tools[k].hidden),shown);
    assert.deepEqual(shown.filter(k=>tools[k].disabled),disabled);
  }
  assertControls('', ['attach','camera','mic']);
  assertControls('  \n  ', ['attach','camera','mic']);
  assertControls('Draft', ['attach','send']);
  assert.deepEqual(reveals,[send]);
  assertControls('More text', ['attach','send']);
  assert.deepEqual(reveals,[send]);
  context.recording={form,ready:false};
  assertControls('', ['attach','mic'], ['attach','mic']);
  context.recording.ready=true;
  assertControls('Typed while recording', ['attach','mic'], ['attach']);
  context.recording=null;
  assertControls('Typed while recording', ['attach','send']);
  context.sends.add('demo');
  assertControls('Typed while recording', ['attach','send'], ['attach','send']);
  assert.equal(text.readOnly,true);
  context.sends.clear();
  pending=true;
  assertControls('', ['attach','camera','mic','send'], ['attach','camera','mic','send']);
  assertControls('Text is permitted', ['attach','send'], ['attach']);
  exhausted=true;
  assertControls('Draft retained', ['attach','send'], ['attach','send']);
  assert.equal(text.readOnly,true);
  exhausted=false;
  delete controls['[data-chat-control=mic]'];
  assert.doesNotThrow(()=>context.syncComposer(form));
});

test('the image-only picker and regular attachments use the same chat upload endpoint',()=>{
  const typeHelper=chat.slice(chat.indexOf('const CAMERA_TYPES='),chat.indexOf('const FILE_TYPES='));
  const photo=runInContext(typeHelper+'isChatPhoto',createContext({}));
  assert.equal(photo({name:'new photo',type:'image/jpeg'}),true);
  assert.equal(photo({name:'from device.JPG',type:''}),true);
  assert.equal(photo({name:'fake.jpg',type:'application/pdf'}),false);
  assert.equal(photo({name:'mobile.HEIC',type:'image/heic'}),false);
  assert.match(compose,/photo\.accept=CAMERA_TYPES/);
  assert.match(compose,/setAttribute\('capture','environment'\)/);
  assert.match(compose,/file\.addEventListener\('change',\(\)=>void sendAttachment\(file,false\)\)/);
  assert.match(compose,/photo\.addEventListener\('change',\(\)=>void sendAttachment\(photo,true\)\)/);
  const helper=compose.slice(compose.indexOf('async function sendAttachment'));
  assert.match(helper,/if\(!f\|\|sends\.has/);
  assert.match(helper,/request\('\/api\/chat','POST',\{action:'send',id:t.id,kind:'file'/);
});
