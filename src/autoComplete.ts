// Auto-complete overdue daily/weekly recurring tasks when a deck loads (see PLAN.md).
import { getTasksByIds, runCommands, setDueCommand, type Task } from "./api";
import { dayOf, timeOf } from "./dates";
import { dailyOrWeekly, fitsToday } from "./recurrence";

export type AutoDone = { task: Task; after: Task }; // task = as it was before, after = as it is now

export const isAutoCandidate = (t: Task, today: string) =>
  !!t.due?.is_recurring && dayOf(t.due) < today && dailyOrWeekly(t.due.string) !== null;

export async function autoComplete(token: string, candidates: Task[], today: string) {
  if (candidates.length === 0) return { done: [] as AutoDone[], failed: [] as Task[] };

  // 1. Complete each once: Todoist moves it to its next occurrence after today.
  const closed = await runCommands(token, candidates.map((t) => ({ type: "item_close", args: { id: t.id } })));
  const ok = candidates.filter((_, i) => closed[i]);
  const failed = candidates.filter((_, i) => !closed[i]);

  // 2. See where each landed; if today is one of its days, bring it back to today.
  const now = new Map((await getTasksByIds(token, ok.map((t) => t.id))).map((t) => [t.id, t]));
  const moves = ok.flatMap((t) => {
    const after = now.get(t.id);
    if (!after?.due) return [];
    const nextDay = dayOf(after.due);
    if (nextDay === today || !fitsToday(dailyOrWeekly(t.due!.string)!, today, nextDay)) return [];
    const date = timeOf(after.due) ? `${today}T${after.due.date.slice(11)}` : today; // keep its time of day
    return [{ after, date }];
  });
  if (moves.length) {
    const moved = await runCommands(token, moves.map(({ after, date }) => setDueCommand(after.id, after.due!, date)));
    moves.forEach(({ after, date }, i) => {
      if (moved[i]) now.set(after.id, { ...after, due: { ...after.due!, date } });
    });
  }

  const done = ok.map((task) => ({ task, after: now.get(task.id) ?? task }));
  return { done, failed };
}

// Undo all: put back each task's previous date (its repeat rule is unchanged). Returns the tasks that failed.
export async function undoAutoComplete(token: string, done: AutoDone[]) {
  const ok = await runCommands(token, done.map(({ task }) => setDueCommand(task.id, task.due!, task.due!.date)));
  return done.filter((_, i) => !ok[i]).map((d) => d.task);
}
