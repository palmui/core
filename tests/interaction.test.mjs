import test from 'node:test';
import assert from 'node:assert/strict';
import { listenOutsideInteraction } from '../dist/index.js';

function element(doc, tree = doc) {
  return Object.assign(new EventTarget(), { ownerDocument: doc, isConnected: true, getRootNode: () => tree });
}
function shadow(host) {
  return Object.assign(new EventTarget(), { host });
}
// Every frame of a composed dispatch sees the same Event identity, but the
// visible path depends on the observing tree (as it does for closed roots).
function dispatch(frames, type = 'pointerdown') {
  const event = new Event(type, { bubbles: true, composed: true });
  let path;
  Object.defineProperty(event, 'composedPath', { value: () => path });
  for (const [target, visiblePath] of frames) {
    path = visiblePath;
    target.dispatchEvent(event);
  }
}
function fire(tree, path, type = 'pointerdown') {
  dispatch([[tree, path]], type);
}
test('closed and nested shadow boundaries refine retargeted paths without duplicate outside callbacks', () => {
  const doc = new EventTarget(), outer = element(doc), a = shadow(outer);
  const inner = element(doc, a), b = shadow(inner), protectedNode = element(doc, b);
  const sibling = element(doc, b), other = element(doc, a);
  let calls = 0;
  const stop = listenOutsideInteraction([protectedNode], () => calls++);
  const nested = target => dispatch([
    [doc, [outer, doc]], [a, [inner, a, outer, doc]],
    [b, [target, b, inner, a, outer, doc]],
    [inner, [inner, a, outer, doc]], [outer, [outer, doc]],
  ]);
  nested(protectedNode);
  assert.equal(calls, 0);
  nested(sibling);
  assert.equal(calls, 1);
  dispatch([[doc, [outer, doc]], [a, [other, a, outer, doc]], [outer, [outer, doc]]], 'focusin');
  assert.equal(calls, 2);
  fire(doc, [element(doc), doc]); assert.equal(calls, 3);
  stop(); stop(); fire(doc, [element(doc), doc]); assert.equal(calls, 3);
});
test('multiple protected surfaces, ancestor containment and pointer-only mode', () => {
  const doc = new EventTarget(), host = element(doc), root = shadow(host);
  const anchor = element(doc), popup = element(doc, root), sibling = element(doc, root);
  let calls = 0;
  const stop = listenOutsideInteraction([anchor, popup, popup], () => calls++, false);
  const nested = target => dispatch([
    [doc, [host, doc]], [root, [target, root, host, doc]], [host, [host, doc]],
  ]);
  fire(doc, [anchor, doc]); nested(popup);
  assert.equal(calls, 0);
  // Neither descendant is itself a registered protected surface.
  const anchorChild = element(doc), popupChild = element(doc, root);
  fire(doc, [anchorChild, anchor, doc]);
  dispatch([
    [doc, [host, doc]], [root, [popupChild, popup, root, host, doc]],
    [host, [host, doc]],
  ]);
  assert.equal(calls, 0);
  nested(sibling); assert.equal(calls, 1);
  fire(doc, [element(doc), doc], 'focusin'); assert.equal(calls, 1);
  popup.isConnected = false; fire(doc, [element(doc), doc]); assert.equal(calls, 1);
  stop();
  const stopNested = listenOutsideInteraction([host, popup].filter(node => node.isConnected), () => calls++);
  fire(doc, [host, doc]); assert.equal(calls, 1); stopNested();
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
