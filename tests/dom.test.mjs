import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireScrollLock, viewportBounds, listenToViewport, observeAnchorVisibility } from '../dist/index.js';
function style(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getPropertyValue: name => values.get(name)?.[0] ?? '',
    getPropertyPriority: name => values.get(name)?.[1] ?? '',
    setProperty: (name, value, priority = '') => values.set(name, [value, priority]),
    removeProperty: name => values.delete(name),
  };
}
function documentFixture(width = 20) {
  const html = { clientWidth: 1000, style: style({ 'overflow-x': ['auto', 'important'] }) };
  const body = { style: style({ 'overflow-y': ['scroll', ''], 'padding-right': ['8px', 'important'] }) };
  return { documentElement: html, body, defaultView: { innerWidth: 1000 + width, getComputedStyle: () => ({ paddingRight: '8px' }) } };
}
test('scroll locks are reference-counted per document and preserve values and priorities', () => {
  const doc = documentFixture();
  const other = documentFixture(0);
  const a = acquireScrollLock(doc), b = acquireScrollLock(doc), c = acquireScrollLock(other);
  for (const element of [doc.documentElement, doc.body, other.documentElement, other.body]) {
    for (const property of ['overflow-x', 'overflow-y']) {
      assert.equal(element.style.getPropertyValue(property), 'hidden');
      assert.equal(element.style.getPropertyPriority(property), 'important');
    }
  }
  assert.equal(doc.body.style.getPropertyValue('padding-right'), '28px');
  assert.equal(other.body.style.getPropertyValue('padding-right'), '8px');
  assert.equal(doc.documentElement.style.getPropertyValue('overflow-x'), 'hidden');
  a(); a();
  assert.equal(doc.body.style.getPropertyValue('overflow-y'), 'hidden');
  b();
  assert.equal(doc.documentElement.style.getPropertyValue('overflow-x'), 'auto');
  assert.equal(doc.documentElement.style.getPropertyPriority('overflow-x'), 'important');
  assert.equal(doc.body.style.getPropertyValue('overflow-y'), 'scroll');
  assert.equal(doc.body.style.getPropertyValue('padding-right'), '8px');
  assert.equal(doc.body.style.getPropertyPriority('padding-right'), 'important');
  assert.equal(doc.documentElement.style.getPropertyValue('overflow-y'), '');
  assert.equal(doc.body.style.getPropertyValue('overflow-x'), '');
  assert.equal(doc.body.style.getPropertyPriority('overflow-y'), '');
  assert.equal(other.body.style.getPropertyValue('overflow-y'), 'hidden');
  c();
  assert.equal(other.body.style.getPropertyValue('overflow-y'), 'scroll');
});
test('scroll lock rejects unavailable document without mutating it', () => {
  const doc = documentFixture();
  const view = doc.defaultView;
  const styles = () => [doc.documentElement, doc.body].map(element =>
    ['overflow-x', 'overflow-y', 'padding-right'].map(property =>
      [element.style.getPropertyValue(property), element.style.getPropertyPriority(property)]));
  const before = styles();
  doc.defaultView = null;
  assert.throws(() => acquireScrollLock(doc), /active document/);
  assert.equal(doc.documentElement.style.getPropertyValue('overflow-x'), 'auto');
  assert.deepEqual(styles(), before);
  // Rejection must not leave a cached, half-acquired lock on this document.
  doc.defaultView = view;
  const release = acquireScrollLock(doc);
  try {
    for (const element of [doc.documentElement, doc.body]) {
      for (const property of ['overflow-x', 'overflow-y']) {
        assert.equal(element.style.getPropertyValue(property), 'hidden');
        assert.equal(element.style.getPropertyPriority(property), 'important');
      }
    }
    assert.equal(doc.body.style.getPropertyValue('padding-right'), '28px');
    assert.equal(doc.body.style.getPropertyPriority('padding-right'), 'important');
  } finally { release(); }
  assert.deepEqual(styles(), before);
});
test('viewport prefers the visual viewport, with a layout fallback', () => {
  const view = { innerWidth: 1024, innerHeight: 768 };
  assert.deepEqual(viewportBounds(view), { width: 1024, height: 768, left: 0, top: 0 });
  view.visualViewport = { width: 300, height: 500, offsetLeft: 10, offsetTop: 20 };
  assert.deepEqual(viewportBounds(view), { width: 300, height: 500, left: 10, top: 20 });
});
test('viewport subscriptions are removed from both event targets exactly once', () => {
  const view = new EventTarget();
  view.visualViewport = new EventTarget();
  const calls = [];
  const stop = listenToViewport(view, () => calls.push('resize'), () => calls.push('scroll'), () => calls.push('visual-scroll'));
  view.dispatchEvent(new Event('resize'));
  view.dispatchEvent(new Event('scroll'));
  view.visualViewport.dispatchEvent(new Event('resize'));
  view.visualViewport.dispatchEvent(new Event('scroll'));
  stop(); stop();
  view.dispatchEvent(new Event('resize'));
  view.dispatchEvent(new Event('scroll'));
  view.visualViewport.dispatchEvent(new Event('resize'));
  view.visualViewport.dispatchEvent(new Event('scroll'));
  assert.deepEqual(calls, ['resize', 'scroll', 'resize', 'visual-scroll']);
});
test('visibility observer handles missing APIs and ignores late callbacks after cleanup', () => {
  const missing = { ownerDocument: { defaultView: null } };
  assert.doesNotThrow(() => observeAnchorVisibility(missing, () => {})());
  let callback, disconnected = 0, observed;
  const view = { IntersectionObserver: class { constructor(cb) { callback = cb; } observe(el) { observed = el; } disconnect() { disconnected++; } } };
  const anchor = { ownerDocument: { defaultView: view } };
  let hidden = 0;
  const stop = observeAnchorVisibility(anchor, () => hidden++);
  assert.equal(observed, anchor);
  callback([{ target: anchor, isIntersecting: true }, { target: {}, isIntersecting: false }]);
  assert.equal(hidden, 0);
  callback([{ target: anchor, isIntersecting: false }]);
  assert.equal(hidden, 1);
  stop(); stop();
  callback([{ target: anchor, isIntersecting: false }]);
  assert.equal(hidden, 1);
  assert.equal(disconnected, 1);
});

