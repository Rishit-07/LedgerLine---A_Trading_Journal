// Decorative only: bounded, seeded geometry. No images, video or remote assets.
const W = 400, H = 270, STEP = 4;
export const AUTH_PARTICLE_SHAPES = Object.freeze(['mark', 'candles', 'journal', 'trend', 'allocation', 'shield']);
export const AUTH_PARTICLE_PALETTES = Object.freeze({
  light: ['#233bbf','#3c54d8','#6073e4','#8294ea'],
  dark: ['#7c96ff','#91a8ff','#a8baff','#627ee8'],
});
const STAGE_MS = 2200;
const mobile = '(max-width: 760px)';
const reduceMotion = '(prefers-reduced-motion: reduce)';
const clamp = x => Math.min(1,Math.max(0,x));
const ease = x => (x = clamp(x), x*x*x*(x*(x*6-15)+10));
export const authParticleSurface = (signup, small) => signup && small ? 'small' : 'full';
export function authParticlePhase(ms) {
  const phase = Math.max(0,ms) / STAGE_MS;
  const step = Math.floor(phase);
  const index = step % AUTH_PARTICLE_SHAPES.length;
  return { index, next:(index+1)%AUTH_PARTICLE_SHAPES.length, progress:phase-step };
}
const sampleRandom = seed => () => {
  seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};

