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
      root.dispatchEvent(event);
      if (canceled) event.preventDefault();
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
