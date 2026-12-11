import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createCleanupScope } from '../dist/index.js';

test('new subscriptions start with the next notification round, and reentrant writes report replacements', () => {
  const store = createStore(0);
  const seen = [], results = [];
  let stopLate;
  const stop = store.subscribe(() => {
    const value = store.getSnapshot();
    seen.push(['first', value]);
    if (value === 1) {
      stopLate = store.subscribe(() => seen.push(['late', store.getSnapshot()]));
      results.push(store.setSnapshot(2), store.setSnapshot(2));
    }
  });
  try {
    assert.equal(store.setSnapshot(1), true);
    assert.deepEqual(results, [true, false]);
    assert.deepEqual(seen, [['first', 1], ['first', 2], ['late', 2]]);
    assert.equal(store.getSnapshot(), 2);
    assert.equal(store.setSnapshot(3), true);
    assert.deepEqual(seen, [['first', 1], ['first', 2], ['late', 2], ['first', 3], ['late', 3]]);
  } finally { stop(); stopLate?.(); store.destroy(); }
});

test('a destroyed store rejects even an identical snapshot without notifying retired subscribers', () => {
  const initial = Object.freeze({ value: 1 });
  const store = createStore(initial);
  const stop = store.subscribe(() => assert.fail('Destroyed subscriber must not run'));
  store.destroy();
  assert.throws(() => store.setSnapshot(initial), /destroyed/);
  assert.throws(() => store.setSnapshot({ value: 1 }), /destroyed/);
  assert.equal(store.getSnapshot(), initial);
  stop();
});

test('a release is already inactive during its callback and remains inactive after failure', () => {
  const scope = createCleanupScope();
  const failure = new Error('resource cleanup failed');
  const calls = [];
  const release = scope.add(() => {
    calls.push('release');
    if (calls.length === 1) release();
    throw failure;
  });
  assert.throws(() => release(), error => error === failure);
  assert.deepEqual(calls, ['release']);
  assert.doesNotThrow(() => release());
  scope.add(() => calls.push('remaining'));
  scope.dispose();
  assert.deepEqual(calls, ['release', 'remaining']);
});

test('disposal marks the scope closed before invoking callbacks and handles reentrant registration immediately', () => {
  const scope = createCleanupScope();
  const calls = [];
  scope.add(() => calls.push('first'));
  scope.add(() => {
    calls.push('last');
    assert.equal(scope.disposed, true);
    const late = scope.add(() => calls.push('late'));
    assert.deepEqual(calls, ['last', 'late']);
    late();
    scope.dispose();
    calls.push('returned');
  });
  scope.dispose();
  assert.equal(scope.disposed, true);
  assert.deepEqual(calls, ['last', 'late', 'returned', 'first']);
  const failure = new Error('late registration failed');
  assert.throws(() => scope.add(() => { throw failure; }), error => error === failure);
  assert.equal(scope.disposed, true);
  assert.doesNotThrow(() => scope.dispose());
});

test('releasing one of two subscriptions to the same callback repeatedly never releases the other', () => {
  const store = createStore(0);
  const seen = [];
  const listener = () => seen.push(store.getSnapshot());
  const releaseFirst = store.subscribe(listener);
  const releaseSecond = store.subscribe(listener);
  store.setSnapshot(1);
  assert.deepEqual(seen, [1, 1]);
  releaseFirst();
  releaseFirst();
  store.setSnapshot(2);
  assert.deepEqual(seen, [1, 1, 2]);
  releaseSecond();
  store.setSnapshot(3);
  assert.deepEqual(seen, [1, 1, 2]);
  store.destroy();
});

test('duplicate cleanup registrations each execute independently exactly once', () => {
  const scope = createCleanupScope();
  const seen = [];
  const cleanup = () => seen.push('cleanup');
  const releaseFirst = scope.add(cleanup);
  const releaseSecond = scope.add(cleanup);
  releaseFirst();
  releaseFirst();
  assert.deepEqual(seen, ['cleanup']);
  scope.dispose();
  assert.deepEqual(seen, ['cleanup', 'cleanup']);
  releaseSecond();
  assert.deepEqual(seen, ['cleanup', 'cleanup']);
});

test('listener failures across reentrant notification rounds are aggregated without rolling back the latest snapshot', () => {
  const store = createStore(0);
  const firstError = new Error('initial notification failed');
  const laterError = new Error('reentrant notification failed');
  const seen = [];
  const stop = store.subscribe(() => {
    const value = store.getSnapshot();
    if (value === 1) {
      store.setSnapshot(2);
      throw firstError;
    }
    if (value === 2) throw laterError;
  });
  const stopObserver = store.subscribe(() => seen.push(store.getSnapshot()));
  try {
    assert.throws(() => store.setSnapshot(1), error => {
      assert.ok(error instanceof AggregateError);
      assert.equal(error.errors.length, 2);
      assert.equal(error.errors[0], firstError);
      assert.equal(error.errors[1], laterError);
      return true;
    });
    assert.equal(store.getSnapshot(), 2);
    assert.ok(seen.includes(2), 'a healthy subscriber observes the committed reentrant snapshot');
    stop();
    assert.equal(store.setSnapshot(3), true);
    assert.equal(seen.at(-1), 3);
  } finally { stop(); stopObserver(); store.destroy(); }
});

test('structurally equal object snapshots are independent replacements by identity', () => {
  const initial = Object.freeze({ value: 1 });
  const next = Object.freeze({ value: 1 });
  const store = createStore(initial);
  const observed = [];
  const stop = store.subscribe(() => observed.push(store.getSnapshot()));
  try {
    assert.deepEqual(observed, []);
    assert.equal(store.setSnapshot(next), true);
    assert.equal(store.getSnapshot(), next);
    assert.equal(observed.length, 1);
    assert.equal(observed[0], next);
    assert.equal(store.setSnapshot(next), false);
    assert.equal(observed.length, 1);
    assert.equal(store.setSnapshot(initial), true);
    assert.equal(store.getSnapshot(), initial);
    assert.equal(observed.length, 2);
    assert.equal(observed[1], initial);
  } finally { stop(); store.destroy(); }
});
