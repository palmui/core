import type { Cleanup } from './lifecycle.js';
export interface ReadableStore<T> {
  getSnapshot(): Readonly<T>;
  subscribe(listener: () => void): Cleanup;
}
export interface Store<T> extends ReadableStore<T> {
  /** Replace the immutable-by-contract snapshot. Returns false for Object.is equality. */
  setSnapshot(snapshot: T): boolean;
  destroy(): void;
}
export function createStore<T>(initial: T): Store<T> {
  let snapshot = initial, destroyed = false, notifying = false, pending = false;
  const subscriptions = new Set<{ listener: () => void }>();
  function assertActive() { if (destroyed) throw new Error('Palm UI store is destroyed'); }
  function getSnapshot(): Readonly<T> { return snapshot; }
  function subscribe(listener: () => void): Cleanup {
    assertActive();
    const subscription = { listener };
    subscriptions.add(subscription);
    return () => { subscriptions.delete(subscription); };
  }
  function setSnapshot(next: T): boolean {
    assertActive();
    if (Object.is(snapshot, next)) return false;
    snapshot = next;
    pending = true;
    if (notifying) return true;
    notifying = true;
    const errors: unknown[] = [];
    try {
      while (pending && !destroyed) {
        pending = false;
        for (const subscription of [...subscriptions]) {
          if (!subscriptions.has(subscription)) continue;
          try { subscription.listener(); } catch (error) { errors.push(error); }
        }
      }
    } finally { notifying = false; }
    if (errors.length) throw new AggregateError(errors, 'Palm UI store notification failed');
    return true;
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    pending = false;
    subscriptions.clear();
  }
  return { getSnapshot, subscribe, setSnapshot, destroy };
}
