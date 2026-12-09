import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { appendDictation, chooseLocalVoice, createCoachVoice, resolveCoachSpeechLocale, coachSpeechChunks } from '../src/pages/coach-voice.js';

function fixture({ supported = true, voices = [], browserLanguage = 'en-IN' } = {}) {
  const env = new EventTarget();
  env.document = new EventTarget();
  env.document.visibilityState = 'visible';
  env.document.documentElement = { lang: 'en' };
  env.navigator = { language: browserLanguage };
  env.setTimeout = setTimeout;
  env.clearTimeout = clearTimeout;
  let recognition;
  let utterance;
  let cancelled = 0;
  let aborted = 0;
  let stopped = 0;
  let started = 0;
  if (supported) {
    env.SpeechRecognition = class {
      constructor() { recognition = this; }
      start() { started++; }
      stop() { stopped++; }
      abort() { aborted++; }
    };
    env.SpeechSynthesisUtterance = class {
      constructor(text) { this.text = text; }
    };
    env.speechSynthesis = Object.assign(new EventTarget(), {
      getVoices: () => voices,
      speak: (value) => { utterance = value; },
      cancel: () => { cancelled++; },
    });
  }
  const log = [];
  const glow = {
    setState: (state) => log.push(state),
    setStream: (stream) => log.push(stream),
    pulse: (value) => log.push(value),
    reset: () => log.push('reset'),
    dispose: () => log.push('disposed'),
  };
  const controller = new AbortController();
  const drafts = [];
  const status = [];
  const previews = [];
  const playback = [];
  const states = [];
  const available = [];
  const coach = createCoachVoice({
    glow, env, signal: controller.signal,
    onText: (text) => { drafts.push(text); },
    onPreview: (text) => { previews.push(text); },
    onStatus: (message) => { status.push(message); },
    onDictation: (state) => { states.push(state); },
    onPlayback: (key) => { playback.push(key); },
    onVoices: (ready) => { available.push(ready); },
  });
  return {
    env, controller, coach, log, drafts, previews, status, playback, states, available,
    get recognition() { return recognition; },
    get utterance() { return utterance; },
    get cancelled() { return cancelled; },
    get aborted() { return aborted; },
    get stopped() { return stopped; },
    get started() { return started; },
  };
}

const result = (text, isFinal = true) => Object.assign([{ transcript: text }], { isFinal });

test('edits and typed text are preserved when final dictation arrives, without splitting Unicode', () => {
  assert.equal(appendDictation('What changed?', ' Today in my trades? '), 'What changed? Today in my trades?');
  assert.equal(appendDictation('Draft:\n', ' today '), 'Draft:\ntoday');
  assert.equal(appendDictation('a', '🚀b', 4), 'a 🚀');
  assert.equal(appendDictation('a', '🚀b', 3), 'a');
  assert.equal(appendDictation('a', '\t\n'), 'a');
  assert.equal(appendDictation('A word', '.'), 'A word.');
  assert.equal(appendDictation('(', 'a word'), '(a word');
});

test('only explicitly local, language-matching speech synthesis voices qualify', () => {
  const remote = { localService: false, lang: 'en-IN', default: true };
  const local = { localService: true, lang: 'en-US' };
  const localExact = { localService: true, lang: 'en-IN' };
  assert.equal(chooseLocalVoice([remote, local], 'en-IN'), local);
  assert.equal(chooseLocalVoice([remote, local, localExact], 'en-IN'), localExact);
  assert.equal(chooseLocalVoice([remote, { localService: true, lang: 'nl-NL' }], 'en-IN'), null);
  assert.equal(chooseLocalVoice([{ lang: 'en-IN' }], 'en-IN'), null);
});

test('prefers the device variant only when it speaks the app language', () => {
  assert.equal(resolveCoachSpeechLocale('en', 'en-IN'), 'en-IN');
  assert.equal(resolveCoachSpeechLocale('en-US', 'en-GB'), 'en-GB');
  assert.equal(resolveCoachSpeechLocale('en', 'nl-NL'), 'en');
  assert.equal(resolveCoachSpeechLocale('en', 'bad_locale'), 'en');
  assert.equal(resolveCoachSpeechLocale('', 'en-AU'), 'en-AU');
});

