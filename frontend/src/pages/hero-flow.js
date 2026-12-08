// A quiet backdrop for the home hero: a few long, slow lines drift like a price chart seen from far away.
// It is drawn on a canvas (no video file to load), follows the page colours in light and dark mode, pauses when the hero
// is off screen or the tab is hidden, and holds still for visitors who prefer reduced motion.
export function mountHeroFlow(hero) {
  // The hero is a tall scroll runway; the sticky sheet inside it is what fills the screen, so the lines live there.
  const sheet = hero?.querySelector('.ed-hero-sheet');
  if (!sheet || sheet.querySelector('.ed-flow')) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'ed-flow';
  canvas.setAttribute('aria-hidden', 'true');
  sheet.prepend(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) { canvas.remove(); return; }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let width = 0, height = 0, ratio = 1, visible = true, frame = 0, colour = '#2f55d4', last = 0;
  const lines = [0, 1, 2, 3, 4].map(i => ({ y: .3 + i * .1, amp: 18 + i * 7, len: 420 + i * 130, speed: .018 + i * .006, phase: i * 1.7 }));

  function size() {
    ratio = Math.min(2, devicePixelRatio || 1);
    width = sheet.clientWidth; height = sheet.clientHeight;
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  function readColour() {
    const style = getComputedStyle(sheet);
    colour = style.getPropertyValue('--ed-accent').trim() || style.getPropertyValue('--acc').trim() || colour;
  }
  function draw(time) {
    ctx.clearRect(0, 0, width, height);
    ctx.lineWidth = 1.2; ctx.strokeStyle = colour;
    lines.forEach((line, index) => {
      ctx.globalAlpha = .1 + index * .018;
      ctx.beginPath();
      for (let x = -10; x <= width + 10; x += 8) {
        const t = time * line.speed;
        const y = height * line.y + Math.sin((x + t * 60) / line.len * 6.283 + line.phase) * line.amp
          + Math.sin((x - t * 36) / (line.len * .46) * 6.283 + line.phase * 2) * line.amp * .35;
        x === -10 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }
  function tick(now) {
    frame = 0;
    if (!visible || document.hidden) return;
    if (now - last > 33) { last = now; if ((now | 0) % 60 < 34) readColour(); draw(now / 1000); }
    frame = requestAnimationFrame(tick);
  }
  size(); readColour(); draw(0);
  if (still) return;
  new ResizeObserver(() => { size(); draw(performance.now() / 1000); }).observe(sheet);
  new IntersectionObserver(entries => { visible = entries[0].isIntersecting; if (visible && !frame) frame = requestAnimationFrame(tick); }).observe(sheet);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && visible && !frame) frame = requestAnimationFrame(tick); });
  frame = requestAnimationFrame(tick);
}
