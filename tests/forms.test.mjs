import test from 'node:test';
import assert from 'node:assert/strict';
import { listenFormReset, listenRadioGroupChange, resolveFormOwner } from '../dist/index.js';

const turn = () => new Promise(resolve => setTimeout(resolve, 10));
function rootFixture() {
  const root = new EventTarget();
  return {
    root,
    emit(type, target, canceled = false) {
      const event = new Event(type, { cancelable: true });
      Object.defineProperty(event, 'target', { value: target });
      // Cancel from a later listener during real dispatch, not from the
      // test after the event has already finished propagating.
      if (canceled) root.addEventListener(type, event => event.preventDefault(), { once: true });
      assert.equal(root.dispatchEvent(event), !canceled);
      return event;
    },
  };
}

test('form reset follows the current owner and runs only after native dispatch', async () => {
  const { root, emit } = rootFixture();
  const a = {}, b = {};
  const input = { form: a, getRootNode: () => root };
  let resets = 0;
  const stop = listenFormReset(input, () => resets++);
  assert.equal(resolveFormOwner(input), a);
  emit('reset', a);
  assert.equal(resets, 0);
  await turn();
  assert.equal(resets, 1);
  input.form = b;
  emit('reset', a);
  emit('reset', b);
  await turn();
  assert.equal(resets, 2);
  stop(); stop();
  emit('reset', b);
  await turn();
  assert.equal(resets, 2);
});

test('canceled, obsolete and disposed reset work is ignored', async () => {
  const { root, emit } = rootFixture();
  const a = {}, b = {};
  const input = { form: a, getRootNode: () => root };
  let calls = 0;
  const stop = listenFormReset(input, () => calls++);
  emit('reset', a, true);
  await turn();
  assert.equal(calls, 0);
  emit('reset', a);
  input.form = b;
  await turn();
  assert.equal(calls, 0);
  emit('reset', b);
  stop(); stop();
  await turn();
  assert.equal(calls, 0);
});

test('radio group change respects native name, owner and tree boundaries', async () => {
  const { root, emit } = rootFixture();
  const form = {};
  const radio = { tagName: 'INPUT', type: 'radio', name: 'choice', form, getRootNode: () => root };
  let calls = 0;
  const stop = listenRadioGroupChange(radio, () => calls++);
  emit('change', { ...radio });
  emit('change', { ...radio, name: 'other' });
  emit('change', { ...radio, form: {} });
  emit('change', { ...radio, getRootNode: () => new EventTarget() });
  emit('change', { ...radio, type: 'checkbox' });
  await turn();
  assert.equal(calls, 1);
  radio.name = '';
  emit('change', { ...radio });
  emit('change', radio);
  await turn();
  assert.equal(calls, 2);
  emit('change', radio);
  stop();
  await turn();
  assert.equal(calls, 2);
});

test('form reset captures separate continuations before dispatch completes', async () => {
  const {root,emit}=rootFixture(), owner={};
  const input={form:owner,getRootNode:()=>root};
  let revision=0;
  const observed=[],captured=[];
  const stop=listenFormReset(input,{
    capture(){
      const ticket=revision;
      captured.push(ticket);
      return ()=>observed.push({ticket,current:revision});
    }
  });
  emit('reset',owner);
  revision++;
  emit('reset',owner,true);
  revision++;
  emit('reset',owner);
  revision++;
  assert.deepEqual(captured,[0,1,2]);
  assert.deepEqual(observed,[]);
  await turn();
  assert.deepEqual(observed,[{ticket:0,current:3},{ticket:2,current:3}]);
  emit('reset',owner);
  stop();
  await turn();
  assert.equal(observed.length,2);
});

test('capturing a reset may dispose the listener without leaving deferred work', async () => {
  const {root,emit}=rootFixture(),owner={};
  const input={form:owner,getRootNode:()=>root};
  let calls=0;
  const stop=listenFormReset(input,{capture(){stop();return ()=>calls++;}});
  emit('reset',owner);
  await turn();
  assert.equal(calls,0);
});

