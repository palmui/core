import {
  createStore, createCleanupScope, acquireScrollLock, viewportBounds,
  listenToViewport, observeAnchorVisibility, resolveFormOwner, listenFormReset,
  listenRadioGroupChange, listenOutsideInteraction, activeElementInTree,
  canRestoreFocus,
  type Store, type ReadableStore, type Cleanup, type CleanupScope,
  type ViewportBounds, type FormResetHandler,
} from '@palmui/core';

// Compile-time assertions on the installed public declarations, not src imports.
const store: Store<{ count: number }> = createStore({ count: 0 });
const readable: ReadableStore<{ count: number }> = store;
const n: number = readable.getSnapshot().count;
const stop: Cleanup = readable.subscribe(() => {});
const changed: boolean = store.setSnapshot({ count: 1 });
// @ts-expect-error readable view does not own writes
readable.setSnapshot({ count: 2 });
// @ts-expect-error snapshot is readonly at the public boundary
store.getSnapshot().count = 3;
// @ts-expect-error generic write must retain the snapshot type
store.setSnapshot({ count: 'wrong' });
// @ts-expect-error subscribe requires a callable listener
store.subscribe(123);
const scope: CleanupScope = createCleanupScope();
const release: Cleanup = scope.add(stop);
// @ts-expect-error disposed is readonly
scope.disposed = true;
const {getSnapshot, setSnapshot, subscribe, destroy} = store;
getSnapshot(); setSnapshot({ count: 2 }); subscribe(() => {}); destroy();

// These are type-only checks; never executed in a Node/SSR environment.
declare const doc: Document;
declare const view: Window;
declare const el: HTMLElement;
declare const input: HTMLInputElement;
const unlock: Cleanup = acquireScrollLock(doc);
const bounds: ViewportBounds = viewportBounds(view);
const width: number = bounds.width;
// @ts-expect-error readonly viewport bounds
bounds.left = 1;
const unlisten: Cleanup = listenToViewport(view, () => {}, (e: Event) => {}, undefined, [el]);
const hidden: Cleanup = observeAnchorVisibility(el, () => {});
const owner: HTMLFormElement | null = resolveFormOwner(el);
const reset: FormResetHandler = { capture: () => () => {} };
const resetStop: Cleanup = listenFormReset(el, reset, () => owner);
const plainResetStop: Cleanup = listenFormReset(el, () => {});
const radioStop: Cleanup = listenRadioGroupChange(input, () => {});
const outsideStop: Cleanup = listenOutsideInteraction([el], (e: Event) => {}, false);
const active: Element | null = activeElementInTree(el);
const canRestore: boolean = canRestoreFocus(el, active ?? undefined);
// @ts-expect-error requires a native input element
listenRadioGroupChange(el, () => {});
// @ts-expect-error viewport requires a Window
viewportBounds(el);
// @ts-expect-error reset capture must return a continuation
listenFormReset(el, { capture: () => undefined });
// @ts-expect-error surface collection must contain Elements
listenOutsideInteraction([view], () => {});

// Assignment alone also accepts any and can hide an incorrectly narrowed
// return type. Check the actual inferred expression types from the installed
// package against independent public-contract expectations.
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends
  (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;
type PublicCleanup = () => void;

const inferred = createStore({ count: 0, label: 'initial' });
const inferredSnapshot = inferred.getSnapshot();
const inferredChange = inferred.setSnapshot({ count: 1, label: 'next' });
const inferredRelease = inferred.subscribe(() => {});
const inferredDestroy = inferred.destroy();
type InferredSnapshot = Assert<Equal<typeof inferredSnapshot, Readonly<{ count: number; label: string }>>>;
type InferredSetter = Assert<Equal<Parameters<typeof inferred.setSnapshot>, [snapshot: { count: number; label: string }]>>;
type StoreChange = Assert<Equal<typeof inferredChange, boolean>>;
type StoreRelease = Assert<Equal<typeof inferredRelease, PublicCleanup>>;
type StoreDestroy = Assert<Equal<typeof inferredDestroy, void>>;

type Model = { status: 'pending' } | { status: 'ready'; value: number };
const unionStore = createStore<Model>({ status: 'pending' });
unionStore.setSnapshot({ status: 'ready', value: 42 });
const unionSnapshot = unionStore.getSnapshot();
type UnionSnapshot = Assert<Equal<typeof unionSnapshot, Readonly<Model>>>;
if (unionSnapshot.status === 'ready') {
  type NarrowedValue = Assert<Equal<typeof unionSnapshot.value, number>>;
}

const inferredScope = createCleanupScope();
const inferredDisposed = inferredScope.disposed;
const inferredEarlyRelease = inferredScope.add(() => {});
const inferredDispose = inferredScope.dispose();
type ScopeDisposed = Assert<Equal<typeof inferredDisposed, boolean>>;
type ScopeRelease = Assert<Equal<typeof inferredEarlyRelease, PublicCleanup>>;
type ScopeDispose = Assert<Equal<typeof inferredDispose, void>>;

const readonlyAnchors: readonly Element[] = [el];
const nativeBounds = viewportBounds(view);
const viewportStop = listenToViewport(view, () => {}, event => {
  type ScrollEvent = Assert<Equal<typeof event, Event>>;
}, undefined, readonlyAnchors);
const nativeVisibilityStop = observeAnchorVisibility(el, () => {});
const nativeUnlock = acquireScrollLock(doc);
type Bounds = Assert<Equal<typeof nativeBounds, Readonly<{ width: number; height: number; left: number; top: number }>>>;
type ViewportStop = Assert<Equal<typeof viewportStop, PublicCleanup>>;
type VisibilityStop = Assert<Equal<typeof nativeVisibilityStop, PublicCleanup>>;
type ScrollUnlock = Assert<Equal<typeof nativeUnlock, PublicCleanup>>;

const nativeOwner = resolveFormOwner(el);
const nativeResetStop = listenFormReset(el, { capture: () => () => {} }, () => nativeOwner);
const nativePlainResetStop = listenFormReset(el, () => {});
const nativeRadioStop = listenRadioGroupChange(input, () => {});
type Owner = Assert<Equal<typeof nativeOwner, HTMLFormElement | null>>;
type ResetStop = Assert<Equal<typeof nativeResetStop, PublicCleanup>>;
type PlainResetStop = Assert<Equal<typeof nativePlainResetStop, PublicCleanup>>;
type RadioStop = Assert<Equal<typeof nativeRadioStop, PublicCleanup>>;

const nativeOutsideStop = listenOutsideInteraction(readonlyAnchors, event => {
  type OutsideEvent = Assert<Equal<typeof event, Event>>;
});
const nativeActive = activeElementInTree(el);
const nativeRestore = canRestoreFocus(el);
type OutsideStop = Assert<Equal<typeof nativeOutsideStop, PublicCleanup>>;
type Active = Assert<Equal<typeof nativeActive, Element | null>>;
type Restore = Assert<Equal<typeof nativeRestore, boolean>>;
