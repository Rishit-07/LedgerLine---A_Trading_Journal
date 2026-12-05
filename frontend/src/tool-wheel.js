export function initToolWheel(root = document.querySelector('.ac-wheel'), { classicMotion = false } = {}) {
  if (!root || root.hasAttribute('data-ac-mounted')) return;
  const cards = Array.from(root.querySelectorAll('.ac-card'));
  const pivot = root.querySelector('.ac-pivot');
  const opens = Array.from(root.querySelectorAll('.ac-open'));
  const dots = Array.from(root.querySelectorAll('.ac-dot'));
  const numEl = root.querySelector('.ac-num'),
    nameEl = root.querySelector('.ac-name'),
    descEl = root.querySelector('.ac-desc');
  const NAMES = [
      'Plan',
      'Journal',
      'Mistake lab',
      'Sizing lab',
      'Subscriptions',
      'Weekly reports',
      'Badges',
      'Portfolio',
      'Clubs',
      'AI coach',
    ],
    DESCS = [
      'Set your bias, setups and loss limit before the open, then lock it.',
      'Log each trade with its chart, notes and a rule check.',
      'See which mistake costs you most and track the fix over four weeks.',
      'Sequence and Kelly calculations on your own numbers. Planning tools only.',
      'Compare plans and manage your subscription.',
      'A Sunday summary of rules kept, streaks and what to change.',
      'Earned for process, never for profit.',
      'A shareable page and QR that shows how you trade, not what you made.',
      'Join a club, compete on rules followed and see the rankings.',
      'Ask about your own data. It explains and never gives signals.',
    ];
  const N = cards.length,
    GAP = 16,
    STIFF = 0.2,
    DAMP = 0.4;
  if (!N || !pivot || !nameEl || !numEl || !descEl) return;
  root.setAttribute('data-ac-mounted', '');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Explore LedgerLine tools');
  // The same choices are exposed as labeled controls below the visual cards.
  pivot.setAttribute('aria-hidden', 'true');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const subscriptionLink = opens.find(a => a.dataset.i === '4');
  if (subscriptionLink) {
    subscriptionLink.href = '/subscriptions';
    subscriptionLink.textContent = 'Open Subscriptions';
  }
  cards[4]?.querySelector('.ac-ctop span')?.replaceChildren('SUBSCRIPTIONS');
  cards[4]?.querySelector('.ac-cname')?.replaceChildren('Subscriptions');
  dots[4]?.setAttribute('aria-label', 'Show Subscriptions');
  const st = {
    active: 4,
    intro: true,
    shown: -1,
    ang: cards.map(() => 0),
    vel: cards.map(() => 0),
  };
  let frame = 0;
  let visible = !('IntersectionObserver' in window);
  let began = false;
  let moving = false;
  let fanTimer = 0;
  const show = (i) => {
    if (i === st.shown) return;
    st.shown = i;
    numEl.textContent = String(i + 1).padStart(2, '0');
    nameEl.textContent = NAMES[i];
    descEl.textContent = DESCS[i];
    opens.forEach((a) => a.classList.toggle('on', Number(a.dataset.i) === i));
    dots.forEach((d, k) => {
      d.classList.toggle('on', k === i);
      d.setAttribute('aria-pressed', String(k === i));
    });
  };
  const draw = () => {
    let nearest = st.active;
    if (!st.intro) {
      nearest = st.ang.reduce((best, angle, i) => Math.abs(angle) < Math.abs(st.ang[best]) ? i : best, 0);
    }
    if (classicMotion && !st.intro) show(nearest);
    for (let i = 0; i < N; i++) {
      cards[i].style.transform = 'rotate(' + st.ang[i].toFixed(3) + 'deg) translateY(-800px)';
      cards[i].style.zIndex = String(N - Math.abs(i - nearest));
    }
  };
  const settle = () => {
    st.ang = cards.map((_, i) => (i - st.active) * GAP);
    st.vel.fill(0);
    st.intro = false;
    moving = false;
    draw();
  };
  const loop = () => {
    frame = 0;
    if (!visible || !moving) return;
    if (st.intro) {
      // Keep the original slow unfurl before switching to the spring chain.
      for (let i = 0; i < N; i++) {
        const target = (i - st.active) * GAP;
        st.vel[i] += (target - st.ang[i]) * 0.01;
        st.vel[i] *= 0.88;
        st.ang[i] += st.vel[i];
      }
    } else {
      for (let i = N - 1; i >= 0; i--) {
        const target = i === N - 1 ? (i - st.active) * GAP : st.ang[i + 1] - GAP;
        st.vel[i] += (target - st.ang[i]) * STIFF;
        st.vel[i] *= DAMP;
        st.ang[i] += st.vel[i];
      }
    }
    if (st.ang.every((angle, i) => Math.abs(angle - (i - st.active) * GAP) < .15 && Math.abs(st.vel[i]) < .15)) {
      settle();
      return;
    }
    draw();
    schedule();
  };
  const schedule = () => {
    if (visible && moving && !frame) frame = requestAnimationFrame(loop);
  };
  const finishIntro = () => {
    clearTimeout(fanTimer);
    pivot.classList.remove('ac-pre', 'ac-go');
    began = true;
    if (st.intro) settle();
  };
  const go = (i) => {
    if (!Number.isInteger(i)) return;
    const dest = Math.max(0, Math.min(N - 1, i));
    if (st.intro) finishIntro();
    if (dest === st.active) return;
    st.active = dest;
    if (!classicMotion || reduced.matches || !visible) show(dest);
    if (reduced.matches) settle();
    else {
      moving = true;
      schedule();
    }
  };
  const step = (delta) => go(st.active + delta);
  const start = () => {
    if (began) return;
    began = true;
    if (reduced.matches) {
      settle();
      return;
    }
    pivot.classList.remove('ac-pre');
    pivot.classList.add('ac-go');
    draw();
    fanTimer = setTimeout(() => {
      moving = true;
      schedule();
    }, 900);
  };
  show(st.active);
  if (reduced.matches) finishIntro();
  else pivot.classList.add('ac-pre');
  if ('IntersectionObserver' in window) {
    const fanThreshold = classicMotion ? Math.min(.35, (innerHeight / Math.max(1, root.getBoundingClientRect().height)) * .8) : 0;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) {
        if (entry.intersectionRatio >= fanThreshold) start();
        schedule();
      } else if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    }, { threshold: [0, fanThreshold || .18] });
    observer.observe(root);
  } else start();
  reduced.addEventListener?.('change', () => {
    if (!reduced.matches) return;
    finishIntro();
    settle();
  });
  root
    .querySelectorAll('.ac-arrow')
    .forEach((b) => b.addEventListener('click', () => step(Number(b.getAttribute('data-d')) > 0 ? 1 : -1)));
  dots.forEach((d) =>
    d.addEventListener('click', () => {
      go(Number(d.getAttribute('data-i')));
    }),
  );
  cards.forEach((c, i) =>
    c.addEventListener('click', () => {
      if (!moved) go(i);
    }),
  );
  root.querySelector('.ac-ctl')?.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    step(event.key === 'ArrowLeft' ? -1 : 1);
  });
  let down = null,
    moved = false;
  root.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('a,button')) return;
    down = { x: e.clientX, y: e.clientY };
    moved = false;
  });
  root.addEventListener('pointermove', (e) => {
    if (down === null) return;
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      moved = true;
      step(dx < 0 ? 1 : -1);
      down = { x: e.clientX, y: e.clientY };
    }
  });
  const up = () => {
    down = null;
    setTimeout(() => {
      moved = false;
    }, 30);
  };
  root.addEventListener('pointerup', up);
  root.addEventListener('pointerleave', up);
  root.addEventListener('pointercancel', up);
  root.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 15) step(e.deltaX > 0 ? 1 : -1);
    },
    { passive: true },
  );
}
