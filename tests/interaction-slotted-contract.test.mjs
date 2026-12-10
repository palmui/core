import test from 'node:test';
import assert from 'node:assert/strict';
import { listenOutsideInteraction } from '../dist/index.js';

// Model the composed paths observed by each listener on native closed roots.
// A slotted light-DOM host belongs to the document, not the slot's shadow tree.
function fixture() {
  const doc = new EventTarget();
  const element = (root = doc) => Object.assign(new EventTarget(), {
    ownerDocument: doc, isConnected: true, getRootNode: () => root,
  });
  const outerHost = element();
  const outer = Object.assign(new EventTarget(), { host: outerHost });
  const slot = element(outer), outerProtected = element(outer);
  const innerHost = element();
  const inner = Object.assign(new EventTarget(), { host: innerHost });
  const innerProtected = element(inner), sibling = element(inner);
  function deliver(event, target, path) {
    Object.defineProperty(event, 'composedPath', { configurable: true, value: () => path });
    target.dispatchEvent(event);
  }
  function dispatch(event, target, wrapper) {
    const outsidePath = [innerHost, outerHost, doc];
    const slotPath = [innerHost, slot, ...(wrapper ? [wrapper] : []), outer, outerHost, doc];
    deliver(event, doc, outsidePath);
    deliver(event, outer, slotPath);
    if (target !== innerHost) deliver(event, inner, [target, inner, ...outsidePath]);
    deliver(event, innerHost, outsidePath);
    deliver(event, outerHost, [outerHost, doc]);
  }
  return { doc, outerHost, outer, outerProtected, innerHost, innerProtected, sibling, dispatch, deliver };
}

test('a protected closed-root surface stays inside when its host is assigned to another observed root', () => {
  const f = fixture(), received = [];
  const stop = listenOutsideInteraction([f.outerProtected, f.innerProtected], event => received.push(event));
  try {
    const event = new Event('pointerdown');
    f.dispatch(event, f.innerProtected);
    assert.deepEqual(received, []);
    f.dispatch(event, f.sibling);
    assert.deepEqual(received, [event]);
    f.dispatch(event, f.innerHost);
    assert.deepEqual(received, [event, event]);
    f.dispatch(event, f.innerProtected);
    assert.deepEqual(received, [event, event]);
  } finally { stop(); }
});

test('a protected slot ancestor suppresses outside delivery even when a later root cannot see it', () => {
  const f = fixture(), received = [];
  const stop = listenOutsideInteraction([f.outerProtected, f.innerProtected], event => received.push(event));
  try {
    const event = new Event('pointerdown');
    f.dispatch(event, f.sibling, f.outerProtected);
    assert.deepEqual(received, []);
    f.dispatch(event, f.innerHost, f.outerProtected);
    assert.deepEqual(received, []);
    f.deliver(event, f.doc, [f.outerHost, f.doc]);
    f.deliver(event, f.outerHost, [f.outerHost, f.doc]);
    assert.deepEqual(received, [event]);
  } finally { stop(); }
});
