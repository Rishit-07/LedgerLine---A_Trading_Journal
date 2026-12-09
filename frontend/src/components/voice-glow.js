import './voice-glow.css';

const darkColors = [
  [249,95,145], [255,177,79], [82,231,166], [56,221,255],
  [132,148,255], [255,82,198], [255,129,158],
];
// The same hues use darker ink on light surfaces. Whitening the cores made
// cyan, amber and green read as glare rather than distinct shapes.
const lightColors = [
  [172,38,86], [157,76,5], [0,111,70], [0,100,153],
  [67,79,197], [163,39,126], [180,57,91],
];
const themes = { idle:0, thinking:1, listening:2, speaking:3 };
const clamp = v => Math.min(1,Math.max(0,v));
const mix = (a,b,t) => a+(b-a)*t;
const handle = typeof window === 'undefined' ? null : window;
let sharedContext, readers = 0, idleTimer;

function openGraph() {
  clearTimeout(idleTimer);
  const Context = handle?.AudioContext ?? handle?.webkitAudioContext;
  if (!Context) return null;
  if (!sharedContext || sharedContext.state === 'closed') sharedContext = new Context();
  return sharedContext;
}
function closeUnusedGraph() {
  clearTimeout(idleTimer);
  if (readers || !sharedContext) return;
  idleTimer = setTimeout(() => {
    if (readers || !sharedContext) return;
    const context = sharedContext;
    sharedContext = null;
    void context.close().catch(() => {});
  }, 1000);
}

// Drop background noise, but leave headroom for normal speech. A linear boost
// pinned every louder syllable to the same height before the sentence ended.
const meterLevel = rms => Number.isFinite(rms) ? clamp(Math.log1p(12*Math.max(0,rms-.012))/Math.log1p(12*.36)) : 0;

// PCM stays in local memory and is never recorded, uploaded or connected to speakers here.
export function voiceLevel(samples) {
  if (!samples?.length) return 0;
  let energy = 0;
  for (const x of samples) energy += x*x;
  const rms = Math.sqrt(energy/samples.length);
  return meterLevel(rms);
}
// A small local playback envelope for browsers without media-element capture.
export function voiceEnvelope(samples, sampleRate) {
  if (!samples?.length || !Number.isFinite(sampleRate) || sampleRate < 1000) return new Float32Array();
  const step=Math.round(sampleRate/40), values=new Float32Array(Math.ceil(samples.length/step));
  for(let i=0;i<values.length;i++){
    const end=Math.min(samples.length,(i+1)*step);
    let sum=0,n=0;
    for(let j=i*step;j<end;j+=2){sum+=samples[j]*samples[j];n++;}
    values[i]=meterLevel(Math.sqrt(sum/n));
  }
  return values;
}
function palette(colors, pos) {
  const ix = clamp(pos)*(colors.length-1);
  const i = Math.min(Math.floor(ix),colors.length-2);
  const a = colors[i], b = colors[i+1];
  return a.map((value,j) => Math.round(mix(value,b[j],ix-i)));
}
function paint(ctx,w,h,ms,level,state,colors) {
  ctx.clearRect(0,0,w,h);
  const thinking = state === 'thinking';
  const t = ms / 1000;
  const focal = thinking ? .5+.34*Math.sin(t*2.7) : .51+.072*Math.sin(t*2.3);
  const lastY = h-1.5;
  const dxStep = Math.max(3.05,Math.min(5.6,w/118)), dy = 2.9;
  const maxJ = Math.ceil(h/dy);
  for (let x=3,jcol=0; x<w-3; x+=dxStep,jcol++) {
    const f = x/w;
    const profile = Math.exp(-(((f-focal)/(thinking ? .137 : .30))**2));
    const bump1 = Math.exp(-(((f-(focal-.105+.04*Math.sin(t*4.3)))/.145)**2));
    const bump2 = Math.exp(-(((f-(focal+.13+.045*Math.cos(t*3.7)))/.16)**2));
    const span = thinking ? profile*(5+10*profile)
      : profile*(3+7*level) + h*.79*level*(bump1*(.62+.26*Math.sin(t*4.2+f*12))+bump2*.78);
    const shift = clamp(f+.08*Math.sin(t*2.6+f*10));
    const color = palette(colors,shift).join(',');
    for (let k=0;k<maxJ;k++){
      const fromBottom = k*dy;
      const gain = clamp((span-fromBottom)/7);
      if (gain<.01) break;
      const shimmer = .80+.20*Math.sin(t*8.1+jcol*.58+k*.60)**2;
      const opacity = gain*profile*shimmer*(.45+.52*(1-fromBottom/(span+1)));
      if (opacity<.016) continue;
      const colorAlpha = clamp(opacity*1.48);
      const px = x+(k%2===0 ? -.27 : .78);
      const py = lastY-fromBottom+.30*Math.sin(jcol*1.56+k*.88);
      const r=.82+(.46*opacity+level*.10);
      // Keep the staggered geometry, but leave more clear space around each core.
      ctx.fillStyle = 'rgba('+color+','+(colorAlpha*.10)+')';
      ctx.fillRect(px-r-.55,py-r-.45,2*r+1.1,2*r+.9);
      ctx.fillStyle = 'rgba('+color+','+colorAlpha+')';
      ctx.beginPath(); ctx.ellipse(px,py,r,r*.9,0,0,Math.PI*2); ctx.fill();
    }
  }
}

