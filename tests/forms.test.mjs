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
