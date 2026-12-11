import test from 'node:test';
import assert from 'node:assert/strict';
import { viewportBounds, listenToViewport, observeAnchorVisibility, resolveFormOwner, listenFormReset, listenRadioGroupChange } from '../dist/index.js';

// Record the platform subscription boundary, including capture and handler identity.
// This fixture intentionally does not implement browser propagation or native defaults.
function eventBoundary() {
  const registrations = [];
  const capture = options => typeof options === 'boolean' ? options : Boolean(options?.capture);
  return {
    registrations,
    addEventListener(type, handler, options) { registrations.push({ type, handler, capture: capture(options) }); },
    removeEventListener(type, handler, options) {
      const index = registrations.findIndex(item => item.type === type && item.handler === handler && item.capture === capture(options));
      if (index >= 0) registrations.splice(index, 1);
    },
    emit(type, event) { for (const item of [...registrations]) if (item.type === type) item.handler(event); },
  };
}
const signature = target => target.registrations.map(({ type, capture }) => [type, capture]);

test('viewport uses zero-valued visual dimensions and releases actual registrations', () => {
  const view = Object.assign(eventBoundary(), { innerWidth: 800, innerHeight: 600, visualViewport: Object.assign(eventBoundary(), { width: 0, height: 0, offsetLeft: 0, offsetTop: 0 }) });
  assert.deepEqual(viewportBounds(view), { width: 0, height: 0, left: 0, top: 0 });
  const events = [];
  const stop = listenToViewport(view, () => events.push('resize'), event => events.push(event));
  assert.deepEqual(signature(view), [['resize', false], ['scroll', true]]);
  assert.deepEqual(signature(view.visualViewport), [['resize', false]]);
  const scroll = { composedPath: () => [view] };
  const retired = view.registrations.find(item => item.type === 'scroll').handler;
  view.emit('scroll', scroll);
  view.visualViewport.emit('resize', {});
  assert.deepEqual(events, [scroll, 'resize']);
  stop(); stop();
  assert.deepEqual(signature(view), []);
  assert.deepEqual(signature(view.visualViewport), []);
  retired(scroll);
  assert.deepEqual(events, [scroll, 'resize']);
});

test('a descendant of a slotted element observes both enclosing shadow trees exactly once', () => {
  const view = eventBoundary(), document = { defaultView: view };
  const node = (root, parentElement = null, assignedSlot = null) => ({ ownerDocument: document, parentElement, assignedSlot, getRootNode: () => root });
  const outerHost = node(document);
  const outer = Object.assign(eventBoundary(), { host: outerHost });
  const innerHost = node(outer);
  const inner = Object.assign(eventBoundary(), { host: innerHost });
  const slot = node(inner);
  const slotted = node(document, outerHost, slot);
  const descendant = node(document, slotted);
  const solo = listenToViewport(view, () => {}, () => {}, undefined, [descendant]);
  try {
    assert.deepEqual(signature(inner), [['scroll', true]]);
    assert.deepEqual(signature(outer), [['scroll', true]]);
  } finally { solo(); }
  const events = [];
  const stop = listenToViewport(view, () => {}, event => events.push(event), undefined, [descendant, slotted]);
  try {
    assert.deepEqual(signature(inner), [['scroll', true]]);
    assert.deepEqual(signature(outer), [['scroll', true]]);
    const innerOnly = { composedPath: () => [slot, inner] };
    const outerOnly = { composedPath: () => [innerHost, outer] };
    const crossing = { composedPath: () => [slot, inner, innerHost, outer] };
    inner.emit('scroll', innerOnly);
    outer.emit('scroll', outerOnly);
    outer.emit('scroll', crossing); inner.emit('scroll', crossing);
    assert.deepEqual(events, [innerOnly, outerOnly, crossing]);
  } finally { stop(); }
  for (const target of [view, outer, inner]) assert.deepEqual(signature(target), []);
});

