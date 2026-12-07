export type Cleanup = () => void;
export interface CleanupScope {
  readonly disposed: boolean;
  /** Register cleanup; the returned function releases it early, at most once. */
  add(cleanup: Cleanup): Cleanup;
  dispose(): void;
}
export function createCleanupScope(): CleanupScope {
  const pending = new Set<Cleanup>();
  let disposed = false;
  function add(cleanup: Cleanup): Cleanup {
    if (disposed) { cleanup(); return () => {}; }
    let active = true;
    function release() {
      if (!active) return;
      active = false;
      pending.delete(release);
      cleanup();
    }
    pending.add(release);
    return release;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    const errors: unknown[] = [];
    for (const release of [...pending].reverse()) {
      try { release(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, 'Palm UI cleanup failed');
  }
  return { get disposed() { return disposed; }, add, dispose };
}
