import test from 'node:test';
import assert from 'node:assert/strict';
import { listenOutsideInteraction } from '../dist/index.js';

function element(doc, tree = doc) {
  return { ownerDocument: doc, isConnected: true, getRootNode: () => tree };
}
function shadow(host) {
  return Object.assign(new EventTarget(), { host });
}
function fire(tree, path, type = 'pointerdown') {
  const event = new Event(type);
  Object.defineProperty(event, 'composedPath', { value: () => path });
  tree.dispatchEvent(event);
}
test('closed and nested shadow boundaries refine retargeted paths without duplicate outside callbacks', () => {
  const doc = new EventTarget(), outer = element(doc), a = shadow(outer);
  const inner = element(doc, a), b = shadow(inner), protectedNode = element(doc, b);
  const sibling = element(doc, b), other = element(doc, a);
  let calls = 0;
  const stop = listenOutsideInteraction([protectedNode], () => calls++);
  fire(doc, [outer, doc]); fire(a, [inner, a, outer, doc]); fire(b, [protectedNode, b, inner, a, outer, doc]);
  assert.equal(calls, 0);
  fire(doc, [outer, doc]); fire(a, [inner, a, outer, doc]); fire(b, [sibling, b, inner, a, outer, doc]);
  assert.equal(calls, 1);
  fire(doc, [outer, doc], 'focusin'); fire(a, [other, a, outer, doc], 'focusin');
  assert.equal(calls, 2);
  fire(doc, [element(doc), doc]); assert.equal(calls, 3);
  stop(); stop(); fire(doc, [element(doc), doc]); assert.equal(calls, 3);
});
test('multiple protected surfaces, ancestor containment and pointer-only mode', () => {
  const doc = new EventTarget(), host = element(doc), root = shadow(host);
  const anchor = element(doc), popup = element(doc, root), sibling = element(doc, root);
  let calls = 0;
  const stop = listenOutsideInteraction([anchor, popup, popup], () => calls++, false);
  fire(doc, [anchor, doc]); fire(doc, [host, doc]); fire(root, [popup, root, host, doc]);
  assert.equal(calls, 0);
  fire(doc, [host, doc]); fire(root, [sibling, root, host, doc]); assert.equal(calls, 1);
  fire(doc, [element(doc), doc], 'focusin'); assert.equal(calls, 1);
  popup.isConnected = false; fire(doc, [element(doc), doc]); assert.equal(calls, 1);
  stop();
  const nested = listenOutsideInteraction([host, popup].filter(node => node.isConnected), () => calls++);
  fire(doc, [host, doc]); assert.equal(calls, 1); nested();
  assert.throws(() => listenOutsideInteraction([], () => {}), TypeError);
  assert.throws(() => listenOutsideInteraction([anchor, element(new EventTarget())], () => {}), TypeError);
  assert.throws(() => listenOutsideInteraction([popup], () => {}), TypeError);
});
