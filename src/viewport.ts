import type { Cleanup } from './lifecycle.js';
import { createCleanupScope } from './lifecycle.js';
export interface ViewportBounds { readonly width: number; readonly height: number; readonly left: number; readonly top: number }
export function viewportBounds(view: Window): ViewportBounds {
  const viewport = view.visualViewport;
  return { width: viewport?.width ?? view.innerWidth, height: viewport?.height ?? view.innerHeight, left: viewport?.offsetLeft ?? 0, top: viewport?.offsetTop ?? 0 };
}
/** Observe layout/visual viewport changes and non-composed scroll events in
 * the supplied anchors' enclosing shadow trees. Rebind if an anchor is moved
 * to another DOM tree; omit anchors for document-only subscriptions.
 */
export function listenToViewport(view: Window, resize: () => void, scroll: (event: Event) => void, visualScroll?: () => void, anchors: readonly Element[] = []): Cleanup {
  const scope = createCleanupScope();
  const visual = view.visualViewport;
  function on(target: EventTarget, name: string, callback: (event: Event) => void, capture = false) {
    const handler = (event: Event) => { if (!scope.disposed) callback(event); };
    const options = { capture };
    target.addEventListener(name, handler, options);
    scope.add(() => target.removeEventListener(name, handler, options));
  }
  try {
    on(view, 'resize', resize);
    on(view, 'scroll', scroll, true);
    const trees = new Set<ShadowRoot>();
    for (const anchor of anchors) {
      if (anchor.ownerDocument.defaultView !== view) throw new TypeError('Viewport anchor belongs to another window');
      // A slotted light-DOM element can have an enclosing scroll container
      // in an accessible shadow tree, even if getRootNode() is the document.
      let current: Element | null = anchor;
      while (current) {
        const slot: HTMLSlotElement | null = current.assignedSlot;
        if (slot) { current = slot; continue; }
        const parent: Element | null = current.parentElement;
        if (parent) { current = parent; continue; }
        const tree = current.getRootNode();
        if (!('host' in tree)) break;
        const shadow = tree as ShadowRoot;
        if (trees.has(shadow)) break;
        trees.add(shadow);
        current = shadow.host;
      }
    }
    for (const tree of trees) {
      on(tree, 'scroll', event => {
        // Native element scroll is non-composed. If a synthetic event crosses
        // trees, only its outermost observed capture listener handles it.
        const path = event.composedPath();
        if (path.includes(view)) return;
        const index = path.indexOf(tree);
        if (index >= 0 && path.slice(index + 1).some(node => trees.has(node as ShadowRoot))) return;
        scroll(event);
      }, true);
    }
    if (visual) {
      on(visual, 'resize', resize);
      if (visualScroll) on(visual, 'scroll', visualScroll);
    }
  } catch (error) { scope.dispose(); throw error; }
  return scope.dispose;
}
export function observeAnchorVisibility(anchor: Element, onHidden: () => void): Cleanup {
  const Observer = anchor.ownerDocument.defaultView?.IntersectionObserver;
  if (!Observer) return () => {};
  let active = true;
  const observer = new Observer(entries => {
    if (active && entries.some(entry => entry.target === anchor && !entry.isIntersecting)) onHidden();
  });
  try { observer.observe(anchor); } catch (error) { observer.disconnect(); throw error; }
  return () => { if (!active) return; active = false; observer.disconnect(); };
}