test('cross-window anchors roll back real registrations and visibility scans the complete observer batch', () => {
  const view = eventBoundary(), other = { defaultView: eventBoundary() };
  const foreign = { ownerDocument: other, parentElement: null, assignedSlot: null, getRootNode: () => other };
  assert.throws(() => listenToViewport(view, () => {}, () => {}, undefined, [foreign]), TypeError);
  assert.deepEqual(signature(view), []);
  let notify, count = 0;
  const anchor = { ownerDocument: { defaultView: { IntersectionObserver: class {
    constructor(callback) { notify = callback; }
    observe(target) { assert.equal(target, anchor); }
    disconnect() {}
  } } } };
  const stop = observeAnchorVisibility(anchor, () => count++);
  notify([{ target: {}, isIntersecting: false }, { target: anchor, isIntersecting: false }, { target: anchor, isIntersecting: false }]);
  assert.equal(count, 1);
  stop();
});

// Capture deferred work at the platform timer boundary. Execute tasks explicitly
// to prove cancellation and retirement, without depending on wall-clock delays.
function timerBoundary(t) {
  const pending = new Map(), cleared = [];
  let serial = 0;
  t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
    const id = ++serial;
    pending.set(id, { callback, delay });
    return id;
  });
  t.mock.method(globalThis, 'clearTimeout', id => { cleared.push(id); pending.delete(id); });
  return { pending, cleared, drain() {
    for (const [id, task] of [...pending]) { pending.delete(id); task.callback(); }
  } };
}

test('form ownership prefers the native association, including null, and supports other form descendants', () => {
  const ancestor = {};
  const closest = selector => { assert.equal(selector, 'form'); return ancestor; };
  assert.equal(resolveFormOwner({ closest }), ancestor);
  assert.equal(resolveFormOwner({ closest: () => null }), null);
  assert.equal(resolveFormOwner({ form: null, closest: () => assert.fail('native association must take precedence') }), null);
  const external = {};
  assert.equal(resolveFormOwner({ form: external, closest }), external);
});

test('form reset captures only relevant events, releases completed tasks, and cancels pending tasks on disposal', t => {
  const timers = timerBoundary(t), root = eventBoundary(), owner = {};
  let tree = root, associated = owner, captures = 0, calls = 0;
  const element = { getRootNode: () => tree };
  const stop = listenFormReset(element, { capture() { captures++; return () => calls++; } }, () => associated);
  assert.deepEqual(signature(root), [['reset', true]]);
  const emit = target => root.emit('reset', { target, defaultPrevented: false });
  try {
    associated = null; emit(null); associated = owner;
    emit({});
    tree = eventBoundary(); emit(owner); tree = root;
    assert.equal(captures, 0); assert.equal(timers.pending.size, 0);
    emit(owner);
    assert.equal(captures, 1); assert.equal(calls, 0);
    assert.deepEqual([...timers.pending.values()].map(task => task.delay), [0]);
    timers.drain(); assert.equal(calls, 1);
    emit(owner); tree = eventBoundary(); timers.drain(); tree = root;
    assert.equal(captures, 2); assert.equal(calls, 1);
    emit(owner);
    const pending = [...timers.pending.keys()]; assert.equal(pending.length, 1);
    stop(); stop();
    assert.deepEqual(timers.cleared, pending);
    assert.equal(timers.pending.size, 0);
    assert.deepEqual(signature(root), []);
    emit(owner); timers.drain(); assert.equal(calls, 1);
  } finally { stop(); }
});

test('disposing during reset capture must not enqueue even an inert continuation', t => {
  const timers = timerBoundary(t), root = eventBoundary(), form = {};
  const stop = listenFormReset({ form, getRootNode: () => root }, { capture() {
    stop(); return () => assert.fail('retired continuation ran');
  } });
  root.emit('reset', { target: form, defaultPrevented: false });
  assert.equal(timers.pending.size, 0);
  assert.deepEqual(signature(root), []);
});

