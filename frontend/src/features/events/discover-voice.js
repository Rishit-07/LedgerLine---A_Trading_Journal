import { h, icon } from './ui.js';

export function discoverVoice(query, status, apply, { signal } = {}) {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) return { button: null, dispose() {} };
  let current = null, ended = false;
  const button = h('button', { type: 'button', class: 'ev-search-mic', 'aria-pressed': 'false', 'aria-label': 'Search events by voice', title: 'Search events by voice', 'aria-describedby': status.id, 'data-no-icon': '', onclick: () => {
    if (current) { try { current.stop(); } catch { dispose(); } return; }
    if (ended) return;
    try {
      const listen = new Speech();
      current = listen;
      listen.lang = document.documentElement.lang || navigator.language || 'en';
      listen.continuous = false;
      listen.interimResults = false;
      listen.maxAlternatives = 1;
      button.setAttribute('aria-pressed', 'true');
      button.setAttribute('aria-label', 'Stop voice search'); button.title = 'Stop voice search';
      status.textContent = 'Starting microphone…';
      listen.onstart = () => { if (current === listen) status.textContent = 'Listening…'; };
      listen.onresult = (ev) => {
        if (current !== listen || signal?.aborted) return;
        const words = ev.results?.[ev.resultIndex ?? 0]?.[0]?.transcript?.trim();
        if (!words) return;
        query.value = words.slice(0, 100);
        apply();
        status.textContent = '';
      };
      listen.onerror = (ev) => {
        if (current !== listen) return;
        status.textContent = ['not-allowed', 'service-not-allowed'].includes(ev.error) ?
          'Microphone access wasn’t granted. Allow it in your browser or type your search.' :
          ev.error === 'no-speech' ? 'I didn’t catch that. Try again or type your search.' :
          'Voice search isn’t available right now. You can still type.';
      };
      listen.onend = () => {
        if (current !== listen) return;
        restore();
        if (/^Listening|^Starting/.test(status.textContent)) status.textContent = '';
      };
      listen.start();
    } catch {
      restore();
      status.textContent = 'Voice search couldn’t start. You can still type.';
    }
  } }, icon('mic', 19));

  function restore() {
    current = null;
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', 'Search events by voice'); button.title = 'Search events by voice';
  }
  function dispose() {
    ended = true;
    const running = current;
    restore();
    if (running) try { running.abort(); } catch { /* already stopped */ }
    signal?.removeEventListener('abort', dispose);
  }
  signal?.addEventListener('abort', dispose, { once: true });
  return { button, dispose };
}
