// Dates are handled as local "YYYY-MM-DD" strings, like Todoist's due.date.
import type { Due } from "./api";

export const toISO = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const todayISO = () => toISO(new Date());

const parse = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
};

export function addDays(iso: string, n: number) {
  const { y, m, d } = parse(iso);
  return toISO(new Date(y, m - 1, d + n));
}

// Whole days from a to b (positive when b is later).
export function daysBetween(a: string, b: string) {
  const p = parse(a);
  const q = parse(b);
  return Math.round((Date.UTC(q.y, q.m - 1, q.d) - Date.UTC(p.y, p.m - 1, p.d)) / 86_400_000);
}

// Where → pushes a task: on Saturday or Sunday the coming Friday, otherwise one week from today.
export function pushTarget(today: string) {
  const { y, m, d } = parse(today);
  const weekday = new Date(y, m - 1, d).getDay(); // 0 = Sunday, 6 = Saturday
  return addDays(today, weekday === 6 ? 6 : weekday === 0 ? 5 : 7);
}

// The Monday of next week, for dating an undated task with →. On a Sunday that is 8 days ahead, not tomorrow.
export function nextMonday(today: string) {
  const { y, m, d } = parse(today);
  const weekday = new Date(y, m - 1, d).getDay(); // 0 = Sunday
  return addDays(today, weekday === 0 ? 8 : 8 - weekday);
}

export function formatDay(iso: string) {
  const { y, m, d } = parse(iso);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

// "today", "yesterday" or e.g. "22 Nov" (for review dates).
export function shortDay(iso: string, today: string) {
  const ago = daysBetween(iso, today);
  if (ago === 0) return "today";
  if (ago === 1) return "yesterday";
  const { y, m, d } = parse(iso);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export const dayOf = (due: Due) => due.date.slice(0, 10);
export const timeOf = (due: Due) => (due.date.length > 10 ? due.date.slice(11, 16) : "");

export type DueTone = "overdue" | "today" | "future" | "none";

export function dueLabel(due: Due | null, today: string): { text: string; tone: DueTone } {
  if (!due) return { text: "No date", tone: "none" };
  const late = daysBetween(dayOf(due), today); // > 0 means overdue
  const time = timeOf(due);
  const text =
    late > 1 ? `Overdue by ${late} days`
    : late === 1 ? "Yesterday"
    : late === 0 ? "Today"
    : late === -1 ? "Tomorrow"
    : formatDay(dayOf(due));
  return { text: time ? `${text} ${time}` : text, tone: late > 0 ? "overdue" : late === 0 ? "today" : "future" };
}
