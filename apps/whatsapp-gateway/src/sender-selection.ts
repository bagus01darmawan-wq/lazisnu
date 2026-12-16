/** Choose a mapped sender without changing either configured role. */
export function chooseSender(mapping: { primary: string | null; backup: string | null }, active: string | null, visited: string[], exhausted: boolean, available: ReadonlySet<string>): { sender: string; previous?: string } | null {
  const mapped = [mapping.primary, mapping.backup].filter((id): id is string => !!id);
  const current = active && mapped.includes(active) && !visited.includes(active) ? active : mapped.find((id) => !visited.includes(id));
  if (!current) return null;
  if (!(active === current && exhausted) && available.has(current)) return { sender: current };
  const other = mapped.find((id) => id !== current && !visited.includes(id) && available.has(id));
  return other ? { sender: other, previous: current } : null;
}
