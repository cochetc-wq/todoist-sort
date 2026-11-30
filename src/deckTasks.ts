// Which tasks a deck shows, and in what order.
import type { Project, Task } from "./api";

// P1 first, then oldest due date (and time); undated tasks last within their priority.
export function sortDeck(tasks: Task[]) {
  return [...tasks].sort(
    (a, b) => b.priority - a.priority || (a.due?.date ?? "9999").localeCompare(b.due?.date ?? "9999"),
  );
}

// The ticked projects plus all their (non-archived) subprojects, each once.
export function withSubprojects(projects: Project[], ids: string[]): string[] {
  const out = new Set<string>();
  const add = (id: string) => {
    if (out.has(id)) return;
    out.add(id);
    for (const p of projects) if (p.parent_id === id && !p.is_archived) add(p.id);
  };
  ids.forEach(add);
  return [...out];
}

// "Only overdue + today": tasks due today or earlier (undated tasks are left out).
export const dueByToday = (tasks: Task[], today: string) => tasks.filter((t) => t.due && t.due.date.slice(0, 10) <= today);