test('microphone is off until explicitly started; only final speech is written, never auto-sent', () => {
  const f = fixture();
  assert.equal(f.recognition, undefined);
  assert.equal(f.coach.isDictating(), false);
  assert.equal(f.coach.startDictation(), true);
  assert.equal(f.recognition.interimResults, true);
  assert.equal(f.recognition.lang, 'en-IN');
  f.recognition.onstart();
  f.recognition.onresult({ resultIndex: 0, results: [result('interim', false)] });
  assert.equal(f.previews.at(-1), 'interim');
  assert.deepEqual(f.drafts, []);
  f.recognition.onresult({ resultIndex: 0, results: [result('First phrase'), result('adjustable words', false)] });
  assert.equal(f.previews.at(-1), 'adjustable words');
  f.recognition.onresult({ resultIndex: 0, results: [result('First phrase'), result('Second phrase')] });
  assert.deepEqual(f.drafts, ['First phrase', 'Second phrase']);
  assert.equal(f.coach.isDictating(), true);
  f.coach.stopDictation();
  assert.equal(f.stopped, 1);
  f.recognition.onresult({ resultIndex: 2, results: [result('First phrase'), result('Second phrase'), result('Final while finishing')] });
  f.recognition.onend();
  assert.deepEqual(f.drafts, ['First phrase', 'Second phrase', 'Final while finishing']);
  assert.equal(f.previews.at(-1), '');
  assert.equal(f.coach.isDictating(), false);
  assert.deepEqual(f.states, ['starting', 'listening', 'stopping', 'idle']);
  assert.equal(f.status.at(-1), 'Review your dictated text, then send it.');
  f.controller.abort();
});

test('stop during permission aborts immediately and safely ignores late start/results', () => {
  const f = fixture();
  f.coach.startDictation();
  const old = f.recognition;
  f.coach.stopDictation();
  assert.equal(f.coach.isDictating(), false);
  assert.equal(f.aborted, 1);
  assert.equal(f.stopped, 0);
  assert.match(f.status.at(-1), /cancelled/);
  f.coach.startDictation();
  old.onstart();
  old.onresult({ resultIndex: 0, results: [result('Stale speech')] });
  old.onend();
  assert.equal(f.aborted, 2);
  assert.deepEqual(f.drafts, []);
  assert.equal(f.coach.isDictating(), true);
  f.controller.abort();
});

test('hiding or leaving releases the single recognizer and discards its interim words', () => {
  const f = fixture();
  let extraCaptures = 0;
  f.env.navigator.mediaDevices = { getUserMedia() { extraCaptures++; } };
  f.coach.startDictation();
  f.recognition.onstart();
  f.recognition.onspeechstart();
  f.recognition.onresult({ resultIndex: 0, results: [result('Partial', false)] });
  assert.equal(f.previews.at(-1), 'Partial');
  assert.ok(f.log.includes(.5));
  f.env.document.visibilityState = 'hidden';
  f.env.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.previews.at(-1), '');
  assert.equal(f.aborted, 1);
  assert.equal(f.started, 1);
  assert.equal(extraCaptures, 0);
  assert.equal(f.coach.isDictating(), false);
  f.controller.abort();
  assert.ok(f.log.includes('disposed'));
});

test('denied microphone and unavailable speech do not gate text usage', () => {
  const f = fixture();
  f.coach.startDictation();
  f.recognition.onerror({ error: 'not-allowed' });
  assert.equal(f.coach.isDictating(), false);
  assert.match(f.status.at(-1), /denied/);
  const unsupported = fixture({ supported: false });
  assert.equal(unsupported.coach.startDictation(), false);
  assert.equal(unsupported.coach.canPlay(), false);
  assert.equal(unsupported.coach.play('Reply', {}), false);
  f.controller.abort();
  unsupported.controller.abort();
});

