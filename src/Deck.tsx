import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  dueArg, getProjectTasks, moveCommand, quickAdd, sendCommands, setDueCommand,
  type Command, type Project, type Section, type Task,
} from "./api";
import { addDays, dayOf, dueLabel, formatDay, nextMonday, pushTarget, timeOf, todayISO } from "./dates";
import { EditPanel, NewTaskPanel } from "./Panels";
import { Swipeable } from "./Swipeable";
import { TaskCard, plain } from "./TaskCard";

type Priority = Task["priority"];

// Everything that can be undone, newest last.
type Entry =
  | { kind: "decide"; key: number; task: Task; priority: Priority; pushTo: string | null }
  | { kind: "complete"; key: number; task: Task; priority: Priority; subtaskIds: string[] }
  | { kind: "edit"; key: number; before: Task; after: Task };

// Oldest due date (and time) first, then higher priority; undated tasks last.
export function sortDeck(tasks: Task[]) {
  return [...tasks].sort(
    (a, b) => (a.due?.date ?? "9999").localeCompare(b.due?.date ?? "9999") || b.priority - a.priority,
  );
}

const priorityCommand = (id: string, priority: Priority): Command => ({ type: "item_update", args: { id, priority } });

// The change for a ← / → decision (none when nothing changed); with revert, the change that undoes it.
function decideCommands(e: Extract<Entry, { kind: "decide" }>, revert = false): Command[] {
  const { task } = e;
  const args: Record<string, unknown> = { id: task.id };
  if (e.priority !== task.priority) args.priority = revert ? task.priority : e.priority;
  if (e.pushTo) {
    // An undated task that got a date goes back to no date on undo.
    args.due = task.due ? dueArg(task.due, revert ? task.due.date : e.pushTo) : revert ? null : { date: e.pushTo };
  }
  return Object.keys(args).length > 1 ? [{ type: "item_update", args }] : [];
}

// The changes that turn task `from` into task `to` (used for an edit and for undoing it).
function editCommands(from: Task, to: Task): Command[] {
  const args: Record<string, unknown> = { id: from.id };
  if (to.content !== from.content) args.content = to.content;
  if (to.description !== from.description) args.description = to.description;
  if (to.due?.date !== from.due?.date) args.due = to.due ? dueArg(to.due, to.due.date) : null;
  const commands: Command[] = Object.keys(args).length > 1 ? [{ type: "item_update", args }] : [];
  if (to.project_id !== from.project_id) commands.push(moveCommand(from.id, to));
  return commands;
}

// Undoing a completion: a recurring task gets its old date back; a one-off task and the
// (hidden) subtasks completed with it are un-completed.
function uncompleteCommands(e: Extract<Entry, { kind: "complete" }>): Command[] {
  const { task } = e;
  const commands: Command[] = task.due?.is_recurring
    ? [setDueCommand(task.id, task.due, task.due.date)]
    : [task.id, ...e.subtaskIds].map((id) => ({ type: "item_uncomplete", args: { id } }));
  if (e.priority !== task.priority) commands.push(priorityCommand(task.id, task.priority));
  return commands;
}

const revertCommands = (e: Entry) =>
  e.kind === "decide" ? decideCommands(e, true) : e.kind === "edit" ? editCommands(e.after, e.before) : uncompleteCommands(e);

function descendants(all: Task[], id: string): string[] {
  const kids = all.filter((t) => t.parent_id === id);
  return kids.flatMap((k) => [k.id, ...descendants(all, k.id)]);
}

type Op = { key: number; label: string; exec: () => Promise<void> };
type Failure = { op: Op; error: string };

type Props = {
  token: string;
  tasks: Task[];
  projects: Project[];
  sections: Section[];
  newTasksInCardProject: boolean; // project decks: New task goes to the card's project; otherwise the Inbox
  onClose: () => void;
  banner?: ComponentChildren; // shown above the first card until it is decided
};

