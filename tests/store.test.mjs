import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createCleanupScope } from '../dist/index.js';

test('store snapshots have stable identity and only actual replacements notify', () => {
  const initial = { value: 1 };
  const store = createStore(initial);
  const { getSnapshot, setSnapshot, subscribe } = store;
  const seen = [];
  const stop = subscribe(() => seen.push(getSnapshot()));
  assert.equal(getSnapshot(), initial);
  assert.equal(setSnapshot(initial), false);
  const next = { value: 2 };
  assert.equal(setSnapshot(next), true);
  assert.equal(getSnapshot(), next);
  assert.deepEqual(seen, [next]);
  stop(); stop();
  setSnapshot({ value: 3 });
  assert.equal(seen.length, 1);
});
test('subscriptions are independent and removal during notification takes effect immediately', () => {
  const store = createStore(0);
  let stopSecond = () => {};
  const seen = [];
  store.subscribe(() => { seen.push('first'); stopSecond(); });
  stopSecond = store.subscribe(() => seen.push('second'));
  const duplicate = () => seen.push('duplicate');
  const remove = store.subscribe(duplicate);
  store.subscribe(duplicate);
  remove();
  store.setSnapshot(1);
  assert.deepEqual(seen, ['first', 'duplicate']);
});
test('reentrant updates are delivered in a later nonrecursive notification round', () => {
  const store = createStore(0);
  let depth = 0;
  const seen = [];
  store.subscribe(() => {
    assert.equal(++depth, 1);
    seen.push(store.getSnapshot());
    if (store.getSnapshot() === 1) store.setSnapshot(2);
    depth--;
  });
  store.setSnapshot(1);
  assert.deepEqual(seen, [1, 2]);
  assert.equal(store.getSnapshot(), 2);
});
test('failing subscribers do not starve others, roll back committed state or prevent later writes', () => {
  const store = createStore(0);
  const first = new Error('first listener failed'), second = new Error('second listener failed');
  const seen = [];
  const stopFirst = store.subscribe(() => { throw first; });
  store.subscribe(() => seen.push(store.getSnapshot()));
  const stopSecond = store.subscribe(() => { throw second; });
  assert.throws(() => store.setSnapshot(1), err => {
    assert.ok(err instanceof AggregateError);
    assert.deepEqual(err.errors, [first, second]);
    return true;
  });
  assert.deepEqual(seen, [1]);
  assert.equal(store.getSnapshot(), 1);
  stopFirst(); stopSecond();
  assert.equal(store.setSnapshot(2), true);
  assert.equal(store.getSnapshot(), 2);
  assert.deepEqual(seen, [1, 2]);
});
test('destroy is idempotent, ends subscriptions, and leaves the final snapshot readable', () => {
  const store = createStore(0);
  let count = 0;
  store.subscribe(() => store.destroy());
  const stop = store.subscribe(() => count++);
  store.setSnapshot(1);
  store.destroy(); stop();
  assert.equal(count, 0);
  assert.equal(store.getSnapshot(), 1);
  assert.throws(() => store.subscribe(() => {}), /destroyed/);
  assert.throws(() => store.setSnapshot(2), /destroyed/);
});
test('cleanup scope disposes in LIFO order and individual releases are idempotent', () => {
  const scope = createCleanupScope();
  const calls = [];
  scope.add(() => calls.push(1));
  const release = scope.add(() => calls.push(2));
  scope.add(() => calls.push(3));
  release(); release();
  assert.deepEqual(calls, [2]);
  scope.dispose(); scope.dispose();
  assert.deepEqual(calls, [2, 3, 1]);
  assert.equal(scope.disposed, true);
  scope.add(() => calls.push(4))();
  assert.deepEqual(calls, [2, 3, 1, 4]);
});
test('cleanup attempts every registered disposer and aggregates failures in disposal order', () => {
  const scope = createCleanupScope();
  const calls = [];
  const first = new Error('first cleanup'), last = new Error('last cleanup');
  scope.add(() => { calls.push('first'); throw first; });
  scope.add(() => calls.push('middle'));
  scope.add(() => { calls.push('last'); throw last; });
  assert.throws(() => scope.dispose(), err => {
    assert.ok(err instanceof AggregateError);
    assert.deepEqual(err.errors, [last, first]);
    return true;
  });
  assert.deepEqual(calls, ['last', 'middle', 'first']);
  assert.equal(scope.disposed, true);
  assert.doesNotThrow(() => scope.dispose());
  assert.deepEqual(calls, ['last', 'middle', 'first']);
});

test('store uses Object.is for NaN and signed zero snapshots', () => {
  const store = createStore(NaN);
  const seen = [];
  store.subscribe(() => seen.push(store.getSnapshot()));
  assert.equal(store.setSnapshot(NaN), false);
  assert.deepEqual(seen, []);
  assert.equal(store.setSnapshot(0), true);
  assert.equal(store.setSnapshot(-0), true);
  assert.equal(store.setSnapshot(-0), false);
  assert.deepEqual(seen, [0, -0]);
  assert.equal(store.getSnapshot(), -0);
});
test('adding cleanup after disposal invokes it immediately and the returned handle is inert', () => {
  const scope = createCleanupScope();
  scope.dispose();
  let calls = 0;
  const release = scope.add(() => calls++);
  assert.equal(calls, 1);
  release(); release(); scope.dispose();
  assert.equal(calls, 1);
});