test('radio reconciliation ignores invalid event targets, reassigned roots and changed input type', t => {
  const timers = timerBoundary(t), root = eventBoundary();
  let tree = root, calls = 0;
  const radio = { tagName: 'INPUT', type: 'radio', name: 'choice', form: null, getRootNode: () => tree };
  const peer = { ...radio, getRootNode: () => root };
  const stop = listenRadioGroupChange(radio, () => calls++);
  const emit = target => root.emit('change', { target, defaultPrevented: false });
  try {
    assert.deepEqual(signature(root), [['change', true]]);
    emit(null); emit({ ...peer, tagName: 'DIV' });
    radio.type = 'text'; emit(peer); radio.type = 'radio';
    tree = eventBoundary(); emit(peer); tree = root;
    assert.equal(timers.pending.size, 0);
    emit(peer); assert.equal(timers.pending.size, 1);
    tree = eventBoundary(); timers.drain(); tree = root;
    assert.equal(calls, 0);
    emit(peer); timers.drain(); assert.equal(calls, 1);
    radio.name = ''; emit(radio); timers.drain(); assert.equal(calls, 2);
  } finally { stop(); }
  assert.deepEqual(signature(root), []);
});

test('radio reconciliation follows a renamed group without rebinding in the same root', t => {
  const timers = timerBoundary(t), root = eventBoundary(), form = {};
  const radio = { tagName: 'INPUT', type: 'radio', name: 'before', form, getRootNode: () => root };
  const oldPeer = { ...radio }, newPeer = { ...radio, name: 'after' };
  let calls = 0;
  const stop = listenRadioGroupChange(radio, () => calls++);
  const emit = target => root.emit('change', { target, defaultPrevented: false });
  try {
    emit(oldPeer);
    radio.name = 'after';
    timers.drain();
    assert.equal(calls, 0, 'work from the former group must not reconcile the renamed radio');
    emit(oldPeer);
    timers.drain();
    assert.equal(calls, 0);
    emit(newPeer);
    assert.equal(calls, 0, 'reconciliation is deferred');
    timers.drain();
    assert.equal(calls, 1);
  } finally { stop(); }
});

test('radio reconciliation follows a changed form association without rebinding in the same root', t => {
  const timers = timerBoundary(t), root = eventBoundary(), firstForm = {}, secondForm = {};
  const radio = { tagName: 'INPUT', type: 'radio', name: 'choice', form: firstForm, getRootNode: () => root };
  const oldPeer = { ...radio }, newPeer = { ...radio, form: secondForm };
  let calls = 0;
  const stop = listenRadioGroupChange(radio, () => calls++);
  const emit = target => root.emit('change', { target, defaultPrevented: false });
  try {
    emit(oldPeer);
    radio.form = secondForm;
    timers.drain();
    assert.equal(calls, 0, 'a pending change in the previous form no longer affects this radio');
    emit(oldPeer);
    timers.drain();
    assert.equal(calls, 0);
    emit(newPeer);
    timers.drain();
    assert.equal(calls, 1);
  } finally { stop(); }
});

test('viewport subscription rolls back all earlier listeners if visual scroll registration fails', () => {
  const view = eventBoundary(), visual = eventBoundary();
  view.visualViewport = visual;
  const failure = new Error('visual scroll listener registration failed');
  const original = visual.addEventListener;
  visual.addEventListener = function (type, handler, options) {
    if (type === 'scroll') throw failure;
    return original(type, handler, options);
  };
  const unexpected = () => assert.fail('an unsuccessful subscription must not receive events');
  assert.throws(() => listenToViewport(view, unexpected, unexpected, unexpected), error => error === failure);
  assert.deepEqual(signature(view), []);
  assert.deepEqual(signature(visual), []);
  visual.addEventListener = original;
  const events = [];
  const stop = listenToViewport(view, () => events.push('resize'), () => events.push('scroll'), () => events.push('visual-scroll'));
  try {
    view.emit('resize', {});
    visual.emit('scroll', {});
    assert.deepEqual(events, ['resize', 'visual-scroll']);
  } finally { stop(); }
  assert.deepEqual(signature(view), []);
  assert.deepEqual(signature(visual), []);
});

test('anchor visibility is a safe no-op when the active window has no IntersectionObserver', () => {
  const anchor = { ownerDocument: { defaultView: {} } };
  const stop = observeAnchorVisibility(anchor, () => assert.fail('an unavailable observer cannot notify'));
  assert.equal(typeof stop, 'function');
  assert.doesNotThrow(() => { stop(); stop(); });
});
