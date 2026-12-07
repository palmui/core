import type { Cleanup } from './lifecycle.js';
import { createCleanupScope } from './lifecycle.js';
export interface ViewportBounds { readonly width: number; readonly height: number; readonly left: number; readonly top: number }
export function viewportBounds(view: Window): ViewportBounds {
  const viewport = view.visualViewport;
  return { width: viewport?.width ?? view.innerWidth, height: viewport?.height ?? view.innerHeight, left: viewport?.offsetLeft ?? 0, top: viewport?.offsetTop ?? 0 };
}
export function listenToViewport(view: Window, resize: () => void, scroll: (event: Event) => void, visualScroll?: () => void): Cleanup {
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
