import test from 'node:test';
import assert from 'node:assert/strict';
import { listenOutsideInteraction } from '../dist/index.js';

function element(doc, tree = doc) {
  return Object.assign(new EventTarget(), { ownerDocument: doc, isConnected: true, getRootNode: () => tree });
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

test('direct shadow host events resolve outside only after root capture can refine them', () => {
  const doc = new EventTarget(), host = element(doc), root = shadow(host);
  const protectedNode = element(doc, root), sibling = element(doc, root);
  let calls = 0;
  const stop = listenOutsideInteraction([protectedNode], () => calls++);
  const event = new Event('pointerdown', { bubbles: true, composed: true });
  let path = [];
  Object.defineProperty(event, 'composedPath', { value: () => path });
  function dispatch(target, next) { path = next; target.dispatchEvent(event); }
  // Internal, retargeted to host at document and host listeners.
  dispatch(doc, [host, doc]); dispatch(root, [protectedNode, root, host, doc]); dispatch(host, [host, doc]);
  assert.equal(calls, 0);
  // A sibling inside the closed root resolves during capture, exactly once.
  dispatch(doc, [host, doc]); dispatch(root, [sibling, root, host, doc]); dispatch(host, [host, doc]);
  assert.equal(calls, 1);
  // Direct host click has no shadow-local capture phase.
  dispatch(doc, [host, doc]); dispatch(host, [host, doc]);
  assert.equal(calls, 2);
  // The same Event object can be dispatched again, without stale decisions.
  dispatch(doc, [host, doc]); dispatch(host, [host, doc]);
  assert.equal(calls, 3);
  dispatch(doc, [host, doc]); stop();
  dispatch(host, [host, doc]); assert.equal(calls, 3);
});
test('a protected light-DOM surface suppresses fallback through another protected shadow host', () => {
  const doc = new EventTarget(), host = element(doc), root = shadow(host);
  const light = element(doc), protectedNode = element(doc, root);
  let calls = 0;
  const stop = listenOutsideInteraction([light, protectedNode], () => calls++);
  const event = new Event('pointerdown', { bubbles: true, composed: true });
  let path = [light, host, doc];
  Object.defineProperty(event, 'composedPath', { value: () => path });
  doc.dispatchEvent(event);
  path = [light, root, host, doc]; root.dispatchEvent(event);
  path = [light, host, doc]; host.dispatchEvent(event);
  assert.equal(calls, 0);
  stop();
});
