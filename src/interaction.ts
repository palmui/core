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
  const trees = new Map<Document | ShadowRoot, Set<Element>>();
  for (const element of elements) {
    let boundary = element;
    for (;;) {
      const tree = boundary.getRootNode() as Document | ShadowRoot;
      let boundaries = trees.get(tree);
      if (!boundaries) trees.set(tree, boundaries = new Set());
      boundaries.add(boundary);
      if (!('host' in tree)) break;
      boundary = tree.host;
    }
  }
  const scope = createCleanupScope();
  type Decision = { resolved: boolean; pending: Element[] };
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
    for (const [tree, boundaries] of trees) {
      on(tree, event => {
        if (!live()) return;
        const path = event.composedPath();
        const index = path.indexOf(tree);
        // An Event object may be dispatched again. Its outermost observed
        // capture listener starts a fresh decision for each dispatch.
        const hasOuter = index >= 0 && path.slice(index + 1).some(node => trees.has(node as Document | ShadowRoot));
        let decision = hasOuter ? decisions.get(event) : undefined;
        if (!decision) {
          decision = { resolved: false, pending: [] };
          decisions.set(event, decision);
        }
        if (decision.resolved) return;
        if (elements.some(element => path.includes(element))) {
          decision.resolved = true;
          return;
        }
        // A closed root retargets internal events to its host. Defer only
        // the ambiguous case; its root capture listener will refine it.
        decision.pending = [...boundaries].filter(boundary => path.includes(boundary));
        if (decision.pending.length) return;
        decision.resolved = true;
        callback(event);
      }, true);
    }
    for (const tree of trees.keys()) {
      if (!('host' in tree)) continue;
      const host = tree.host;
      on(host, event => {
        const decision = decisions.get(event);
        if (!live() || !decision || decision.resolved || !decision.pending.includes(host)) return;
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
