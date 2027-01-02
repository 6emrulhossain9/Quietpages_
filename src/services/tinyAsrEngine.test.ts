import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_VOICE_ENGINE,
  TINYASR_ASSETS,
  TINYASR_LANGUAGES,
  applyTinyAsrEvents,
  clampProgressPercent,
  createEmptyTranscriptState,
  formatTinyAsrWords,
  getTinyAsrLanguageOption,
  getTinyAsrModelUrl,
  isAllowedTinyAsrModelUrl,
  isGzipBuffer,
  joinTinyAsrText,
  pickTinyAsrLanguage,
  resampleFloat32To16k,
  resolveRadialVoiceAction,
  resolveTinyAsrSessionCode,
} from './tinyAsrEngine';

test('ACTIVE_VOICE_ENGINE is enabled for TinyASR testing', () => {
  assert.equal(ACTIVE_VOICE_ENGINE, 'tinyasr');
});

test('resolveRadialVoiceAction follows first-time, TinyASR, Legacy, and stop rules', () => {
  assert.equal(resolveRadialVoiceAction(null, true), 'stop');
  assert.equal(resolveRadialVoiceAction('tinyasr', true), 'stop');
  assert.equal(resolveRadialVoiceAction('legacy', true), 'stop');
  assert.equal(resolveRadialVoiceAction(null, false), 'pick-engine');
  assert.equal(resolveRadialVoiceAction('tinyasr', false), 'pick-language');
  assert.equal(resolveRadialVoiceAction('legacy', false), 'start-legacy');
});

test('TINYASR_LANGUAGES includes dedicated Bengali model and verified URLs', () => {
  const bn = getTinyAsrLanguageOption('bn');
  assert.equal(bn.label, 'Bengali');
  assert.equal(bn.modelFile, 'bn.tzf');
  assert.equal(bn.modelCode, 'bn');
  assert.equal(isAllowedTinyAsrModelUrl(getTinyAsrModelUrl(bn)), true);
  assert.equal(resolveTinyAsrSessionCode(bn, 'bn-BD'), 'bn');

  const en = getTinyAsrLanguageOption('en');
  assert.equal(resolveTinyAsrSessionCode(en, 'en-GB'), 'en-GB');
  assert.equal(resolveTinyAsrSessionCode(en, 'bn-BD'), 'en-US');

  assert.equal(getTinyAsrLanguageOption('unknown-lang').id, 'en');
  for (const lang of TINYASR_LANGUAGES) {
    assert.equal(isAllowedTinyAsrModelUrl(getTinyAsrModelUrl(lang)), true);
  }
});

test('isAllowedTinyAsrModelUrl accepts only pinned Hugging Face TinyASR model paths', () => {
  const enUrl = getTinyAsrModelUrl(getTinyAsrLanguageOption('en'));
  assert.equal(isAllowedTinyAsrModelUrl(enUrl), true);
  assert.equal(isAllowedTinyAsrModelUrl(TINYASR_ASSETS.vadUrl), true);
  assert.equal(isAllowedTinyAsrModelUrl('https://evil.example/en.tzf.gz'), false);
  assert.equal(
    isAllowedTinyAsrModelUrl(
      'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/../other.bin',
    ),
    false,
  );
  assert.equal(
    isAllowedTinyAsrModelUrl(
      'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en.tzf.gz?token=x',
    ),
    false,
  );
  assert.equal(isAllowedTinyAsrModelUrl(''), false);
});

test('clampProgressPercent handles edge cases and clamps 0..100', () => {
  assert.equal(clampProgressPercent(0, 100), 0);
  assert.equal(clampProgressPercent(42, 100), 42);
  assert.equal(clampProgressPercent(150, 100), 100);
  assert.equal(clampProgressPercent(-10, 100), 0);
  assert.equal(clampProgressPercent(10, 0), 0);
  assert.equal(clampProgressPercent(Number.NaN, 100), 0);
});

