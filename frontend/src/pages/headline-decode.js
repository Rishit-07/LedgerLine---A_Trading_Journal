import './headline-decode.css';

const glyphs = 'ETAOINSHRDLUCMFWYPVBGKQJXZ';
export function decodedWord(word, elapsed, offset = 0) {
  return word.replace(/[a-z]/gi, (letter, index) => {
    const time = elapsed - offset - index * 26;
    if (time < 0 || time >= 135) return letter;
    const next = glyphs[(index * 7 + Math.floor(time / 32) * 9) % glyphs.length];
    return letter === letter.toLowerCase() ? next.toLowerCase() : next;
  });
}

export function bindDecodeHeadline(heading) {
  if (!heading || !window.IntersectionObserver || navigator.connection?.saveData) return;
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (preference.matches || location.hash === '#faq') return;
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    if (preference.matches) return;
    const words = [...heading.querySelectorAll('[data-decode-word]')].map(word => {
      const original = word.textContent;
      const actual = document.createElement('span');
      actual.className = 'decode-actual';
      actual.textContent = original;
      const effect = document.createElement('span');
      effect.className = 'decode-effect';
      effect.setAttribute('aria-hidden', 'true');
      effect.textContent = original;
      word.replaceChildren(actual, effect);
      return { word, original, effect };
    });
    let frame, start, previousTick = -1;
    function stop() {
      cancelAnimationFrame(frame);
      preference.removeEventListener('change', stop);
      for (const { word, original, effect } of words) {
        if (effect.parentNode === word) word.textContent = original;
      }
    }
    function draw(now) {
      start ??= now;
      const elapsed = now - start;
      if (!heading.isConnected || elapsed >= 440) { stop(); return; }
      const tick = Math.floor(elapsed / 26);
      if (tick !== previousTick) {
        previousTick = tick;
        words.forEach(({ original, effect }, i) => { effect.textContent = decodedWord(original, elapsed, i * 65); });
      }
      frame = requestAnimationFrame(draw);
    }
    preference.addEventListener('change', stop, { once: true });
    frame = requestAnimationFrame(draw);
  }, { threshold: .6 });
  observer.observe(heading);
}
