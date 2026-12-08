/** Append only committed speech to the live draft; never overwrite a manual edit. */
export function appendDictation(value, transcript, limit = 600) {
  const words = transcript.trim();
  if (!words || value.length >= limit) return value;
  const separator = value && !/[\s([{]$/u.test(value) && !/^[.,!?;:%…)}\]]/u.test(words) ? ' ' : '';
  const available = limit - value.length - separator.length;
  if (available < 1) return value;
  let suffix = '';
  for (const letter of words) {
    if (suffix.length + letter.length > available) break;
    suffix += letter;
  }
  return suffix ? value + separator + suffix : value;
}

/** Use the device's regional speech model when it matches the app's language. */
export function resolveCoachSpeechLocale(appLanguage, browserLanguage) {
  const normalize = (value) => {
    try { return Intl.getCanonicalLocales(value || '')[0] || ''; }
    catch { return ''; }
  };
  const app = normalize(appLanguage);
  const browser = normalize(browserLanguage);
  return browser && (!app || browser.split('-')[0] === app.split('-')[0]) ? browser : app || 'en';
}

/** Never select a remote voice, even if it is marked as the browser default. */
export function chooseLocalVoice(voices, language) {
  const local = voices.filter((voice) => voice.localService === true);
  const lang = String(language || 'en').toLowerCase();
  const primary = lang.split('-')[0];
  return local.find((voice) => voice.lang?.toLowerCase() === lang)
    ?? local.find((voice) => voice.lang?.toLowerCase().split('-')[0] === primary)
    ?? null;
}