test('reset subscription refreshes connected ancestry and releases the previous root and owner', async () => {
  const first = rootFixture(), second = rootFixture();
  const a = new EventTarget(), b = new EventTarget();
  let callback, observed = new Map(), disconnects = 0;
  class Observer {
    constructor(notify) { callback = notify; }
    observe(node, options) { observed.set(node, options); }
    disconnect() { observed.clear(); disconnects++; }
  }
  let tree = first.root;
  const parent = { parentNode: first.root };
  const input = { form: a, parentNode: parent, getRootNode: () => tree, ownerDocument: { defaultView: { MutationObserver: Observer } } };
  const captures = [], calls = [];
  const stop = listenFormReset(input, { capture() { const n = captures.length; captures.push(n); return () => calls.push(n); } });
  assert.deepEqual([...observed.keys()], [input, parent, first.root]);
  assert.deepEqual(observed.get(parent), { childList: true });
  first.emit('reset', a);
  parent.parentNode = tree = second.root;
  input.form = b;
  callback();
  assert.deepEqual([...observed.keys()], [input, parent, second.root]);
  first.emit('reset', a);
  first.emit('reset', b);
  a.dispatchEvent(new Event('reset'));
  second.emit('reset', b, true);
  second.emit('reset', b);
  callback();
  await turn();
  assert.deepEqual(captures, [0, 1, 2]);
  assert.deepEqual(calls, [2]);
  const before = disconnects;
  stop(); stop(); stop.refresh(); callback();
  assert.equal(disconnects, before + 1);
  assert.equal(observed.size, 0);
  second.emit('reset', b);
  await turn();
  assert.deepEqual(captures, [0, 1, 2]);
});

test('same-owner moves support immediate reset, and explicit refresh supports a different owner', async () => {
  const first = rootFixture(), second = rootFixture();
  const a = new EventTarget(), b = new EventTarget();
  let tree = first.root;
  const input = { form: a, getRootNode: () => tree };
  let captures = 0, calls = 0;
  const stop = listenFormReset(input, { capture() { captures++; return () => calls++; } });
  tree = second.root;
  a.dispatchEvent(new Event('reset', { cancelable: true }));
  await turn();
  assert.deepEqual([captures, calls], [1, 1]);
  input.form = b;
  stop.refresh();
  first.emit('reset', b);
  second.emit('reset', b);
  // A later move invalidates already captured work, including same-owner moves.
  tree = first.root;
  stop.refresh();
  await turn();
  assert.deepEqual([captures, calls], [2, 1]);
  first.emit('reset', b);
  await turn();
  assert.deepEqual([captures, calls], [3, 2]);
  stop();
  first.emit('reset', b);
  await turn();
  assert.deepEqual([captures, calls], [3, 2]);
});

test('radio reconciliation follows a connected move and drops work from the previous group', async () => {
  const first = rootFixture(), second = rootFixture();
  const originalOwner = {}, nextOwner = {};
  let notify;
  const watched = new Set();
  class Observer {
    constructor(callback) { notify = callback; }
    observe(node) { watched.add(node); }
    disconnect() { watched.clear(); }
  }
  let tree = first.root;
  const parent = { parentNode: first.root };
  const radio = {
    tagName: 'INPUT', type: 'radio', name: 'choice', form: originalOwner,
    getRootNode: () => tree, parentNode: parent, ownerDocument: { defaultView: { MutationObserver: Observer } },
  };
  let reconciliations = 0;
  const stop = listenRadioGroupChange(radio, () => reconciliations++);
  first.emit('change', { ...radio });
  await turn();
  assert.equal(reconciliations, 1);

  first.emit('change', { ...radio });
  parent.parentNode = tree = second.root;
  radio.form = nextOwner;
  notify?.();
  first.emit('change', { ...radio, form: originalOwner, getRootNode: () => first.root });
  second.emit('change', { ...radio }, true);
  second.emit('change', { ...radio });
  await turn();
  assert.equal(reconciliations, 2);
  assert.equal(watched.has(first.root), false);
  assert.equal(watched.has(second.root), true);

  second.emit('change', { ...radio });
  stop(); stop();
  notify?.();
  await turn();
  assert.equal(watched.size, 0);
  assert.equal(reconciliations, 2);
});