test('isGzipBuffer checks magic bytes 0x1f 0x8b safely', () => {
  assert.equal(isGzipBuffer(new Uint8Array([0x1f, 0x8b, 0x08]).buffer), true);
  assert.equal(isGzipBuffer(new Uint8Array([0x00, 0x61, 0x73, 0x6d]).buffer), false);
  assert.equal(isGzipBuffer(new Uint8Array([0x1f]).buffer), false);
  assert.equal(isGzipBuffer(new ArrayBuffer(0)), false);
});

test('pickTinyAsrLanguage maps supported English locale variants', () => {
  assert.equal(pickTinyAsrLanguage('en-US'), 'en-US');
  assert.equal(pickTinyAsrLanguage('en-GB'), 'en-GB');
  assert.equal(pickTinyAsrLanguage('en-IE'), 'en-GB');
  assert.equal(pickTinyAsrLanguage('en-NZ'), 'en-GB');
  assert.equal(pickTinyAsrLanguage('en-AU'), 'en-AU');
  assert.equal(pickTinyAsrLanguage('en-CA'), 'en-CA');
  assert.equal(pickTinyAsrLanguage('fr-FR'), 'en-US');
  assert.equal(pickTinyAsrLanguage(undefined), 'en-US');
});

test('formatTinyAsrWords handles spacing, joined tokens, and newlines', () => {
  assert.equal(
    formatTinyAsrWords([
      { text: 'Hello' },
      { text: ',', join: true },
      { text: 'world' },
      { text: '.', join: true },
      { text: '\n\n' },
      { text: 'Next' },
      { text: 'line' },
    ]),
    'Hello, world.\n\nNext line',
  );
  assert.equal(formatTinyAsrWords([]), '');
});

test('applyTinyAsrEvents handles commit, partial, and replace lifecycle', () => {
  let state = createEmptyTranscriptState();

  const p1 = applyTinyAsrEvents(state, [
    { type: 'partial', open: [{ text: 'testing' }], tail: [{ text: 'one' }] },
  ]);
  state = p1.state;
  assert.equal(p1.rendered.finalText, '');
  assert.equal(p1.rendered.interimText, 'testing one');

  const c1 = applyTinyAsrEvents(state, [
    { type: 'commit', words: [{ text: 'Testing' }, { text: 'one' }, { text: 'two.' }] },
  ]);
  state = c1.state;
  assert.equal(c1.rendered.finalText, 'Testing one two.');
  assert.equal(c1.rendered.interimText, '');

  const r1 = applyTinyAsrEvents(state, [
    { type: 'replace', words: [{ text: 'Testing' }, { text: 'one,' }, { text: 'two.' }] },
  ]);
  assert.equal(r1.rendered.finalText, 'Testing one, two.');
  assert.equal(r1.rendered.interimText, '');
  assert.equal(joinTinyAsrText('Hello', 'world'), 'Hello world');
  assert.equal(joinTinyAsrText('Hello', ''), 'Hello');
  assert.equal(joinTinyAsrText('', 'world'), 'world');
});

test('resampleFloat32To16k preserves 16 kHz and downsamples 48 kHz cleanly', () => {
  const input16k = new Float32Array([0.1, 0.2, 0.3, 0.4]);
  assert.equal(resampleFloat32To16k(input16k, 16000).length, 4);

  const input48k = new Float32Array(4800);
  for (let i = 0; i < input48k.length; i += 1) {
    input48k[i] = Math.sin((2 * Math.PI * 440 * i) / 48000);
  }
  const out = resampleFloat32To16k(input48k, 48000);
  assert.equal(out.length, 1600);
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak > 0.85 && peak <= 1.01, `expected sane peak amplitude, got ${peak}`);

  assert.equal(resampleFloat32To16k(new Float32Array(0), 48000).length, 0);
  assert.equal(resampleFloat32To16k(input16k, 0).length, 0);
});
