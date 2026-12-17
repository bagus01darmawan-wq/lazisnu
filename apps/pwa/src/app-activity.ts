let pending = 0;
const listeners = new Set<() => void>();

export function hasPendingWrites() {
  return pending > 0;
}

export function subscribeToWrites(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function beginWrite() {
  pending++;
  listeners.forEach(listener => listener());
  let finished = false;
  return () => {
    if (finished) return;
    finished = true;
    pending--;
    listeners.forEach(listener => listener());
  };
}
