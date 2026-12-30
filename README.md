# Palm UI Core

Framework-independent TypeScript stores, cleanup scopes and browser lifecycle utilities for interactive components. No runtime dependencies or browser-global access at module import time.

## Installation

This README targets the 0.1.0 source package. Node.js 20.19+ is required for the source build. Registry availability is not assumed; build an archive from a trusted, pinned checkout with `npm install --ignore-scripts` and `npm pack`, then install the resulting archive in your application.

```sh
npm install /path/to/palmui-core-0.1.0.tgz
```

## Stores and cleanup

```ts
import { createStore, createCleanupScope } from '@palmui/core';

const store = createStore({ open: false });
const scope = createCleanupScope();

scope.add(store.subscribe(() => console.log(store.getSnapshot().open)));
store.setSnapshot({ open: true }); // prints true

scope.dispose();
store.destroy();
```

| API | Contract |
| --- | --- |
| `createStore<T>(initial: T): Store<T>` | Creates an immutable-by-contract snapshot store. |
| `getSnapshot(): Readonly<T>` | Returns the current snapshot; identity is stable between replacements. |
| `subscribe(listener: () => void): Cleanup` | Registers an independent subscription without an immediate call; returns an idempotent unsubscribe function. |
| `setSnapshot(snapshot: T): boolean` | Replaces the snapshot and synchronously notifies listeners; false for `Object.is` equality. |
| `destroy(): void` | Clears subscriptions; subsequent subscriptions and writes throw. The final snapshot remains readable. |
| `createCleanupScope(): CleanupScope` | Creates a scope with readonly `disposed`, `add(cleanup: Cleanup): Cleanup`, and `dispose(): void`. |

`Cleanup` is `() => void`. A `ReadableStore<T>` exposes only the read and subscribe methods. Store methods may be passed without a receiver. Replace snapshots rather than mutating them. Reentrant writes can coalesce; avoid perpetual changes in listeners. Listener failures are aggregated after notification; committed state is not rolled back.

Cleanup scopes run pending functions in reverse registration order and aggregate errors. The function returned by `add` releases that registration early. Adding after disposal invokes cleanup immediately.

## Browser utilities

All listener and lock APIs return a cleanup function. Pass the owning document or window explicitly.

| API | Contract |
| --- | --- |
| `acquireScrollLock(document: Document): Cleanup` | Reference-counted document scroll lock, with conventional right-side scrollbar compensation. Requires an active document and body; restores owned inline styles and priorities. Do not write those styles while locked. |
| `viewportBounds(view: Window): ViewportBounds` | Returns readonly `width`, `height`, `left`, and `top` numbers in CSS pixels, using the visual viewport when available. |
| `popupGeometry(options: PopupGeometryOptions): PopupGeometry` | Pure anchor/viewport placement, content fitting and selected-row alignment in CSS pixels. |
| `listenToViewport(view: Window, resize: () => void, scroll: (event: Event) => void, visualScroll?: () => void): Cleanup` | Subscribes to viewport changes. |
| `observeAnchorVisibility(anchor: Element, onHidden: () => void): Cleanup` | Observes anchor visibility; no-op without IntersectionObserver. |
| `resolveFormOwner(element: HTMLElement): HTMLFormElement \| null` | Resolves the native form owner or closest form for an element without a form property. |
| `listenFormReset(element: HTMLElement, reset: (() => void) \| FormResetHandler, resolve?: () => HTMLFormElement \| null): FormResetSubscription` | Observes the current form owner; defaults to `resolveFormOwner`. |
| `listenRadioGroupChange(input: HTMLInputElement, reconcile: () => void): Cleanup` | Observes changes in the native radio group and follows connected moves between DOM trees. |

Form callbacks run after dispatch and default actions; cleanup cancels pending callbacks. For revision-aware models, a `FormResetHandler` with `capture(): () => void` can capture a revision during the reset event and return a continuation that reconciles the current model after the native default action. Canceled resets never run the continuation. Connected moves to another DOM root are synchronized on mutation delivery; a known form moved with its control also supports a synchronous reset. For a move to a new root and different owner followed by a reset in the same task, or reattachment after a detached subtree, call the returned cleanup function’s `refresh()` after the move and before the reset (or remount the binding). These helpers do not own form values or framework models.

License: UNLICENSED; no open-source license is assigned.