/** Decorative, input-agnostic voice glow. The caller owns microphone permission, playback and accessible text. */
export function createVoiceGlow() {
  const element = document.createElement('span');
  element.className = 'll-voice-glow';
  element.setAttribute('aria-hidden','true');
  element.hidden = true;
  const canvas = document.createElement('canvas');
  element.append(canvas);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let state = 'idle', ctx, frame = 0, disposed = false, input, analyser, buffer, graph, watch, playback;
  let amp = 0, incident = 0, eventAt = 0, began = 0, last = 0;
  let w = 0, h = 0;
  function detach() {
    try { input?.disconnect(); analyser?.disconnect(); } catch { /* Already disconnected */ }
    if (graph) readers--;
    input = analyser = buffer = graph = null;
    closeUnusedGraph();
  }
  function clear() {
    cancelAnimationFrame(frame); frame=0;
    if (ctx) ctx.clearRect(0,0,w,h);
    amp=incident=eventAt=last=0;
  }
  function schedule() {
    if (!frame && !motion.matches && !disposed && state !== 'idle' && element.isConnected)
      frame=requestAnimationFrame(draw);
  }
  function draw(ms) {
    frame=0;
    if (disposed || state === 'idle') return;
    if (!element.isConnected) { reset(); return; }
    if (motion.matches) { detach(); clear(); delete element.dataset.measured; return; }
    if (!ctx) {
      try { ctx = canvas.getContext('2d'); } catch { /* CSS still indicates the state */ }
      if (!ctx) return;
    }
    const naturalW = element.clientWidth, naturalH = element.clientHeight;
    if (!naturalW || !naturalH) return;
    // Use the painted size, including LedgerLine's desktop CSS zoom, to avoid
    // letting the browser resample a canvas sized only from unzoomed CSS pixels.
    const bounds = element.getBoundingClientRect();
    const ratio = Math.min(3,window.devicePixelRatio || 1);
    const pixelW = Math.max(1,Math.round(bounds.width*ratio));
    const pixelH = Math.max(1,Math.round(bounds.height*ratio));
    if (w!==naturalW || h!==naturalH || canvas.width!==pixelW || canvas.height!==pixelH) {
      w=naturalW; h=naturalH;
      canvas.width=pixelW;canvas.height=pixelH;
      ctx.setTransform(pixelW / w,0,0,pixelH / h,0,0);
    }
    const measured = graph?.state === 'running' && analyser && buffer;
    let volume=0;
    if (measured) {
      analyser.getFloatTimeDomainData(buffer);
      volume=voiceLevel(buffer);
    } else if (playback?.levels?.length && !playback.audio.paused && !playback.audio.ended) {
      volume=playback.levels[Math.floor(playback.audio.currentTime*40)] ?? 0;
    } else if (incident) volume=incident*Math.exp(-(ms-eventAt)/210);
    const audioActive = playback?.levels?.length && !playback.audio.paused && !playback.audio.ended;
    const dt=last ? Math.min(75,ms-last) : 16;
    last=ms;
    amp=mix(amp,volume,1-Math.exp(-dt/(volume>amp ? 29 : 133)));
    if (state==='thinking' || measured || audioActive || amp>.014 || (incident && ms-eventAt < 780)) {
      element.dataset.measured = '';
      const colors = document.documentElement.classList.contains('dark') ? darkColors : lightColors;
      paint(ctx,w,h,ms-began,amp,state,colors);
    } else {
      delete element.dataset.measured;
      ctx.clearRect(0,0,w,h);
    }
    if (state==='thinking' || graph || audioActive || incident && ms-eventAt<800 || amp>.014) schedule();
  }
  function setState(next) {
    if (disposed) return;
    if (!Object.hasOwn(themes,next) || next==='idle') { reset(); return; }
    if (state!==next) {
      state=next; amp=incident=0; last=0;
      began=performance.now();
      if (next==='thinking') detach();
    }
    element.dataset.state=state;
    element.hidden=false;
    schedule();
  }
  function setStream(stream) {
    if (disposed || motion.matches) return;
    detach();
    if (!stream?.getAudioTracks?.().length) return;
    let context, source, tap;
    try {
      context=openGraph();
      if (!context) return;
      source=context.createMediaStreamSource(stream);
      tap=context.createAnalyser();
      tap.fftSize=1024;
      tap.smoothingTimeConstant=.2;
      source.connect(tap);
      readers++;
      input=source;analyser=tap;buffer=new Float32Array(tap.fftSize);graph=context;
      if (context.state==='suspended')void context.resume().catch(()=>{});
    } catch { try { source?.disconnect(); tap?.disconnect(); } catch {} closeUnusedGraph(); }
    schedule();
  }
  // captureStream adds a read-only branch where supported. It never reroutes audio,
  // so native controls, volume, and playback still work with no analyser.
  function watchAudio(audio, {blob} = {}) {
    watch?.();
    const events = new AbortController();
    const session = {audio, levels:null};
    playback=session;
    let captured, decoded=false;
    async function decode() {
      if (decoded || !blob?.arrayBuffer) return;
      decoded=true;
      let lease = false;
      try {
        const context=openGraph();
        if (!context) return;
        readers++; lease=true;
        const bytes=await blob.arrayBuffer();
        if (events.signal.aborted) return;
        const waveform=await context.decodeAudioData(bytes);
        if (events.signal.aborted || playback!==session) return;
        session.levels=voiceEnvelope(waveform.getChannelData(0),waveform.sampleRate);
        if(!audio.paused&&!audio.ended)schedule();
      } catch { /* Native playback and the static glow still work. */ }
      finally { if(lease)readers--; closeUnusedGraph(); }
    }
    function play() {
      setState('speaking');
      if (motion.matches || graph) return;
      try {
        if (!captured?.getAudioTracks().some(track=>track.readyState==='live')){
          const getStream=audio.captureStream ?? audio.mozCaptureStream;
          captured=getStream?.call(audio);
        }
        if(captured?.getAudioTracks().some(track=>track.readyState==='live')){setStream(captured);return;}
      } catch { /* Fall back to the envelope from the existing audio file. */ }
      void decode();
    }
    function stop() {
      reset();
      for(const track of captured?.getTracks() ?? []) track.stop();
      captured=undefined;
    }
    function clearWatch() {
      if(events.signal.aborted)return;
      events.abort();
      if (watch===clearWatch) {watch=undefined;playback=undefined;stop();}
    }
    watch=clearWatch;
    for (const name of ['play','playing']) audio.addEventListener(name,play,{signal:events.signal});
    for (const name of ['pause','ended','emptied','error']) audio.addEventListener(name,stop,{signal:events.signal});
    if(!audio.paused&&!audio.ended)play();
    return clearWatch;
  }
  function pulse(level=.6) {
    if (disposed || state==='idle' || motion.matches || !Number.isFinite(level)) return;
    incident=clamp(level);eventAt=performance.now();schedule();
  }
  function reset() {
    state='idle';element.hidden=true;delete element.dataset.state;delete element.dataset.measured;
    detach();clear();
  }
  function dispose() {
    if (disposed) return;
    disposed=true;watch?.();reset();element.remove();
  }
  return {element,setState,setStream,watchAudio,pulse,reset,dispose};
}
