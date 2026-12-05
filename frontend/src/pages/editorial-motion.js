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

// Play inside the exhibit, not on the chapter. Existing links and copy
// stay visible while the visual replays after leaving the viewport.
export function exhibitIsPlaying(previous, ratio) {
  return ratio >= .3 || (ratio > 0 && previous);
}

export function bindEditorialExhibits(main) {
  if (!('IntersectionObserver' in window)) return;
  const pro = main.querySelector('#pricing [data-plan="pro"]');
  if (pro) {
    const border = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    border.setAttribute('viewBox', '0 0 100 100');
    border.setAttribute('preserveAspectRatio', 'none');
    border.setAttribute('aria-hidden', 'true');
    border.classList.add('ed-plan-trace');
    const path = document.createElementNS(border.namespaceURI, 'rect');
    for (const [key, value] of Object.entries({x:1.5,y:1.5,width:97,height:97,rx:5,pathLength:1})) {
      path.setAttribute(key, value);
    }
    border.append(path);
    pro.append(border);
    pro.dataset.edScene = 'plan';
  }

  const journal = main.querySelector('#signin .lp-lab + div em');
  if (journal) journal.dataset.edScene = 'signature';
  const faq = main.querySelector('#faq .lp-faq')?.parentElement;
  if (faq) faq.dataset.edScene = 'faq';

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const exhibits = [...main.querySelectorAll('[data-ed-exhibit]')];
  const observer = new IntersectionObserver(entries => {
    if (motion.matches) return;
    for (const {target, intersectionRatio} of entries) {
      const previous = target.hasAttribute('data-ed-playing');
      target.toggleAttribute('data-ed-playing', exhibitIsPlaying(previous, intersectionRatio));
    }
  }, {threshold:[0,.3], rootMargin:'0px 0px -12% 0px'});
  const sync = () => {
    observer.disconnect();
    for (const element of exhibits) {
      element.removeAttribute('data-ed-playing');
      if (!motion.matches) observer.observe(element);
    }
  };
  sync();
  motion.addEventListener?.('change', sync);
}

export function sceneProgress(top, navBottom, height) {
  const view = Math.max(1, height - navBottom);
  const entry = navBottom + view * .93;
  const rest = navBottom + view * .23;
  return smooth(0, 1, (entry - top) / Math.max(1, entry - rest));
}

// Measure scene wrappers, not moving children. Return a separate write pass
// so the home page can paint them in the same frame as the notebook.
export function collectScrollScenes(main, motion) {
  const scenes = [...main.querySelectorAll('[data-ed-scene]')].map(target => ({ target, last: NaN }));
  return (navBottom, height) => {
    const frames = scenes.map(scene => motion.matches ? 1
      : sceneProgress(scene.target.getBoundingClientRect().top, navBottom, height));
    return () => {
      scenes.forEach((scene, i) => {
        const p = frames[i];
        if (scene.last === p) return;
        scene.last = p;
        scene.target.style.setProperty('--ed-scroll', p.toFixed(4));
      });
    };
  };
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
