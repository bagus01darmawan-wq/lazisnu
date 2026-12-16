// Process-wide output guard for a dedicated gateway process. Dependency console
// arguments may contain credentials, message contents, identifiers or stacks.
// Expected dependency warnings are silenced; fatal process errors are reported
// separately by the caller. This cannot intercept direct stdout/stderr writes.
const METHODS = [
  'log', 'info', 'debug', 'warn', 'error', 'trace', 'dir', 'dirxml',
  'table', 'assert', 'group', 'groupCollapsed', 'groupEnd', 'count',
  'countReset', 'time', 'timeLog', 'timeEnd', 'clear'
] as const;

type ConsoleTarget = Partial<Record<(typeof METHODS)[number], (...args: unknown[]) => unknown>>;

export function installDependencyGuard({
  target = console as unknown as ConsoleTarget,
  onFatal
}: { target?: ConsoleTarget; onFatal: () => void }) {
  const originals = new Map<string, (...args: unknown[]) => unknown>();
  const replacements = new Map<string, (...args: unknown[]) => unknown>();
  let failed = false;
  let active = true;

  function fatal() {
    if (!active || failed) return;
    failed = true;
    try { onFatal(); } catch { /* Never expose raw dependency arguments. */ }
  }
  for (const method of METHODS) {
    const original = target[method];
    if (typeof original !== 'function') continue;
    originals.set(method, original);
    const replacement = (...args: unknown[]) => {
      // Never forward any argument to the original console.
    };
    replacements.set(method, replacement);
    target[method] = replacement;
  }
  return {
    fatal,
    isActive() { return active; },
    isFailed() { return failed; },
    restore() {
      if (!active) return;
      active = false;
      for (const method of METHODS) {
        const original = originals.get(method);
        if (original && target[method] === replacements.get(method)) target[method] = original;
      }
    }
  };
}
