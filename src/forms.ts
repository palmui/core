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

/** Capture a per-dispatch continuation without changing form state. It runs only
 * after an uncanceled native reset, while the original form owner is current. */
export interface FormResetHandler {
  capture(): () => void;
}

/** Observe resets of the current form owner, including dynamically reassigned form attributes.
 * Rebind if the element moves to another document or shadow root. */
export function listenFormReset(element: HTMLElement, reset: (() => void) | FormResetHandler, resolve: () => HTMLFormElement | null = () => resolveFormOwner(element)): Cleanup {
  const root = element.getRootNode();
  return listenAfterDispatch(root, 'reset', target => {
    const owner = resolve();
    return owner !== null && target === owner && element.getRootNode() === root;
  }, typeof reset === 'function' ? () => reset : () => reset.capture());
}

/** Native radios share checkedness only with other radios of the same nonempty name,
 * form owner and DOM tree. After a group's change a controlled renderer can reconcile
 * its own radio even if that radio was silently unchecked by the browser. */
export function listenRadioGroupChange(input: HTMLInputElement, reconcile: () => void): Cleanup {
  const root = input.getRootNode();
  return listenAfterDispatch(root, 'change', source => {
    const target = source as HTMLInputElement | null;
    if (input.getRootNode() !== root || input.type !== 'radio' || !target || target.tagName !== 'INPUT' || target.type !== 'radio') return false;
    if (target === input) return true;
    return input.name !== '' && target.name === input.name && target.form === input.form && target.getRootNode() === root;
  }, () => reconcile);
}