test('viewport subscriptions observe nested shadow scroll and release every listener', () => {
  const view = new EventTarget(), doc = { defaultView: view };
  const host = { ownerDocument: doc, parentElement: null, assignedSlot: null, getRootNode: () => doc };
  const outer = Object.assign(new EventTarget(), { host });
  const innerHost = { ownerDocument: doc, parentElement: null, assignedSlot: null, getRootNode: () => outer };
  const inner = Object.assign(new EventTarget(), { host: innerHost });
  const anchor = { ownerDocument: doc, parentElement: null, assignedSlot: null, getRootNode: () => inner };
  const slot = { ownerDocument: doc, parentElement: null, assignedSlot: null, getRootNode: () => inner };
  const slotted = { ownerDocument: doc, parentElement: host, assignedSlot: slot, getRootNode: () => doc };
  let calls = 0;
  const stop = listenToViewport(view, () => {}, () => calls++, undefined, [anchor, slotted]);
  inner.dispatchEvent(new Event('scroll'));
  outer.dispatchEvent(new Event('scroll'));
  view.dispatchEvent(new Event('scroll'));
  assert.equal(calls, 3);
  const event = new Event('scroll', { composed: true });
  Object.defineProperty(event, 'composedPath', { value: () => [anchor, inner, innerHost, outer, host, view] });
  view.dispatchEvent(event); outer.dispatchEvent(event); inner.dispatchEvent(event);
  assert.equal(calls, 4);
  stop(); stop();
  inner.dispatchEvent(new Event('scroll')); outer.dispatchEvent(new Event('scroll')); view.dispatchEvent(new Event('scroll'));
  assert.equal(calls, 4);
});
test('viewport subscription rejects cross-document anchors and rolls back registration', () => {
  const view = new EventTarget();
  let calls = 0;
  assert.throws(() => listenToViewport(view, () => calls++, () => calls++, undefined, [{ ownerDocument: { defaultView: new EventTarget() } }]), TypeError);
  view.dispatchEvent(new Event('resize')); view.dispatchEvent(new Event('scroll'));
  assert.equal(calls, 0);
});

test('visibility observer releases resources if observing the anchor throws', () => {
  const failure = new Error('observe failed');
  let disconnected = 0;
  const anchor = { ownerDocument: { defaultView: {
    IntersectionObserver: class {
      observe() { throw failure; }
      disconnect() { disconnected++; }
    },
  } } };
  assert.throws(() => observeAnchorVisibility(anchor, () => assert.fail('Unexpected notification')), error => error === failure);
  assert.equal(disconnected, 1);
});

test('viewport supports a layout-only host without a visual viewport', () => {
  const view = new EventTarget();
  const calls = [];
  const stop = listenToViewport(view, () => calls.push('resize'), event => calls.push(event.type));
  view.dispatchEvent(new Event('resize'));
  view.dispatchEvent(new Event('scroll'));
  assert.deepEqual(calls, ['resize', 'scroll']);
  stop();
  view.dispatchEvent(new Event('resize'));
  view.dispatchEvent(new Event('scroll'));
  assert.deepEqual(calls, ['resize', 'scroll']);
});
