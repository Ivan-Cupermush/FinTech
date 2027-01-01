import type { Task } from '@offix/core';

export type Kind = 'all' | 'task' | 'request';

export function taskResults(source: Task[], search: string, kind: Kind, byDate: boolean) {
  const term = search.trim().toLowerCase();
  const matches = term
    ? source.filter((t) => [t.title, t.description, t.assignee?.display_name].some((field) => field?.toLowerCase().includes(term)))
    : source;
  const requests = matches.filter((t) => t.kind === 'request').length;
  const counts = { all: matches.length, task: matches.length - requests, request: requests };
  const subset = kind === 'all' ? matches : matches.filter((t) => t.kind === kind);
  const items = byDate ? [...subset].sort((a, b) => (a.due_at || '9999-12-31').localeCompare(b.due_at || '9999-12-31')) : subset;
  return { items, counts };
}

// Keep the first four shortcuts stable. A section opened from the full list
// occupies the last slot while it is active.
export function fixedTabs(count: number, active: number) {
  const result = Array.from({ length: Math.min(count, 5) }, (_, i) => i);
  if (active >= 5 && active < count) result[4] = active;
  return result;
}
