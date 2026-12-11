import assert from 'node:assert/strict';
import { writeHeapSnapshot } from 'node:v8';
import { pathToFileURL } from 'node:url';

// Run in a fresh V8 process; no heap analysis objects exist at capture time.
const [entry, mode, state, filename, size] = process.argv.slice(2);
const count = Number(size);
const api = await import(pathToFileURL(entry));
assert.ok(Number.isSafeInteger(count) && count > 0);
assert.ok(['cleanup', 'forms'].includes(mode));
assert.ok(['pending', 'released'].includes(state));
class PalmAuditRetainedResource { constructor(id) { this.id = id; } }
class PalmAuditUnrelatedResource {}
class PalmAuditLiveRoot { constructor(handle) { this.handle = handle; } }
let calls = 0;
let registered = 0;

function cleanupFixture() {
  const scope = api.createCleanupScope();
  for (let i = 0; i < count; i++) {
    const resource = new PalmAuditRetainedResource(i);
    const release = scope.add(() => { assert.equal(resource.id, i); calls++; });
    if (state === 'released') { release(); release(); }
    registered++;
  }
  assert.equal(calls, state === 'released' ? count : 0);
  return scope;
}

function formsFixture() {
  const root = new EventTarget();
  const owner = {};
  const nativeSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (callback, delay, ...args) => {
    const timer = nativeSetTimeout(callback, delay, ...args);
    Object.defineProperty(timer, 'auditResource', { value: new PalmAuditRetainedResource(registered++) });
    return timer;
  };
  try {
    const stop = api.listenFormReset({ form: owner, getRootNode: () => root }, () => calls++);
    for (let i = 0; i < count; i++) {
      const event = new Event('reset', { cancelable: true });
      Object.defineProperty(event, 'target', { value: owner });
      root.dispatchEvent(event);
    }
    if (state === 'released') { stop(); stop(); }
    return stop;
  } finally { globalThis.setTimeout = nativeSetTimeout; }
}

// Keep exactly the public scope/cleanup alive. The pending positive control
// is captured in the same turn, before native timers have a chance to fire.
globalThis.auditLiveHandle = new PalmAuditLiveRoot(mode === 'cleanup' ? cleanupFixture() : formsFixture());
// A deliberately unrelated marker must not be attributed to the public handle.
globalThis.auditUnrelatedResource = new PalmAuditUnrelatedResource();
assert.equal(registered, count);
globalThis.gc();
globalThis.gc();
writeHeapSnapshot(filename);
if (mode === 'cleanup') {
  globalThis.auditLiveHandle.handle.dispose();
  assert.equal(calls, count);
} else {
  globalThis.auditLiveHandle.handle();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 0);
}