const speechText = (answer) => String(answer ?? '')
  .replace(/https?:\/\/[^\s)]+/gu, '')
  .replace(/^\s*(?:#{1,6}|[-*•])\s+/gmu, '')
  .replace(/[*_`]+/gu, '')
  .replace(/\s+/gu, ' ')
  .trim();

// Some engines cut long utterances off early. Use sentence or word-sized local
// requests and keep the same OS voice across all of them.
export function coachSpeechChunks(value, limit = 180) {
  const chunks = [];
  let remaining = speechText(value);
  while (remaining.length > limit) {
    const points = Array.from(remaining);
    const head = points.slice(0, limit).join('');
    const punctuation = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
    const space = head.lastIndexOf(' ');
    const cut = punctuation > limit / 2 ? punctuation + 1 : space > 0 ? space : head.length;
    chunks.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut).trimStart();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

const dictationErrors = {
  'not-allowed': 'Microphone access was denied. You can enable it in site settings or type instead.',
  'service-not-allowed': 'This browser did not allow dictation. You can type instead.',
  'audio-capture': 'No microphone was available. You can type instead.',
  'no-speech': 'No speech was detected. Try again or type instead.',
  'network': 'The browser dictation service could not connect. You can type instead.',
  'language-not-supported': 'This language is not supported for dictation here. You can type instead.',
};

/** Voice features can only start from the mic or a reply's Read aloud button. */
export function createCoachVoice({
  glow, onText, onPreview = () => {}, onStatus, onDictation, onPlayback, onVoices, signal,
  env = window, language = resolveCoachSpeechLocale(env.document?.documentElement?.lang, env.navigator?.language),
}) {
  const Recognition = env.SpeechRecognition || env.webkitSpeechRecognition;
  const synth = env.speechSynthesis;
  const Utterance = env.SpeechSynthesisUtterance;
  const synthReady = typeof Utterance === 'function' && Boolean(synth?.getVoices && synth?.speak && synth?.cancel);
  const voice = () => {
    try { return synthReady ? chooseLocalVoice(synth.getVoices() || [], language) : null; }
    catch { return null; }
  };
  let dictation;
  let playback;
  let thinking;
  let disposed = false;
  const canDictate = typeof Recognition === 'function';
  const abortRecognizer = (recognition) => {
    try { recognition.abort(); } catch { /* not yet started or already stopped */ }
  };
  const outcome = (session) => session.hasText ? 'Review your dictated text, then send it.'
    : 'No words were added. Try again or type instead.';

  function finishDictation(session, message = '', abort = false) {
    if (dictation !== session) return;
    dictation = null;
    env.clearTimeout(session.timer);
    if (abort) abortRecognizer(session.recognition);
    onPreview('');
    glow.reset();
    onDictation('idle');
    onStatus(message);
  }

  function stopDictation() {
    const session = dictation;
    if (!session || session.stopping) return;
    if (!session.started) {
      finishDictation(session, 'Dictation cancelled. Your draft is unchanged.', true);
      return;
    }
    session.stopping = true;
    env.clearTimeout(session.timer);
    glow.reset();
    onDictation('stopping');
    onStatus('Finishing dictation…');
    session.timer = env.setTimeout(() => finishDictation(session, outcome(session), true), 2200);
    try { session.recognition.stop(); }
    catch { finishDictation(session, outcome(session), true); }
  }

  function stopPlayback(message = '') {
    const previous = playback;
    if (!previous) return;
    playback = null;
    // Only cancel our own utterance; never touch the queue if we did not enqueue anything.
    try { synth.cancel(); } catch { /* stale browser playback queue */ }
    glow.reset();
    onPlayback(null);
    onStatus(message);
  }

  function stopAll() {
    if (dictation) finishDictation(dictation, '', true);
    stopPlayback();
    thinking = null;
    glow.reset();
    onStatus('');
  }

  function startDictation() {
    if (!canDictate || disposed || dictation) return false;
    stopAll();
    let recognition;
    try { recognition = new Recognition(); }
    catch { onStatus('Dictation is unavailable here. You can type instead.'); return false; }
    const session = { recognition, heard: new Set(), hasText: false, started: false };
    dictation = session;
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onstart = () => {
      // A browser can resolve its permission dialog after this session was cancelled.
      if (dictation !== session || session.stopping) { abortRecognizer(recognition); return; }
      if (session.started) return;
      session.started = true;
      env.clearTimeout(session.timer);
      session.timer = env.setTimeout(stopDictation, 60_000);
      onDictation('listening');
      onStatus('Listening… Tap the microphone again to stop.');
      glow.setState('listening');
    };
    // SpeechRecognition owns the single capture. On browsers that don't expose its
    // audio stream, these events are an honest signal rather than a second mic open.
    recognition.onsoundstart = () => {
      if (dictation === session && !session.stopping) glow.pulse(.28);
    };
    recognition.onspeechstart = () => {
      if (dictation === session && !session.stopping) glow.pulse(.5);
    };
    recognition.onresult = (event) => {
      if (dictation !== session) return;
      const preview = [];
      let changed = false;
      const first = Number.isInteger(event.resultIndex) ? event.resultIndex : 0;
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const words = result[0]?.transcript?.trim();
        if (!result.isFinal) {
          if (words) preview.push(words);
          continue;
        }
        if (i < first || session.heard.has(i)) continue;
        session.heard.add(i);
        if (words) {
          const added = onText(words);
          session.hasText ||= added !== false;
          changed = true;
        }
      }
      const interim = preview.join(' ').slice(0, 600);
      onPreview(interim);
      if (!session.stopping && (changed || interim !== session.lastPreview && interim)) glow.pulse(changed ? .58 : .38);
      session.lastPreview = interim;
    };
    recognition.onnomatch = () => {
      if (dictation === session && !session.stopping) onStatus('Couldn’t recognize that phrase. Try speaking again.');
    };
    recognition.onend = () => finishDictation(session, outcome(session));
    recognition.onerror = (event) => finishDictation(session, event.error === 'aborted' ? '' :
      dictationErrors[event.error] || 'Dictation stopped. You can try again or type instead.', true);
    try {
      session.timer = env.setTimeout(() => finishDictation(session,
        'Microphone did not start. Check browser permission or type instead.', true), 15_000);
      onDictation('starting');
      onStatus('Starting microphone…');
      recognition.start();
      return true;
    } catch {
      finishDictation(session, 'The microphone could not start. You can type instead.', true);
      return false;
    }
  }

  function play(answer, key) {
    if (disposed) return false;
    if (playback?.key === key) { stopPlayback(); return false; }
    const local = voice();
    const chunks = coachSpeechChunks(answer);
    if (!local) { onStatus('A local read-aloud voice is not available on this device.'); return false; }
    if (!chunks.length) return false;
    stopAll();
    const session = { key, utterance: null, started: false, index: 0 };
    playback = session;
    onPlayback(key);
    const finish = (message) => {
      if (playback !== session) return;
      playback = null;
      glow.reset();
      onPlayback(null);
      onStatus(message);
    };
    function speakNext() {
      if (playback !== session) return false;
      const chunk = chunks[session.index++];
      if (!chunk) { finish(''); return false; }
      try {
        const utterance = new Utterance(chunk);
        session.utterance = utterance;
        utterance.voice = local;
        utterance.lang = local.lang;
        const current = () => playback === session && session.utterance === utterance;
        utterance.onstart = () => {
          if (!current()) return;
          if (!session.started) {
            session.started = true;
            glow.setState('speaking');
            onStatus('Reading aloud on this device…');
          }
          glow.pulse(.32);
        };
        utterance.onboundary = () => {
          if (current()) glow.pulse(.48);
        };
        utterance.onend = () => { if (current()) speakNext(); };
        utterance.onerror = () => {
          if (current()) finish('Read aloud stopped. The reply is still available as text.');
        };
        synth.speak(utterance);
        return true;
      } catch {
        finish('Read aloud could not start. The reply is still available as text.');
        return false;
      }
    }
    return speakNext();
  }

  function beginThinking() {
    stopAll();
    if (disposed) return () => {};
    const session = {};
    thinking = session;
    glow.setState('thinking');
    return () => {
      if (thinking !== session) return;
      thinking = null;
      glow.reset();
    };
  }

  const updateVoices = () => onVoices(Boolean(voice()));
  const stopWhenHidden = () => {
    if (env.document?.visibilityState === 'hidden') stopAll();
  };
  if (synthReady) synth.addEventListener?.('voiceschanged', updateVoices);
  env.addEventListener('pagehide', stopAll);
  env.document?.addEventListener('visibilitychange', stopWhenHidden);
  function dispose() {
    if (disposed) return;
    disposed = true;
    stopAll();
    synth?.removeEventListener?.('voiceschanged', updateVoices);
    env.removeEventListener('pagehide', stopAll);
    env.document?.removeEventListener('visibilitychange', stopWhenHidden);
    signal?.removeEventListener('abort', dispose);
    glow.dispose();
  }
  if (signal?.aborted) dispose();
  else signal?.addEventListener('abort', dispose, { once: true });

  return {
    canDictate,
    canPlay: () => Boolean(voice()),
    isDictating: () => Boolean(dictation),
    startDictation, stopDictation, play, stopPlayback, stopAll, beginThinking, dispose,
  };
}
