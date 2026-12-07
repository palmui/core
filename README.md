# Palm UI Core

Framework-independent, zero-runtime-dependency TypeScript primitives shared by interactive libraries and future Vue/React adapters. No CSS, component implementations or browser-global access at module import time.

## State and subscriptions

```ts
import { createStore, createCleanupScope } from '@palmui/core';

const store = createStore({ open: false });
const scope = createCleanupScope();
scope.add(store.subscribe(() => console.log(store.getSnapshot())));
store.setSnapshot({ open: true });
scope.dispose();
store.destroy();
```

Snapshots are immutable by contract: callers must replace state, not mutate previously published objects. Their identity is stable between replacements. `subscribe` does not invoke its listener immediately. Methods are closure-bound and usable without a receiver. Duplicate subscriptions are independent. Unsubscribing is idempotent. Updates are synchronous; reentrant changes request a new notification round rather than recursively dispatching. Multiple reentrant writes may coalesce into the latest snapshot. Listeners must not cause perpetual state changes. Listener errors are collected after notifying remaining subscribers; committed state is not rolled back. Destroy clears subscriptions, refuses further writes and subscriptions, and retains the final readable snapshot.

Cleanup scopes run release functions in reverse registration order and aggregate failures. Registering after disposal immediately invokes the cleanup. Calling a returned release function early prevents a second release.

## DOM infrastructure

- `acquireScrollLock(document)` reference-counts locks per document, compensates for a conventional right-side scrollbar and restores owned inline values and CSS priorities. Do not write its owned overflow/padding properties while locked.
- `viewportBounds(window)` handles visual viewport fallback.
- `listenToViewport(window, resize, scroll, visualScroll?)` and `observeAnchorVisibility(element, onHidden)` return idempotent releases.

DOM functions receive their owner explicitly. Browser compatibility (including RTL scrollbar placement, mobile scroll lock and focus management) requires integration tests in the relevant component.

## Development

`npm install`, `npm test`, `npm pack`. The package does not depend on Vue or React. Use pinned Git revisions or tarballs until npm releases exist. Open-source licensing is pending.

## Native form events

`resolveFormOwner`, `listenFormReset` and `listenRadioGroupChange` support native form controls. The listeners follow current form ownership and native radio grouping, wait until the browser completes dispatch and its default action, and return idempotent cleanup functions that cancel pending callbacks. They do not own a control's value or a framework's model. Rebind after moving a control to a different DOM root.
