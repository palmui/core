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
