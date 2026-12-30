import type { Cleanup } from './lifecycle.js';

export function resolveFormOwner(element: HTMLElement): HTMLFormElement | null {
  if ('form' in element) return (element as HTMLInputElement).form;
  return element.closest('form');
}

/** Wait until the entire native dispatch and its default action have completed.
 * A microtask is not sufficient for trusted browser events. */
function listenAfterDispatch(root: Node, type: 'reset' | 'change', relevant: (target: EventTarget | null) => boolean, capture: () => () => void): Cleanup {
  const pending = new Set<ReturnType<typeof setTimeout>>();
  let active = true;
  function listener(event: Event) {
    const target = event.target;
    if (!active || !relevant(target)) return;
    const callback = capture();
    if (!active) return;
    const task = setTimeout(() => {
      pending.delete(task);
      if (active && !event.defaultPrevented && relevant(target)) callback();
    }, 0);
    pending.add(task);
  }
  root.addEventListener(type, listener, true);
  return () => {
    if (!active) return;
    active = false;
    root.removeEventListener(type, listener, true);
    for (const task of pending) clearTimeout(task);
    pending.clear();
  };
}

function observeControlAncestry(element: HTMLElement, refresh: () => void, attributes?: string[]) {
  const Observer = element.ownerDocument?.defaultView?.MutationObserver;
  const observer = Observer ? new Observer(refresh) : undefined;
  let ancestors: Node[] | undefined;
  return {
    refresh() {
      if (!observer) return;
      const next: Node[] = [];
      for (let parent = element.parentNode; parent; parent = parent.parentNode) next.push(parent);
      if (ancestors?.length === next.length && ancestors.every((node, index) => node === next[index])) return;
      observer.disconnect();
      ancestors = next;
      if (attributes) observer.observe(element, { attributes: true, attributeFilter: attributes });
      // Observe direct child changes along the ancestor chain without a subtree scan.
      for (const ancestor of ancestors) observer.observe(ancestor, { childList: true });
    },
    stop() {
      observer?.disconnect();
      ancestors = undefined;
    },
  };
}

/** Capture a per-dispatch continuation without changing form state. It runs only
 * after an uncanceled native reset, while the original form owner is current. */
export interface FormResetHandler {
  capture(): () => void;
}

/** Callable cleanup with an explicit synchronization boundary for moves made
 * and reset in the same task, or reattachment from a detached subtree. */
export interface FormResetSubscription extends Cleanup {
  refresh(): void;
}

/** Observe resets of the current form owner. Connected moves are observed,
 * and moving the known owner itself supports synchronous reset as well. */
export function listenFormReset(element: HTMLElement, reset: (() => void) | FormResetHandler, resolve: () => HTMLFormElement | null = () => resolveFormOwner(element)): FormResetSubscription {
  let active = true;
  let root: Node | undefined;
  let owner: HTMLFormElement | null = null;
  const pending = new Set<ReturnType<typeof setTimeout>>();
  const ancestry = observeControlAncestry(element, refresh, ['form']);

  function schedule(event: Event, tree: Node): void {
    const current = resolve();
    if (!active || current === null || event.target !== current) return;
    const callback = typeof reset === 'function' ? reset : reset.capture();
    if (!active) return;
    const task = setTimeout(() => {
      pending.delete(task);
      if (active && !event.defaultPrevented && resolve() === current && element.getRootNode() === tree) callback();
    }, 0);
    pending.add(task);
  }

  function onRoot(event: Event): void {
    const tree = element.getRootNode();
    if (tree === root) schedule(event, tree);
  }

  // A native reset is not composed. The already-known form can be moved to
  // a new root and reset before MutationObserver delivers its notification.
  function onOwner(event: Event): void {
    const tree = element.getRootNode();
    if (tree !== root && (!root || !event.composedPath().includes(root))) schedule(event, tree);
  }

  function refresh(): void {
    if (!active) return;
    const tree = element.getRootNode();
    if (root !== tree) {
      root?.removeEventListener('reset', onRoot, { capture: true });
      root = tree;
      root.addEventListener('reset', onRoot, { capture: true });
    }
    const current = resolve();
    if (!active) return;
    if (owner !== current) {
      owner?.removeEventListener?.('reset', onOwner, { capture: true });
      owner = current;
      owner?.addEventListener?.('reset', onOwner, { capture: true });
    }

    ancestry.refresh();
  }

  function stop(): void {
    if (!active) return;
    active = false;
    ancestry.stop();
    root?.removeEventListener('reset', onRoot, { capture: true });
    owner?.removeEventListener?.('reset', onOwner, { capture: true });
    root = undefined;
    owner = null;
    for (const task of pending) clearTimeout(task);
    pending.clear();
  }

  try {
    refresh();
  } catch (error) {
    stop();
    throw error;
  }
  return Object.assign(stop, { refresh });
}

/** Native radios share checkedness only with other radios of the same nonempty name,
 * form owner and DOM tree. After a group's change a controlled renderer can reconcile
 * its own radio even if that radio was silently unchecked by the browser. */
export function listenRadioGroupChange(input: HTMLInputElement, reconcile: () => void): Cleanup {
  let active = true;
  let root: Node | undefined;
  let release: Cleanup | undefined;
  const ancestry = observeControlAncestry(input, refresh);

  function refresh(): void {
    if (!active) return;
    const tree = input.getRootNode();
    if (tree !== root) {
      release?.();
      root = tree;
      release = listenAfterDispatch(tree, 'change', source => {
        const target = source as HTMLInputElement | null;
        if (input.getRootNode() !== tree || input.type !== 'radio' || !target || target.tagName !== 'INPUT' || target.type !== 'radio') return false;
        if (target === input) return true;
        return input.name !== '' && target.name === input.name && target.form === input.form && target.getRootNode() === tree;
      }, () => reconcile);
    }
    ancestry.refresh();
  }

  function stop(): void {
    if (!active) return;
    active = false;
    ancestry.stop();
    release?.();
    release = undefined;
    root = undefined;
  }

  try {
    refresh();
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}
