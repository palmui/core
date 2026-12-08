/** The active element visible within the element's own DOM tree.
 * Detached element roots have no active element.
 */
export function activeElementInTree(element: Element): Element | null {
  return (element.getRootNode() as Partial<Document | ShadowRoot>).activeElement ?? null;
}

/** Check whether recovering focus is safe after a synchronous DOM mutation or
 * an asynchronous framework patch. A new focus in any enclosing tree wins.
 * Pass the previously focused element when it may still be focused (for
 * example while its panel becomes inert). Never crosses into unrelated roots.
 */
export function canRestoreFocus(host: Element, previous?: Element): boolean {
  if (!host.isConnected) return false;
  const document = host.ownerDocument;
  let tree = host.getRootNode() as Document | ShadowRoot;
  const active = tree.activeElement;
  if (previous !== undefined && active === previous) return true;
  for (;;) {
    const current = tree.activeElement;
    if (current && current !== document.body && current !== document.documentElement) return false;
    if (!('host' in tree)) return true;
    tree = tree.host.getRootNode() as Document | ShadowRoot;
  }
}
