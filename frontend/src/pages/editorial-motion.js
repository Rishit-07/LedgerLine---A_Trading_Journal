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

// A chapter settles between the bottom of the viewport and its reading line.
export function chapterEntryProgress(top, navBottom, viewportHeight, reachableTop = 0) {
  const start = viewportHeight * .96;
  const end = Math.max(reachableTop, navBottom + (viewportHeight - navBottom) * .3);
  return clamp01((start - top) / Math.max(1, start - end));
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