export function Deck({ token, tasks, projects, sections, newTasksInCardProject, onClose, banner }: Props) {
  const today = todayISO();
  const pushDay = pushTarget(today); // weekends: the coming Friday; otherwise today + 7
  const mondayDay = nextMonday(today); // → on an undated card
  const tomorrowDay = addDays(today, 1); // Tomorrow button on an undated card
  const [index, setIndex] = useState(0);
  const [priority, setPriority] = useState<Priority | null>(null); // edited priority of the current card
  const [history, setHistory] = useState<Entry[]>([]);
  const [edits, setEdits] = useState<Map<string, Task>>(new Map()); // tasks as edited in this session
  const [shake, setShake] = useState(false);
  const [panel, setPanel] = useState<"new" | "edit" | null>(null);
  const [toast, setToast] = useState("");

  // Saves run one after another in the background, so the next card shows at once.
  const queue = useRef(Promise.resolve());
  const nextKey = useRef(0);
  const [pending, setPending] = useState(0);
  const [failures, setFailures] = useState<Failure[]>([]);

  function run(op: Op) {
    setPending((n) => n + 1);
    queue.current = queue.current.then(async () => {
      try {
        await op.exec();
      } catch (e) {
        setFailures((f) => [...f, { op, error: e instanceof Error ? e.message : "Could not reach Todoist" }]);
      } finally {
        setPending((n) => n - 1);
      }
    });
  }

  function retry() {
    const ops = failures.map((f) => f.op);
    setFailures([]);
    ops.forEach(run);
  }

  const original = tasks[index] as Task | undefined;
  const task = original && (edits.get(original.id) ?? original);
  const current = priority ?? task?.priority ?? 1;
  // What → does: a dated card is pushed (only forward; keeps its time of day); an undated card gets next Monday.
  // null: already due on/after the push date, so → just goes to the next card.
  const pushTo = !task ? null
    : !task.due ? mondayDay
    : dayOf(task.due) < pushDay ? pushDay + (timeOf(task.due) ? `T${task.due.date.slice(11)}` : "")
    : null;

  function record(entry: Entry, label: string, exec: () => Promise<void>) {
    setHistory((h) => [...h, entry]);
    run({ key: entry.key, label, exec });
  }

  function nextCard() {
    setIndex((i) => i + 1);
    setPriority(null);
  }

  function bump(delta: 1 | -1) {
    if (!task) return;
    const next = current + delta;
    if (next < 1 || next > 4) {
      setShake(true);
      setTimeout(() => setShake(false), 300);
      return;
    }
    setPriority(next as Priority);
  }

  // Save the card (with its new date, if any) and go to the next one.
  function decide(date: string | null) {
    if (!task) return;
    const entry = { kind: "decide", key: nextKey.current++, task, priority: current, pushTo: date } as const;
    record(entry, plain(task.content), () => sendCommands(token, decideCommands(entry)));
    nextCard();
  }

  function complete() {
    if (!task) return;
    const entry = { kind: "complete", key: nextKey.current++, task, priority: current, subtaskIds: [] as string[] } as const;
    record(entry, plain(task.content), async () => {
      // Completing a one-off task also completes its hidden subtasks; remember them so undo can bring them back.
      if (!task.due?.is_recurring) entry.subtaskIds.push(...descendants(await getProjectTasks(token, task.project_id), task.id));
      await sendCommands(token, [...(current !== task.priority ? [priorityCommand(task.id, current)] : []), { type: "item_close", args: { id: task.id } }]);
    });
    nextCard();
  }

  function saveEdit(after: Task) {
    setPanel(null);
    if (!task) return;
    const commands = editCommands(task, after);
    if (!commands.length) return;
    setEdits((m) => new Map(m).set(after.id, after));
    record({ kind: "edit", key: nextKey.current++, before: task, after }, plain(after.content), () => sendCommands(token, commands));
  }

  // Undo the last thing done: an edit is reversed on the current card; a decision or completion goes back one card.
  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    if (last.kind === "edit") setEdits((m) => new Map(m).set(last.before.id, last.before));
    else {
      setIndex((i) => i - 1);
      setPriority(null);
    }
    if (failures.some((f) => f.op.key === last.key)) {
      setFailures((f) => f.filter((x) => x.op.key !== last.key)); // never saved: nothing to reverse
      return;
    }
    // Queued after the original save; commands are built when it runs (a completion learns its subtasks first).
    run({ key: -1, label: "undo", exec: () => sendCommands(token, revertCommands(last)) });
  }

  // Where a new task goes when its text has no #project.
  const lastTask = task ?? tasks[tasks.length - 1];
  const newTaskProject = newTasksInCardProject && lastTask ? projects.find((p) => p.id === lastTask.project_id) : undefined;

  // projectId: the #project found in the text (removed from it). Otherwise the deck's default, unless the
  // text still has a #word for Todoist to read itself.
  async function addTask(text: string, projectId: string | null) {
    const added = await quickAdd(token, text);
    const target = projectId ?? (!text.includes("#") ? newTaskProject?.id : undefined);
    if (target) await sendCommands(token, [moveCommand(added.id, { project_id: target, section_id: null })]);
    setPanel(null);
    // Confirm what Todoist actually understood (date, priority, project).
    const where = projects.find((p) => p.id === (target ?? added.project_id))?.name;
    const parts = [`Added “${plain(added.content)}”`, added.due && dueLabel(added.due, today).text, `P${5 - added.priority}`, where];
    setToast(parts.filter(Boolean).join(" · "));
    setTimeout(() => setToast(""), 5000);
  }

  function close() {
    if (pending + failures.length > 0 && !confirm("Some changes are not saved to Todoist yet. Leave anyway?")) return;
    onClose();
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (panel) {
        if (e.key === "Escape") setPanel(null);
        return; // typing in a panel never moves cards
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const actions: Record<string, () => void> = {
        ArrowUp: () => bump(1), // toward P1
        ArrowDown: () => bump(-1),
        ArrowLeft: () => decide(null),
        ArrowRight: () => decide(pushTo),
        t: () => task && !task.due && decide(tomorrowDay),
        z: undo,
        Backspace: undo,
        n: () => setPanel("new"),
        e: () => task && setPanel("edit"),
        c: complete,
        Escape: close,
      };
      const action = actions[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (action && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        action();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const buttons = (
    <div class="actions">
      <button id="btn-undo" disabled={history.length === 0} onClick={undo}><span aria-hidden="true">↶</span>Undo<kbd>Z</kbd></button>
      <button id="btn-new" onClick={() => setPanel("new")}><span aria-hidden="true">＋</span>New<kbd>N</kbd></button>
      <button id="btn-edit" disabled={!task} onClick={() => setPanel("edit")}><span aria-hidden="true">✎</span>Edit<kbd>E</kbd></button>
      <button id="btn-complete" disabled={!task} onClick={complete}><span aria-hidden="true">✓</span>Done<kbd>C</kbd></button>
    </div>
  );
  const overlays = (
    <>
      {panel === "new" && (
        <NewTaskPanel
          projects={projects}
          defaultProject={newTaskProject?.name ?? "Inbox"}
          onAdd={addTask}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "edit" && task && <EditPanel task={task} projects={projects} onSave={saveEdit} onClose={() => setPanel(null)} />}
      {toast && <div class="toast" id="toast">{toast}</div>}
    </>
  );
  const saveBar = <SaveBar pending={pending} failures={failures} onRetry={retry} />;

  if (!task) {
    return (
      <>
        {index === 0 && <div class="screen">{banner}</div>}
        <Summary history={history} saveBar={saveBar} pending={pending} failed={failures.length} buttons={buttons} onClose={close} />
        {overlays}
      </>
    );
  }

  const projectName = projects.find((p) => p.id === task.project_id)?.name ?? "";
  const sectionName = sections.find((s) => s.id === task.section_id)?.name;
  const pushHint = !pushTo ? "next (already later)" : task.due ? `push to ${formatDay(pushDay)}` : formatDay(mondayDay);

  return (
    <main class="screen deck">
      <div class="deck-top">
        <span class="muted" id="progress">{index + 1} / {tasks.length}</span>
        <button class="link" onClick={close}>Close (Esc)</button>
      </div>
      {saveBar}
      {index === 0 && banner}
      {/* The card sits in the middle of the screen; hints and buttons stay at the bottom, within thumb reach. */}
      <div class="deck-middle">
        <Swipeable
          key={task.id}
          labels={{
            left: task.due ? "← Keep date" : "← No date",
            right: !pushTo ? "Next →" : task.due ? `Push to ${formatDay(pushDay)} →` : `${formatDay(mondayDay)} →`,
            up: current < 4 ? "↑ Priority up" : "Already P1",
            down: current > 1 ? "↓ Priority down" : "Already P4",
          }}
          onSwipe={(d) => (d === "up" ? bump(1) : d === "down" ? bump(-1) : decide(d === "right" ? pushTo : null))}
        >
          <TaskCard
            task={task}
            priority={current}
            projectName={projectName}
            sectionName={sectionName}
            today={today}
            shake={shake}
          />
        </Swipeable>
        {!task.due && (
          <button id="btn-tomorrow" class="tomorrow" onClick={() => decide(tomorrowDay)}>
            Tomorrow · {formatDay(tomorrowDay)}<kbd>T</kbd>
          </button>
        )}
      </div>
      <div class="deck-bottom">
        <div class="hints">
          <span>↑ ↓ priority</span>
          <span>{task.due ? "← keep date" : "← no date"}</span>
          <span id="push-hint">→ {pushHint}</span>
        </div>
        {buttons}
      </div>
      {overlays}
    </main>
  );
}

function SaveBar({ pending, failures, onRetry }: { pending: number; failures: Failure[]; onRetry: () => void }) {
  if (failures.length > 0) {
    return (
      <div class="save-bar error" id="save-error">
        <span>
          Couldn't save {failures.length} change{failures.length === 1 ? "" : "s"} ({failures[0].error}).
        </span>
        <button onClick={onRetry} disabled={pending > 0}>Retry</button>
      </div>
    );
  }
  return pending > 0 ? <div class="save-bar muted" id="saving">Saving…</div> : null;
}

type SummaryProps = {
  history: Entry[];
  saveBar: ComponentChildren;
  buttons: ComponentChildren;
  pending: number;
  failed: number;
  onClose: () => void;
};

function Summary({ history, saveBar, buttons, pending, failed, onClose }: SummaryProps) {
  const decided = history.filter((e) => e.kind === "decide");
  const completed = history.filter((e) => e.kind === "complete").length;
  const pushed = decided.filter((d) => d.pushTo).length;
  const prio = decided.filter((d) => d.priority !== d.task.priority).length;
  return (
    <main class="screen deck">
      <h1>Deck done</h1>
      <p id="summary">
        {decided.length + completed} reviewed · {completed} completed · {pushed} pushed · {prio} priority change{prio === 1 ? "" : "s"}
      </p>
      {saveBar}
      {pending === 0 && failed === 0 && <p class="muted" id="all-saved">All changes are saved in Todoist.</p>}
      {buttons}
      <button class="primary big" onClick={onClose}>Back to start</button>
    </main>
  );
}
