import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireScrollLock } from '../dist/index.js';

// Model the CSSOM property boundary, not a browser's scrollbar geometry.
function inlineStyle(initial) {
  const properties = new Map(Object.entries(initial));
  return {
    getPropertyValue: name => properties.get(name)?.[0] ?? '',
    getPropertyPriority: name => properties.get(name)?.[1] ?? '',
    setProperty(name, value, priority = '') { properties.set(name, [value, priority]); },
    removeProperty(name) { properties.delete(name); },
    entries: () => [...properties.entries()].sort(([a], [b]) => a.localeCompare(b)),
  };
}
function fixture(width = 20, computedPadding = '8.5px') {
  const root = { clientWidth: 1000, style: inlineStyle({ 'overflow-x': ['auto', 'important'], color: ['red', ''] }) };
  const body = { style: inlineStyle({ 'overflow-y': ['scroll', ''], 'padding-right': ['2px', ''], color: ['blue', ''] }) };
  const doc = { documentElement: root, body, defaultView: { innerWidth: 1000 + width, getComputedStyle: () => ({ paddingRight: computedPadding }) } };
  return { doc, root, body, snapshot: () => [root.style.entries(), body.style.entries()] };
}

test('scroll lock rejects missing document parts before changing caller-owned styles', () => {
  for (const key of ['documentElement', 'body', 'defaultView']) {
    const { doc, snapshot } = fixture();
    const before = snapshot();
    doc[key] = null;
    assert.throws(() => acquireScrollLock(doc), /active document/);
    assert.deepEqual(snapshot(), before);
  }
});

test('scroll compensation uses fractional computed padding and each new lock captures the current styles', () => {
  const { doc, root, body, snapshot } = fixture();
  const original = snapshot();
  const first = acquireScrollLock(doc);
  assert.equal(body.style.getPropertyValue('padding-right'), '28.5px');
  assert.equal(body.style.getPropertyPriority('padding-right'), 'important');
  first();
  assert.deepEqual(snapshot(), original);
  root.style.setProperty('overflow-y', 'visible');
  body.style.setProperty('padding-right', '11px', 'important');
  doc.defaultView.getComputedStyle = () => ({ paddingRight: '11px' });
  const changed = snapshot();
  const second = acquireScrollLock(doc);
  assert.equal(root.style.getPropertyValue('overflow-y'), 'hidden');
  assert.equal(body.style.getPropertyValue('padding-right'), '31px');
  first(); // An obsolete release cannot unlock a later acquisition.
  assert.equal(root.style.getPropertyValue('overflow-y'), 'hidden');
  second();
  assert.deepEqual(snapshot(), changed);
  const unavailable = fixture(20, '');
  const release = acquireScrollLock(unavailable.doc);
  assert.equal(unavailable.body.style.getPropertyValue('padding-right'), '20px');
  release();
});

test('without a scrollbar the lock does not take ownership of application padding', () => {
  for (const width of [0, -20]) {
    const { doc, body } = fixture(width);
    const release = acquireScrollLock(doc);
    assert.equal(body.style.getPropertyValue('padding-right'), '2px');
    assert.equal(body.style.getPropertyPriority('padding-right'), '');
    body.style.setProperty('padding-right', '17px', 'important');
    release();
    assert.equal(body.style.getPropertyValue('padding-right'), '17px');
    assert.equal(body.style.getPropertyPriority('padding-right'), 'important');
  }
});

test('a failed style write rolls back the complete lock and permits a fresh acquisition', () => {
  const { doc, root, body, snapshot } = fixture();
  const original = snapshot();
  const failure = new Error('CSSOM write failed');
  const setProperty = body.style.setProperty;
  let reject = true;
  body.style.setProperty = function (name, value, priority) {
    if (reject && name === 'overflow-y' && value === 'hidden') {
      reject = false;
      throw failure;
    }
    setProperty(name, value, priority);
  };
  assert.throws(() => acquireScrollLock(doc), error => error === failure);
  assert.deepEqual(snapshot(), original);
  const release = acquireScrollLock(doc);
  assert.equal(root.style.getPropertyValue('overflow-y'), 'hidden');
  assert.equal(body.style.getPropertyValue('overflow-y'), 'hidden');
  release();
  assert.deepEqual(snapshot(), original);
});
