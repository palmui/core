import test from 'node:test';
import assert from 'node:assert/strict';
import { listenOutsideInteraction } from '../dist/index.js';

// The event boundary records registrations and lets a test deliver one event
// with the composedPath visible to each observer. Browser propagation itself
// is covered by the consuming components' browser suites, not this fixture.
function boundary() {
  const registrations = [];
  const capture = options => typeof options === 'boolean' ? options : Boolean(options?.capture);
  return {
    registrations,
    addEventListener(type, handler, options) { registrations.push({ type, handler, capture: capture(options) }); },
    removeEventListener(type, handler, options) {
      const index = registrations.findIndex(item => item.type === type && item.handler === handler && item.capture === capture(options));
      if (index >= 0) registrations.splice(index, 1);
    },
    deliver(event, path, phase) {
      event.composedPath = () => path;
      for (const item of [...registrations]) {
        if (item.type === event.type && item.capture === phase) item.handler(event);
      }
    },
  };
}
const signature = target => target.registrations.map(({ type, capture }) => [type, capture]);
function fixture() {
  const doc = boundary();
  const element = (tree = doc) => Object.assign(boundary(), { ownerDocument: doc, isConnected: true, getRootNode: () => tree });
  const outerHost = element(), outer = Object.assign(boundary(), { host: outerHost });
  const innerHost = element(outer), inner = Object.assign(boundary(), { host: innerHost });
  return { doc, outerHost, outer, innerHost, inner, element };
}

test('outside interaction registers each capture and host fallback once and removes the exact handlers', () => {
  const { doc, outerHost, outer, innerHost, inner, element } = fixture();
  const anchor = element(), popup = element(inner), outside = element();
  const received = [];
  const stop = listenOutsideInteraction([anchor, popup, popup], event => received.push(event));
  for (const target of [doc, outer, inner]) assert.deepEqual(signature(target), [['pointerdown', true], ['focusin', true]]);
  for (const target of [outerHost, innerHost]) assert.deepEqual(signature(target), [['pointerdown', false], ['focusin', false]]);
  assert.deepEqual(signature(anchor), []);
  const event = { type: 'pointerdown', composedPath: () => [outside, doc] };
  const retired = doc.registrations[0].handler;
  stop(); stop();
  for (const target of [doc, outer, inner, outerHost, innerHost]) assert.deepEqual(signature(target), []);
  retired(event);
  assert.deepEqual(received, []);
});

test('one nested shadow dispatch refines the outside decision without duplicate delivery', () => {
  const { doc, outerHost, outer, innerHost, inner, element } = fixture();
  const popup = element(inner), sibling = element(inner);
  const received = [];
  const stop = listenOutsideInteraction([popup], event => received.push(event));
  const dispatch = (event, target) => {
    doc.deliver(event, [outerHost, doc], true);
    outer.deliver(event, [innerHost, outer, outerHost, doc], true);
    inner.deliver(event, [target, inner, innerHost, outer, outerHost, doc], true);
    innerHost.deliver(event, [innerHost, outer, outerHost, doc], false);
    outerHost.deliver(event, [outerHost, doc], false);
  };
  try {
    const event = { type: 'pointerdown' };
    dispatch(event, popup);
    assert.deepEqual(received, []);
    dispatch(event, sibling);
    assert.deepEqual(received, [event]);
    dispatch(event, popup);
    assert.deepEqual(received, [event]);
    const focus = { type: 'focusin' };
    dispatch(focus, sibling);
    assert.deepEqual(received, [event, focus]);
  } finally { stop(); }
});

test('registration failure rolls back every previously installed interaction listener', () => {
  const { doc, outerHost, outer, innerHost, inner, element } = fixture();
  const failure = new Error('registration failed');
  const original = innerHost.addEventListener;
  innerHost.addEventListener = function (type, handler, options) {
    if (type === 'focusin') throw failure;
    original(type, handler, options);
  };
  assert.throws(() => listenOutsideInteraction([element(inner)], () => assert.fail('Unexpected outside callback')), error => error === failure);
  for (const target of [doc, outerHost, outer, innerHost, inner]) assert.deepEqual(signature(target), []);
});

test('an outside sibling in a closed root is reported even when propagation stops at the target', () => {
  const { doc, outerHost: host, outer: root, element } = fixture();
  const a = element(root), b = element(root);
  function capture(event, target) {
    doc.deliver(event, [host, doc], true);
    root.deliver(event, [target, root, host, doc], true);
  }
  const received = [];
  const stop = listenOutsideInteraction([a], event => received.push(event));
  try {
    for (const type of ['pointerdown', 'focusin']) {
      const event = { type };
      // Capturing listeners are reached; target stopPropagation prevents host fallback.
      capture(event, b);
      assert.equal(received.at(-1), event);
    }
    assert.equal(received.length, 2);
    capture({ type: 'pointerdown' }, a);
    assert.equal(received.length, 2);
  } finally { stop(); }
});

test('a host fallback cannot report an interaction after the protected surface detaches during dispatch', () => {
  const { doc, outerHost: host, outer: root, element } = fixture();
  const a = element(root);
  const received = [];
  const stop = listenOutsideInteraction([a], event => received.push(event), false);
  try {
    const event = { type: 'pointerdown' };
    doc.deliver(event, [host, doc], true);
    assert.deepEqual(received, []);
    // The target handler detaches the protected surface before the host fallback.
    a.isConnected = false;
    host.deliver(event, [host, doc], false);
    assert.deepEqual(received, []);
  } finally { stop(); }
});

test('simultaneous subscriptions in one closed root classify events independently and release independently', () => {
  const { doc, outerHost: host, outer: root, element } = fixture();
  const a = element(root), b = element(root), outside = element();
  function dispatch(event, target) {
    doc.deliver(event, [host, doc], true);
    root.deliver(event, [target, root, host, doc], true);
    host.deliver(event, [host, doc], false);
  }
  const aEvents = [], bEvents = [];
  const stopA = listenOutsideInteraction([a], event => aEvents.push(event), false);
  const stopB = listenOutsideInteraction([b], event => bEvents.push(event), false);
  try {
    const eventA = { type: 'pointerdown' }, eventB = { type: 'pointerdown' }, eventOutside = { type: 'pointerdown' };
    dispatch(eventA, a);
    assert.deepEqual(aEvents, []);
    assert.deepEqual(bEvents, [eventA]);
    dispatch(eventB, b);
    assert.deepEqual(aEvents, [eventB]);
    assert.deepEqual(bEvents, [eventA]);
    doc.deliver(eventOutside, [outside, doc], true);
    assert.deepEqual(aEvents, [eventB, eventOutside]);
    assert.deepEqual(bEvents, [eventA, eventOutside]);
    stopA(); stopA();
    dispatch(eventA, a);
    assert.deepEqual(aEvents, [eventB, eventOutside]);
    assert.deepEqual(bEvents, [eventA, eventOutside, eventA]);
  } finally { stopB(); stopA(); }
});
