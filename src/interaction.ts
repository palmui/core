import { createCleanupScope, type Cleanup } from './lifecycle.js';

/** Watch outside pointer/focus interactions across enclosing DOM and shadow trees.
 * Supply every protected surface (for example an anchor and a detached popup).
 * All surfaces must be connected in the same document. Rebind after moving them.
 */
export function listenOutsideInteraction(roots: readonly Element[], callback: (event: Event) => void, focus = true): Cleanup {
  const elements = [...new Set(roots)];
  const document = elements[0]?.ownerDocument;
  if (!document || elements.some(element => !element.isConnected || element.ownerDocument !== document)) {
    throw new TypeError('Outside interaction requires connected elements in one document');
  }
  const trees = new Set<Document | ShadowRoot>();
  const hosts = new Set<Element>();
  for (const element of elements) {
    let boundary = element;
    for (;;) {
      const tree = boundary.getRootNode() as Document | ShadowRoot;
      trees.add(tree);
      if (!('host' in tree)) break;
      boundary = tree.host;
      hosts.add(boundary);
    }
  }
  const scope = createCleanupScope();
  type Decision = { resolved: boolean; pending: Set<Element>; visited: Set<Element> };
  const decisions = new WeakMap<Event, Decision>();
  const live = () => !scope.disposed && elements.every(element => element.isConnected);
  const eventTypes = focus ? ['pointerdown', 'focusin'] : ['pointerdown'];
  function on(target: EventTarget, listener: EventListener, capture: boolean) {
    for (const type of eventTypes) {
      const options = { capture };
      target.addEventListener(type, listener, options);
      scope.add(() => target.removeEventListener(type, listener, options));
    }
  }
  try {
    for (const tree of trees) {
      on(tree, event => {
        if (!live()) return;
        const path = event.composedPath();
        const index = path.indexOf(tree);
        // An Event object may be dispatched again. Its outermost observed
        // capture listener starts a fresh decision for each dispatch.
        const hasOuter = index >= 0 && path.slice(index + 1).some(node => trees.has(node as Document | ShadowRoot));
        let decision = hasOuter ? decisions.get(event) : undefined;
        if (!decision) {
          decision = { resolved: false, pending: new Set(), visited: new Set() };
          decisions.set(event, decision);
        }
        if (decision.resolved) return;
        if (elements.some(element => path.includes(element))) {
          decision.resolved = true;
          return;
        }
        // A slotted host can lead through an observed root that is not its
        // DOM ancestor. Keep all unresolved hosts on the composed path until
        // their own root capture (or host fallback) can refine the decision.
        if ('host' in tree) {
          decision.visited.add(tree.host);
          decision.pending.delete(tree.host);
        }
        for (const node of path) {
          const host = node as Element;
          if (hosts.has(host) && !decision.visited.has(host)) decision.pending.add(host);
        }
        if (decision.pending.size) return;
        decision.resolved = true;
        callback(event);
      }, true);
    }
    for (const tree of trees) {
      if (!('host' in tree)) continue;
      const host = tree.host;
      on(host, event => {
        const decision = decisions.get(event);
        if (!live() || !decision || decision.resolved || !decision.pending.has(host)) return;
        // A direct host interaction (or a light-DOM child outside the
        // shadow tree) never reaches its root capture listener. Resolve
        // here, after the opportunity for shadow-local refinement.
        decision.resolved = true;
        callback(event);
      }, false);
    }
  } catch (error) { scope.dispose(); throw error; }
  return scope.dispose;
}
