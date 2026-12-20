import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, type StorageLike } from '../core/dom.ts';
import { clampStep, createStore, parseSettings, parseSteps, withSetting } from './state.ts';

const memoryStorage = (): StorageLike & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
};

test('a null StorageLike reads nothing and refuses writes without throwing', () => {
  const store = createStore(null);
  assert.equal(store.get('cp:settings'), null);
  assert.equal(store.set('cp:settings', '{}'), false);
});

test('a throwing StorageLike (sandboxed frame, quota, privacy mode) never throws through the store', () => {
  const hostile: StorageLike = {
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('QuotaExceededError'); },
  };
  const store = createStore(hostile);
  assert.equal(store.get('cp:abcd1234:steps'), null);
  assert.equal(store.set('cp:abcd1234:steps', '{}'), false, 'a failed write reports false so the page can show its note');
  const odd = createStore({ getItem: () => 42 as unknown as string, setItem: () => undefined });
  assert.equal(odd.get('cp:settings'), null, 'a non-string value reads as missing');
});

test('a working store round-trips', () => {
  const storage = memoryStorage();
  const store = createStore(storage);
  assert.equal(store.set('cp:settings', '{"v":1}'), true);
  assert.equal(store.get('cp:settings'), '{"v":1}');
});

test('settings: missing, corrupt or foreign JSON reads as the defaults (read-aloud off)', () => {
  for (const raw of [null, '', '{', 'null', '[]', '42', '"dark"', '{"theme":', 'undefined', '\u0000']) {
    assert.deepEqual(parseSettings(raw), DEFAULT_SETTINGS, String(raw));
  }
  assert.equal(DEFAULT_SETTINGS.speech, false);
  assert.equal(DEFAULT_SETTINGS.spot, false);
});

test('settings: each field is validated on its own', () => {
  const s = parseSettings(JSON.stringify({ theme: 'contrast', size: '999', lh: '1.8', motion: 'fast', spot: true, speech: 'yes' }));
  assert.deepEqual(s, { v: 1, theme: 'contrast', size: '100', lh: '1.8', motion: 'system', spot: true, speech: false });
  assert.equal(parseSettings('{"theme":"__proto__"}').theme, 'system');
  assert.equal(parseSettings('{"size":125}').size, '100', 'numbers are not size strings');
});

test('withSetting changes one valid value and ignores anything else', () => {
  const s = withSetting(DEFAULT_SETTINGS, 'theme', 'dark');
  assert.equal(s.theme, 'dark');
  assert.equal(withSetting(s, 'theme', 'neon').theme, 'dark');
  assert.equal(withSetting(s, 'size', '200').size, '200');
  assert.equal(withSetting(s, 'lh', '2').lh, '2');
  assert.equal(withSetting(s, 'motion', 'reduce').motion, 'reduce');
  assert.equal(withSetting(s, 'spot', true).spot, true);
  assert.equal(withSetting(s, 'speech', true).speech, true);
  assert.equal(withSetting(s, 'speech', 'true').speech, false, 'toggles need a real boolean');
  assert.equal(withSetting(s, 'nonsense', 'x'), s);
  assert.equal(DEFAULT_SETTINGS.theme, 'system', 'the defaults are never mutated');
});

test('steps: corrupt JSON reads as no progress', () => {
  for (const raw of [null, '', '{', '[]', 'true', '{"done":"t1"}']) {
    assert.deepEqual(parseSteps(raw), { v: 1, done: [], current: 0, oneStep: false }, String(raw));
  }
});

test('steps: only well-formed, distinct step ids survive; current must be a whole number', () => {
  const s = parseSteps(JSON.stringify({ done: ['t1', 't1', 't3', 's2', 't0', 'x', 7, null, 't01', 't999999'], current: 2, oneStep: true }));
  assert.deepEqual(s, { v: 1, done: ['t1', 't3'], current: 2, oneStep: true });
  for (const current of [-1, 1.5, '3', Number.MAX_SAFE_INTEGER]) assert.equal(parseSteps(JSON.stringify({ current })).current, 0, String(current));
  assert.equal(parseSteps('{"oneStep":"true"}').oneStep, false);
});

test('clampStep keeps the current step inside the list', () => {
  assert.equal(clampStep(5, 3), 2);
  assert.equal(clampStep(-2, 3), 0);
  assert.equal(clampStep(1, 3), 1);
  assert.equal(clampStep(4, 0), 0, 'no steps: 0');
});
