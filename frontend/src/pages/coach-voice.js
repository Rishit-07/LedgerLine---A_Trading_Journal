/** Append only committed speech to the live draft; never overwrite a manual edit. */
export function appendDictation(value, transcript, limit = 600) {
  const words = transcript.trim();
  if (!words || value.length >= limit) return value;
  const separator = value && !/\s$/u.test(value) ? ' ' : '';
  const available = limit - value.length - separator.length;
  if (available < 1) return value;
  let suffix = '';
  for (const letter of words) {
    if (suffix.length + letter.length > available) break;
    suffix += letter;
  }
  return suffix ? value + separator + suffix : value;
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
  glow, onText, onStatus, onDictation, onPlayback, onVoices, signal,
  env = window, language = document.documentElement.lang || window.navigator.language,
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
  const stopTracks = (stream) => stream?.getTracks().forEach((track) => track.stop());

  function finishDictation(session, message = '', abort = false) {
    if (dictation !== session) return;
    dictation = null;
    env.clearTimeout(session.timer);
    stopTracks(session.stream);
    if (abort) {
      try { session.recognition.abort(); } catch { /* already stopped */ }
    }
    glow.reset();
    onDictation('idle');
    onStatus(message);
  }

  function stopDictation() {
    const session = dictation;
    if (!session || session.stopping) return;
    session.stopping = true;
    stopTracks(session.stream);
    session.stream = null;
    env.clearTimeout(session.timer);
    glow.reset();
    onDictation('stopping');
    onStatus('Finishing dictation…');
    session.timer = env.setTimeout(() => finishDictation(session, session.hasText ? 'Review your dictated text, then send it.' : '', true), 1500);
    try { session.recognition.stop(); }
    catch { finishDictation(session, session.hasText ? 'Review your dictated text, then send it.' : '', true); }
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
    const session = { recognition, heard: new Set(), hasText: false };
    dictation = session;
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onstart = () => {
      if (dictation !== session || session.stopping) return;
      onDictation('listening');
      onStatus('Listening… Tap the microphone again to stop.');
      glow.setState('listening');
      const media = env.navigator?.mediaDevices;
      if (!media?.getUserMedia || env.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      // This stream only drives the glow. Dictation can work without an analyser stream.
      void Promise.resolve().then(() => dictation === session && !session.stopping ? media.getUserMedia({ audio: true }) : null).then((stream) => {
        if (!stream) return;
        if (dictation !== session || session.stopping) { stopTracks(stream); return; }
        session.stream = stream;
        glow.setStream(stream);
      }).catch(() => {});
    };
    recognition.onspeechstart = () => {
      if (dictation === session && !session.stopping) glow.pulse(.4);
    };
    recognition.onresult = (event) => {
      if (dictation !== session) return;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (!result.isFinal || session.heard.has(i)) continue;
        session.heard.add(i);
        if (result[0]?.transcript?.trim()) {
          const added = onText(result[0].transcript);
          session.hasText ||= added !== false;
        }
      }
    };
    recognition.onend = () => finishDictation(session, session.hasText ? 'Review your dictated text, then send it.' : '');
    recognition.onerror = (event) => finishDictation(session, event.error === 'aborted' ? ''
      : dictationErrors[event.error] || 'Dictation stopped. You can try again or type instead.', true);
    try {
      session.timer = env.setTimeout(stopDictation, 60_000);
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
    const text = speechText(answer);
    if (!local || !text) return false;
    stopAll();
    const session = { key };
    playback = session;
    const utterance = new Utterance(text);
    utterance.voice = local;
    utterance.lang = local.lang;
    onPlayback(key);
    utterance.onstart = () => {
      if (playback !== session) return;
      glow.setState('speaking');
      glow.pulse(.32);
      onStatus('Reading aloud on this device…');
    };
    utterance.onboundary = () => {
      if (playback === session) glow.pulse(.48);
    };
    const finish = (message) => {
      if (playback !== session) return;
      playback = null;
      glow.reset();
      onPlayback(null);
      onStatus(message);
    };
    utterance.onend = () => finish('');
    utterance.onerror = () => finish('Read aloud stopped. The reply is still available as text.');
    try { synth.speak(utterance); }
    catch { finish('Read aloud could not start. The reply is still available as text.'); return false; }
    return true;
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
