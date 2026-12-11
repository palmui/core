import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

// Expected names are fixed from the public index.ts at the audited revision,
// not computed from the built package or generated declarations.
const names = [
  'acquireScrollLock', 'activeElementInTree', 'canRestoreFocus',
  'createCleanupScope', 'createStore', 'listenFormReset',
  'listenOutsideInteraction', 'listenRadioGroupChange', 'listenToViewport',
  'observeAnchorVisibility', 'resolveFormOwner', 'viewportBounds',
].sort();
const child = (source) => spawnSync(process.execPath, ['--input-type=module', '-e', source], { encoding: 'utf8' });

test('public package exports all documented runtime entry points', async () => {
  const api = await import('@palmui/core');
  assert.deepEqual(Object.keys(api).sort(), names);
  for (const name of names) assert.equal(typeof api[name], 'function', name);
});
test('SSR import and store/cleanup work without reading browser globals', () => {
  const result = child(`
    import assert from 'node:assert/strict';
    const guarded = ['window','document','navigator','HTMLElement','Element','Node','ShadowRoot','IntersectionObserver','visualViewport','requestAnimationFrame','getComputedStyle'];
    for (const name of guarded) Object.defineProperty(globalThis, name, { configurable: true, get() { throw new Error('browser global read: '+name); } });
    const {createStore,createCleanupScope} = await import('@palmui/core');
    const store=createStore(0), scope=createCleanupScope(), seen=[];
    scope.add(store.subscribe(()=>seen.push(store.getSnapshot())));
    store.setSnapshot(1); scope.dispose(); store.setSnapshot(2); store.destroy();
    assert.deepEqual(seen,[1]); assert.equal(store.getSnapshot(),2);
  `);
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
});
test('manifest export resolves from the installed consumer with no runtime dependencies', async () => {
  const url = import.meta.resolve('@palmui/core/package.json');
  const manifest = JSON.parse(await readFile(new URL(url), 'utf8'));
  assert.equal(manifest.name, '@palmui/core');
  assert.deepEqual(manifest.dependencies ?? {}, {});
  assert.equal(manifest.sideEffects, false);
});
test('private implementation paths are not exported as public subpaths', async () => {
  // Package subpath encapsulation is declared by the manifest exports map.
  for (const name of ['@palmui/core/dist/store.js', '@palmui/core/src/store.ts']) {
    await assert.rejects(import(name), {code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
  }
});
