import type { Cleanup } from './lifecycle.js';
interface InlineValue { value: string; priority: string }
interface Lock { count: number; restore(): void }
const locks = new WeakMap<Document, Lock>();
function remember(element: HTMLElement, property: string): Cleanup {
  const saved: InlineValue = { value: element.style.getPropertyValue(property), priority: element.style.getPropertyPriority(property) };
  return () => {
    if (saved.value) element.style.setProperty(property, saved.value, saved.priority);
    else element.style.removeProperty(property);
  };
}
/** Reference-counted lock, owned by a document. Restore original inline properties on final release. */
export function acquireScrollLock(document: Document): Cleanup {
  let lock = locks.get(document);
  if (!lock) {
    const root = document.documentElement, body = document.body, view = document.defaultView;
    if (!root || !body || !view) throw new Error('Scroll lock requires an active document with a body');
    const width = Math.max(0, view.innerWidth - root.clientWidth);
    const padding = Number.parseFloat(view.getComputedStyle(body).paddingRight) || 0;
    const restore: Cleanup[] = [];
    for (const element of [root, body]) {
      for (const name of ['overflow-x', 'overflow-y']) {
        restore.push(remember(element, name));
      }
    }
    if (width > 0) restore.push(remember(body, 'padding-right'));
    try {
      for (const element of [root, body]) {
        element.style.setProperty('overflow-x', 'hidden', 'important');
        element.style.setProperty('overflow-y', 'hidden', 'important');
      }
      if (width > 0) body.style.setProperty('padding-right', `${padding + width}px`, 'important');
    } catch (error) { for (const undo of restore.reverse()) undo(); throw error; }
    lock = { count: 0, restore: () => { for (const undo of restore.reverse()) undo(); } };
    locks.set(document, lock);
  }
  lock.count++;
  const current = lock;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--current.count === 0) {
      locks.delete(document);
      current.restore();
    }
  };
}
