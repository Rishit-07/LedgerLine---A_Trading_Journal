import test from 'node:test';
import assert from 'node:assert/strict';
import { appendDictation, chooseLocalVoice, createCoachVoice } from '../src/pages/coach-voice.js';

function fixture({ supported = true, voices = [] } = {}) {
  const env = new EventTarget();
  env.document = new EventTarget();
  env.document.visibilityState = 'visible';
  env.navigator = {};
  env.setTimeout = setTimeout;
  env.clearTimeout = clearTimeout;
  let recognition;
  let utterance;
  let cancelled = 0;
  let aborted = 0;
  let stopped = 0;
  if (supported) {
    env.SpeechRecognition = class {
      constructor() { recognition = this; }
      start() {}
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
  const playback = [];
  const states = [];
  const available = [];
  const coach = createCoachVoice({
    glow, env, language: 'en-IN', signal: controller.signal,
    onText: (text) => { drafts.push(text); },
    onStatus: (message) => { status.push(message); },
    onDictation: (state) => { states.push(state); },
    onPlayback: (key) => { playback.push(key); },
    onVoices: (ready) => { available.push(ready); },
  });
  return {
    env, controller, coach, log, drafts, status, playback, states, available,
    get recognition() { return recognition; },
    get utterance() { return utterance; },
    get cancelled() { return cancelled; },
    get aborted() { return aborted; },
    get stopped() { return stopped; },
  };
}

const result = (text, isFinal = true) => Object.assign([{ transcript: text }], { isFinal });

test('edits and typed text are preserved when final dictation arrives, without splitting Unicode', () => {
  assert.equal(appendDictation('What changed?', ' Today in my trades? '), 'What changed? Today in my trades?');
  assert.equal(appendDictation('Draft:\n', ' today '), 'Draft:\ntoday');
  assert.equal(appendDictation('a', '🚀b', 4), 'a 🚀');
  assert.equal(appendDictation('a', '🚀b', 3), 'a');
  assert.equal(appendDictation('a', '\t\n'), 'a');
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

test('microphone is off until explicitly started; only final speech is written, never auto-sent', () => {
  const f = fixture();
  assert.equal(f.recognition, undefined);
  assert.equal(f.coach.isDictating(), false);
  assert.equal(f.coach.startDictation(), true);
  f.recognition.onstart();
  f.recognition.onresult({ resultIndex: 0, results: [result('interim', false)] });
  f.recognition.onresult({ resultIndex: 0, results: [result('First phrase')] });
  f.recognition.onresult({ resultIndex: 0, results: [result('First phrase'), result('Second phrase')] });
  assert.deepEqual(f.drafts, ['First phrase', 'Second phrase']);
  assert.equal(f.coach.isDictating(), true);
  f.coach.stopDictation();
  assert.equal(f.stopped, 1);
  f.recognition.onend();
  assert.equal(f.coach.isDictating(), false);
  assert.deepEqual(f.states, ['starting', 'listening', 'stopping', 'idle']);
  assert.equal(f.status.at(-1), 'Review your dictated text, then send it.');
  f.controller.abort();
});

test('navigation aborts recognition and releases a media stream even if permission resolves late', async () => {
  const f = fixture();
  let resolve;
  let trackStops = 0;
  f.env.navigator.mediaDevices = { getUserMedia: () => new Promise((r) => { resolve = r; }) };
  f.coach.startDictation();
  f.recognition.onstart();
  await Promise.resolve();
  f.controller.abort();
  resolve({ getTracks: () => [{ stop: () => { trackStops++; } }] });
  await new Promise(setImmediate);
  assert.equal(f.aborted, 1);
  assert.equal(trackStops, 1);
  assert.ok(f.log.includes('disposed'));
  f.recognition.onresult({ resultIndex: 0, results: [result('Stale speech')] });
  assert.deepEqual(f.drafts, []);
});

test('stopping or hiding the page releases an attached analyser and never queues recognition again', async () => {
  const f = fixture();
  let trackStops = 0;
  const stream = { getTracks: () => [{ stop: () => { trackStops++; } }] };
  f.env.navigator.mediaDevices = { getUserMedia: async () => stream };
  f.coach.startDictation();
  f.recognition.onstart();
  await new Promise(setImmediate);
  assert.ok(f.log.includes(stream));
  f.env.document.visibilityState = 'hidden';
  f.env.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(trackStops, 1);
  assert.equal(f.aborted, 1);
  assert.equal(f.coach.isDictating(), false);
  f.controller.abort();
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
