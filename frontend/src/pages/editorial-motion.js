export const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, p) => { const t = clamp01((p-a)/(b-a)); return t*t*(3-2*t); };

// All poses come from one progress value, so upward scroll reverses the sequence.
export function notebookPose(p) {
  p = clamp01(p);
  const cover = smooth(.07,.60,p), leaf = smooth(.67,.98,p);
  const handoff = smooth(.79,1,p);
  return {
    cover: -155*cover,
    leaf: -146*leaf,
    shift: 43*cover,
    pitch: -10 + 9*cover,
    roll: -12 + 11*cover,
    type: 1-.82*smooth(.10,.51,p),
    paper: 120*handoff,
    shadow: .28 + .65*cover,
    spread: 1-.72*smooth(.87,1,p),
  };
}

export function pendulumAngle(seconds) {
  const t = Math.max(0, seconds);
  if (t >= 4.4) return 0;
  return -30 * Math.exp(-.83*t) * Math.sin(t*5.45) * smooth(4.4,3.6,t);
}

export function pendulumMarkup(arrow) {
  return `<section class="ed-folio ed-balance" id="discipline" aria-labelledby="ed-balance-title">
    <div class="ed-section-line"><span>THE DISCIPLINE CHECK</span><span>PAUSE / CHECK / DECIDE</span></div>
    <div class="ed-balance-grid">
      <div class="ed-balance-copy"><h2 id="ed-balance-title">Let the trade come to you.</h2><p>When the market gets loud, go back to your checklist. Set your risk, decide what invalidates the trade, and wait for your setup.</p>
       <div class="ed-balance-links"><button type="button" class="btn btn-secondary ed-swing" data-no-icon hidden>Replay swing</button><a class="ed-inline" href="#score">See how discipline is scored ${arrow}</a></div></div>
      <figure class="ed-instrument" aria-label="A pendulum settling at the center">
        <svg viewBox="0 0 560 330" aria-hidden="true">
          <defs>
            <linearGradient id="ed-brass" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#e2ebff"/><stop offset=".24" stop-color="#7898ff"/><stop offset=".57" stop-color="#294fcb"/><stop offset="1" stop-color="#081940"/></linearGradient>
            <linearGradient id="ed-rod" x1="0" x2="1"><stop stop-color="#52688f"/><stop offset=".55" stop-color="#a9c1fd"/><stop offset="1" stop-color="#405676"/></linearGradient>
          </defs>
          <path d="M96 156a206 206 0 0 0 368 0" fill="none" stroke="#647aa8" stroke-width="1"/>
          <path d="M106 188l-10 7m33 29-9 9m36 15-7 12m37 6-5 14m38 0-3 15m34-7-1 15m31-13v16m30-17 1 15m29-19 3 15m26-24 5 14m24-28 7 12m20-37 9 9m14-45 10 7" fill="none" stroke="#8ca5d5" stroke-width="1" opacity=".72"/>
          <path d="M280 19v287" stroke="#a9c4fa" stroke-width="1" stroke-dasharray="2 7" opacity=".32"/>
          <g data-pendulum-arm>
           <ellipse cx="280" cy="238" rx="28" ry="39" fill="#030814" opacity=".47"/>
           <path d="M277 38h6v180h-6z" fill="url(#ed-rod)" stroke="#9bb3de" stroke-width=".45"/>
           <path d="M280 194c12 0 24 9 24 23v36c0 14-12 24-24 24s-24-10-24-24v-36c0-14 12-23 24-23z" fill="url(#ed-brass)" stroke="#a4bbff" stroke-width="1.1"/>
           <path d="M265 251v-32c0-8 5-13 10-15" fill="none" stroke="#d9e5ff" opacity=".5"/>
           <path d="M270 229h20m-20 7h20m-20 7h20" stroke="#e1ecff" stroke-width=".7" opacity=".62"/>
          </g>
          <path d="M239 37h82" stroke="#7b92c4" stroke-width="2"/><circle cx="280" cy="38" r="7" fill="#b4c9f6" stroke="#162d65" stroke-width="3"/>
        </svg>
        <figcaption><span>01 / REACTION</span><span>02 / RESET</span><span>03 / EXECUTION</span></figcaption>
      </figure>
    </div>
  </section>`;
}

export function bindPendulum(section, motion) {
  const arm = section.querySelector('[data-pendulum-arm]');
  const replay = section.querySelector('.ed-swing');
  let frame=0, first=true;
  const stop = () => { cancelAnimationFrame(frame); frame=0; arm.removeAttribute('transform'); };
  const play = () => {
    stop();
    if (motion.matches) return;
    const start=performance.now();
    const tick=(now) => {
      const t=(now-start)/1000;
      if (t>=4.4) { stop(); return; }
      arm.setAttribute('transform',`rotate(${pendulumAngle(t)} 280 38)`);
      frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
  };
  replay.hidden=motion.matches;
  replay.addEventListener('click',play);
  motion.addEventListener?.('change',() => { replay.hidden=motion.matches; if(motion.matches)stop(); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) stop();
      else if (first && entry.intersectionRatio>=.42 && !motion.matches) { first=false; play(); }
    },{threshold:[0,.42]}).observe(section);
  }
}

export function statText(value, fraction, format) {
  const final = (value * clamp01(fraction)).toFixed(format.decimals ?? 0);
  return (format.prefix ?? '') + final + (format.suffix ?? '');
}

export function bindExampleCounters(section, motion) {
  const items = [...section.querySelectorAll('[data-ed-stat]')];
  const values = items.map(el => ({el, value:Number(el.dataset.edStat), final:el.textContent,
    format:{ decimals:Number(el.dataset.decimals ?? 0),prefix:el.dataset.prefix,suffix:el.dataset.suffix }}));
  if (!values.length || !('IntersectionObserver' in window)) return;
  let frame=0, active=false;
  const paint = (fraction, useFinal=false) => {
    for (const item of values) item.el.textContent=useFinal ? item.final : statText(item.value,fraction,item.format);
  };
  const reset = () => { cancelAnimationFrame(frame); frame=0; active=false; paint(0,motion.matches); };
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) { reset(); return; }
    if (active || entry.intersectionRatio<.18 || motion.matches) return;
    active=true;
    const start=performance.now();
    const draw=now => {
      if (!active) return;
      const p=clamp01((now-start)/1050);
      if (p>=1 || motion.matches) { paint(1,true); frame=0; return; }
      paint(1-(1-p)**3);
      frame=requestAnimationFrame(draw);
    };
    frame=requestAnimationFrame(draw);
  },{threshold:[0,.18]});
  const target=section.querySelector('dl');
  const refresh = () => {
    reset();
    observer.disconnect();
    if (!motion.matches) observer.observe(target);
  };
  refresh();
  motion.addEventListener?.('change',refresh);
}
