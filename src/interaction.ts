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
  try {
    for (const [tree, boundaries] of trees) {
      const listener = (event: Event) => {
        if (scope.disposed || elements.some(element => !element.isConnected)) return;
        const path = event.composedPath();
        // An outer listener cannot see into a closed root. Its host is the
        // visible boundary, and the listener inside that root refines it.
        if (elements.some(element => path.includes(element))) return;
        for (const boundary of boundaries) if (path.includes(boundary)) return;
        callback(event);
      };
      tree.addEventListener('pointerdown', listener, true);
      scope.add(() => tree.removeEventListener('pointerdown', listener, true));
      if (focus) {
        tree.addEventListener('focusin', listener, true);
        scope.add(() => tree.removeEventListener('focusin', listener, true));
      }
    }
  } catch (error) { scope.dispose(); throw error; }
  return scope.dispose;
}