function marks(ctx, kind) {
  const line = (points, width) => {
    ctx.beginPath();
    ctx.lineWidth = width;
    points.forEach(([x,y], i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
    ctx.stroke();
  };
  const circle = (x,y,r) => { ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill(); };
  const rect = (x,y,w,h) => ctx.fillRect(x,y,w,h);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.fillStyle = ctx.strokeStyle = '#fff';

  if (kind === 'mark') {
    ctx.font = '252px "Instrument Serif", Georgia, serif';
    ctx.textAlign = 'center';ctx.textBaseline = 'alphabetic';
    ctx.fillText('L',200,226);
  } else if (kind === 'candles') {
    for (const [x, top, low, open, close] of [[77,155,231,171,208],[126,113,203,133,174],[175,132,212,148,187],[224,92,180,111,151],[273,62,150,81,121],[322,33,120,53,90]]) {
      line([[x,top],[x,low]],6);
      rect(x-13,open,26,close-open);
    }
  } else if (kind === 'journal') {
    const left = [[200,82],[178,64],[148,53],[108,53],[78,58],[78,196],[109,191],[146,195],[176,206],[200,222]];
    line(left,14);line(left.map(([x,y])=>[400-x,y]),14);
    line([[200,82],[200,219]],10);
    for (const y of [99,122,145,168]) for (const x of [105,223]) line([[x,y],[x+34,y-2],[x+68,y+3]],7);
  } else if (kind === 'trend') {
    const nodes = [[65,213],[125,154],[170,177],[226,105],[272,127],[337,53]];
    line(nodes,13);line([[297,53],[337,53],[337,92]],13);
    nodes.slice(0,-1).forEach(([x,y])=>circle(x,y,8));
  } else if (kind === 'allocation') {
    for (const [start,end,width] of [[-88,46,19],[53,166,25],[175,264,31]]) {
      ctx.beginPath();ctx.lineWidth=width;ctx.arc(200,133,92,start*Math.PI/180,end*Math.PI/180);ctx.stroke();
    }
    rect(169,130,13,37);rect(194,110,13,57);rect(219,90,13,77);
  } else if (kind === 'shield') {
    line([[200,35],[283,67],[283,124],[271,167],[239,200],[200,225],[161,200],[129,167],[117,124],[117,67],[200,35]],14);
    line([[160,132],[187,159],[241,106]],14);
  }
}

function collectShapes(document) {
  const mask = document.createElement('canvas');
  mask.width = W; mask.height = H;
  const ctx = mask.getContext('2d',{willReadFrequently:true});
  if (!ctx) return null;
  const shapes = AUTH_PARTICLE_SHAPES.map(kind => {
    ctx.clearRect(0,0,W,H);
    marks(ctx,kind);
    const rgba = ctx.getImageData(0,0,W,H).data, points = [];
    for(let y=4;y<H;y+=STEP) for(let x=4;x<W;x+=STEP) if (rgba[(y*W+x)*4+3]>100) points.push([x,y]);
    return points.sort(([ax,ay],[bx,by]) => ax+ay*.28-bx-by*.28);
  });
  if(shapes.some(s=>!s.length)) return null;
  const count = Math.max(...shapes.map(s=>s.length));
  const rng = sampleRandom(68);
  const tracks = shapes.map(shape => Array.from({length: count},(_,i)=>shape[Math.floor(i*shape.length/count)]));
  const scatter = Array.from({length:count},()=>[rng()*2-1,rng()*2-1,rng()]);
  return { shapes, tracks, scatter };
}

export function mountAuthParticles(page, { constrained = false } = {}) {
  const doc = page.ownerDocument, win = doc.defaultView, root = doc.documentElement;
  const surfaces = Object.fromEntries([...page.querySelectorAll('[data-auth-particle]')].map(el => [
    el.dataset.authParticle,{el, canvas:el.querySelector('canvas'), visible:true, ctx:null},
  ]));
  if (!surfaces.small || !surfaces.full) return () => {};
  const reduced = win.matchMedia(reduceMotion);
  const small = win.matchMedia(mobile);
  const signal = new AbortController(), options={signal:signal.signal};
  let dead=false, raf=0, shapes=null, elapsed=0, tickTime=null, loaded=false, signup=false, suspended=false;
  const state = () => authParticleSurface(signup,small.matches);
  const shouldRun = () => !dead && !constrained && !suspended && !reduced.matches && !doc.hidden && page.isConnected && loaded && surfaces[state()].visible;
  function clearFrames() {
    if (raf) win.cancelAnimationFrame(raf);
    raf=0;tickTime=null;
  }
  function reveal(surface, painted) {
    surface.el.toggleAttribute('data-painted',painted);
    surface.canvas.hidden=!painted;
  }
  function draw(t) {
    const which = state(), surface = surfaces[which], isSmall = which==='small';
    const {el,canvas} = surface;
    const w=el.clientWidth,h=el.clientHeight;
    if(!w||!h) return;
    const dpr=Math.min(2,win.devicePixelRatio||1);
    const pixelsW=Math.round(w*dpr),pixelsH=Math.round(h*dpr);
    if(canvas.width!==pixelsW||canvas.height!==pixelsH) {canvas.width=pixelsW;canvas.height=pixelsH;}
    const ctx=surface.ctx??=canvas.getContext('2d');
    if(!ctx) { reveal(surface,false); return; }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);
    const colors=AUTH_PARTICLE_PALETTES[root.classList.contains('dark')?'dark':'light'];
    const scale=Math.min(w/(isSmall?135:W),h/(isSmall?201:H));
    const px=x=>w/2+(x-W/2)*scale;
    const py=y=>h/2+(y-(isSmall?137:H/2))*scale;
    const render=[[],[],[],[]];
    if (isSmall) {
      for(const [i,[x,y]] of shapes.shapes[0].entries()) {
        const glow=(.5+.5*Math.sin(t/350-y/19))**4;
        render[i%4].push([px(x),py(y),.32+glow*.17]);
      }
    } else {
      const {index,next,progress}=authParticlePhase(t);
      const seen = new Set();
      for(let i=0;i<shapes.scatter.length;i++) {
        const [vx,vy,lag]=shapes.scatter[i],u=ease((progress-.30-lag*.1)/.42);
        const [x,y]=shapes.tracks[index][i],[a,b]=shapes.tracks[next][i];
        if(u===0||u===1) {
          const key=u===0?y*W+x:b*W+a;
          if(seen.has(key))continue;
          seen.add(key);
        }
        const swell=Math.sin(Math.PI*u);
        render[i%4].push([px(x+(a-x)*u+swell*(vx*42+11*Math.sin(lag*9+u*5))),
          py(y+(b-y)*u+swell*(vy*47+9*Math.cos(lag*10+u*4))),Math.max(.65,1.4*scale)*(1+swell*.13)]);
      }
    }
    render.forEach((group,index)=>{
      ctx.fillStyle=colors[index];ctx.beginPath();
      for(const [x,y,r] of group){ctx.moveTo(x+r,y);ctx.arc(x,y,r,0,Math.PI*2);}
      ctx.fill();
    });
    reveal(surface,true);
  }
  function frame(now) {
    raf=0;
    if(!shouldRun()) {sync();return;}
    if(tickTime===null || now-tickTime>=32) {
      elapsed+=tickTime===null?0:Math.min(now-tickTime,80);
      tickTime=now;draw(elapsed);
    }
    raf=win.requestAnimationFrame(frame);
  }
  function sync() {
    if(!shouldRun()) {
      clearFrames();
      if(reduced.matches||constrained) for(const surface of Object.values(surfaces)) reveal(surface,false);
      return;
    }
    if(!shapes) {try {shapes=collectShapes(doc);} catch { return; }}
    if(shapes&&!raf) {
      // Paint immediately to avoid a blank between the static and animated mark.
      draw(elapsed);
      raf=win.requestAnimationFrame(frame);
    }
  }
  const io=typeof win.IntersectionObserver==='function'?new win.IntersectionObserver(entries=>{
    for(const entry of entries) for(const surface of Object.values(surfaces)) if(surface.el===entry.target) surface.visible=entry.isIntersecting;
    sync();
  }):null;
  const selectedSurface = () => {
    // IO will refine this on the next paint, even after switching from display:none.
    surfaces[state()].visible=true;
    clearFrames();sync();
  };
  const resize=typeof win.ResizeObserver==='function'?new win.ResizeObserver(()=>{if(shouldRun()&&shapes)draw(elapsed);}):null;
  for(const surface of Object.values(surfaces)) {io?.observe(surface.el);resize?.observe(surface.el);}
  for(const [node,event,fn] of [
    [doc,'visibilitychange',sync],[root,'ledgerline:theme-changed',()=>{if(shouldRun()&&shapes)draw(elapsed);}],
    [reduced,'change',sync],[small,'change',selectedSurface],
    [win,'pagehide',()=>{suspended=true;clearFrames();}],[win,'pageshow',()=>{suspended=false;sync();}],
  ]) node.addEventListener(event,fn,options);
  const dispose = () => {dead=true;clearFrames();io?.disconnect();resize?.disconnect();removed?.disconnect();signal.abort();};
  const removed=typeof win.MutationObserver==='function'?new win.MutationObserver(()=>{if(!page.isConnected)dispose();}):null;
  removed?.observe(doc.body,{childList:true});
  if(!constrained) Promise.resolve(doc.fonts?.load('252px "Instrument Serif"')).catch(()=>{}).then(()=>{loaded=true;sync();});
  return mode => { const next=mode==='signup';if(signup===next)return;signup=next;elapsed=0;selectedSurface(); };
}