test('local Read aloud starts only on demand, drives the glow and owns its cancellation', () => {
  const local = { localService: true, lang: 'en-IN' };
  const f = fixture({ voices: [local] });
  assert.equal(f.utterance, undefined);
  const turn = {};
  assert.equal(f.coach.play('**Answer** https://example.test', turn), true);
  assert.equal(f.utterance.voice, local);
  assert.equal(f.utterance.text, 'Answer');
  const old = f.utterance;
  old.onstart();
  old.onboundary();
  assert.ok(f.log.includes('speaking'));
  assert.ok(f.log.includes(.48));
  assert.equal(f.coach.play('Answer', turn), false);
  assert.equal(f.cancelled, 1);
  assert.deepEqual(f.playback, [turn, null]);
  const finish = f.coach.beginThinking();
  assert.equal(f.log.at(-1), 'thinking');
  old.onend();
  assert.equal(f.log.at(-1), 'thinking');
  finish();
  assert.equal(f.log.at(-1), 'reset');
  f.controller.abort();
});

test('long local playback continues in chunks with the same voice and stops before another chunk', () => {
  const local = { localService: true, lang: 'en-IN' };
  const f = fixture({ voices: [local] });
  const answer = 'Keep the same size when evaluating your process. '.repeat(20);
  const chunks = coachSpeechChunks(answer);
  assert.ok(chunks.length > 2);
  assert.equal(chunks.join(' '), answer.trim());
  f.coach.play(answer, 'turn');
  const first = f.utterance;
  first.onstart();
  assert.equal(first.text, chunks[0]);
  first.onend();
  const second = f.utterance;
  assert.equal(second.text, chunks[1]);
  assert.equal(second.voice, local);
  f.coach.stopPlayback();
  second.onend();
  assert.equal(f.utterance, second);
  assert.deepEqual(f.playback, ['turn', null]);
  f.controller.abort();
});

test('Coach marks dictation in the composer and preserves the draft and read-aloud placeholder', () => {
  const page = readFileSync(new URL('../src/pages/coach-page.js', import.meta.url), 'utf8');
  assert.match(page, /class="coach-stop-icon"[^>]*aria-hidden="true"/);
  assert.doesNotMatch(page, /coach-stop-label/);
  const helper = page.slice(page.indexOf('    function updateVoicePlaceholder()'), page.indexOf('    function updatePlaybackButtons'));
  const callbacks = page.slice(page.indexOf('      onStatus(message)'), page.indexOf('      onVoices()'));
  const input = { placeholder: 'Message Ledger', value: 'Keep my draft' };
  const composerBox = { dataset: {} };
  const voiceStatus = { dataset: {}, textContent: '' };
  const revealed = [];
  const voice = runInNewContext(
    "let dictationState = 'idle', playingTurn = null; const idlePlaceholder = input.placeholder; " +
      helper + '({' + callbacks + '})',
    { input, mic: { setAttribute() {} }, updateSend() {}, updatePlaybackButtons() {},
      revealVoiceControl(target) { revealed.push(target); }, composerBox, voiceStatus },
  );

  for (const [state, message, display] of [
    ['starting', 'Starting microphone…', 'Starting microphone…'],
    ['listening', 'Listening… Tap the microphone again to stop.', 'Listening… Tap the stop icon to finish.'],
    ['listening', 'Couldn’t recognize that phrase. Try speaking again.', 'Listening. Couldn’t recognize that phrase. Try speaking again.'],
    ['stopping', 'Finishing dictation…', 'Finishing dictation…'],
  ]) {
    voice.onDictation(state);
    voice.onStatus(message);
    assert.equal(input.placeholder, '');
    assert.equal(composerBox.dataset.dictationState, state);
    assert.equal(voiceStatus.dataset.dictationState, state);
    assert.equal(voiceStatus.textContent, display);
    assert.equal(revealed.at(-1), voiceStatus);
  }
  voice.onDictation('idle');
  voice.onStatus('Microphone access was denied.');
  assert.equal(voiceStatus.textContent, 'Microphone access was denied.');
  assert.equal(input.placeholder, 'Message Ledger');
  voice.onPlayback('reply-42');
  assert.equal(input.placeholder, '');
  voice.onPlayback(null);
  assert.equal(input.placeholder, 'Message Ledger');
  assert.equal(input.value, 'Keep my draft');
});
