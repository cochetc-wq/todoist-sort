import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  dueArg, getProjectTasks, moveCommand, newId, quickAdd, sendCommands, setDueCommand,
  type Command, type Project, type Section, type Task,
} from "./api";
import { addDays, dayOf, dueLabel, formatDay, nextMonday, pushTarget, timeOf, todayISO } from "./dates";
import { cancel, enqueue } from "./outbox";
import { OutboxBar, useOutbox } from "./OutboxBar";
import { EditPanel, NewTaskPanel } from "./Panels";
import { Swipeable } from "./Swipeable";
import { TaskCard, plain } from "./TaskCard";

type Priority = Task["priority"];

// Everything that can be undone, newest last.
// id: the change's id in the outbox. A completion is queued only after its subtasks are looked up
// (queued); if it is undone before that, it is simply never sent (cancelled).
type Entry =
  | { kind: "decide"; id: string; task: Task; priority: Priority; pushTo: string | null }
  | { kind: "complete"; id: string; task: Task; priority: Priority; subtaskIds: string[]; queued: boolean; cancelled: boolean }
  | { kind: "edit"; id: string; before: Task; after: Task };

const entryLabel = (e: Entry) => plain(e.kind === "edit" ? e.after.content : e.task.content);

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

type Props = {
  token: string;
  tasks: Task[];
  projects: Project[];
  sections: Section[];
  newTasksInCardProject: boolean; // project decks: New task goes to the card's project; otherwise the Inbox
  reviewable: string[]; // project decks: these projects get a review date once all their cards are gone through
  onReviewed: (projectIds: string[]) => void;
  onClose: () => void;
  banner?: ComponentChildren; // shown above the first card until it is decided
};

export function Deck({ token, tasks, projects, sections, newTasksInCardProject, reviewable, onReviewed, onClose, banner }: Props) {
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

  // A project counts as reviewed once the deck has moved past its last card (at once if it has none).
  // Undo doesn't take the review back.
  const reviewed = useRef(new Set<string>());
  useEffect(() => {
    const now = reviewable.filter((projectId) => {
      if (reviewed.current.has(projectId)) return false;
      const lastCard = tasks.reduce((last, t, i) => (t.project_id === projectId ? i : last), -1);
      return index > lastCard;
    });
    now.forEach((projectId) => reviewed.current.add(projectId));
    if (now.length) onReviewed(now); // one save for all of them (e.g. many empty subprojects at the start)
  }, [index]);

  const original = tasks[index] as Task | undefined;
  const task = original && (edits.get(original.id) ?? original);
  const current = priority ?? task?.priority ?? 1;
  // What → does: a dated card is pushed (only forward; keeps its time of day); an undated card gets next Monday.
  // null: already due on/after the push date, so → just goes to the next card.
  const pushTo = !task ? null
    : !task.due ? mondayDay
    : dayOf(task.due) < pushDay ? pushDay + (timeOf(task.due) ? `T${task.due.date.slice(11)}` : "")
    : null;

  // Remember it for undo and queue its change (saves are sent in the background; see outbox.ts).
  function record(entry: Entry, commands: Command[]) {
    setHistory((h) => [...h, entry]);
    if (commands.length) enqueue({ id: entry.id, label: entryLabel(entry), commands });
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
    const entry = { kind: "decide", id: newId(), task, priority: current, pushTo: date } as const;
    record(entry, decideCommands(entry));
    nextCard();
  }

  function complete() {
    if (!task) return;
    const entry: Entry = { kind: "complete", id: newId(), task, priority: current, subtaskIds: [], queued: false, cancelled: false };
    const commands = [...(current !== task.priority ? [priorityCommand(task.id, current)] : []), { type: "item_close", args: { id: task.id } }];
    setHistory((h) => [...h, entry]);
    nextCard();
    (async () => {
      // Completing a one-off task also completes its hidden subtasks; note them first so undo can bring them back.
      // Without a connection this lookup fails: the task is still completed, but undo then can't reopen subtasks.
      if (!task.due?.is_recurring) {
        try {
          entry.subtaskIds = descendants(await getProjectTasks(token, task.project_id), task.id);
        } catch {
          // offline: complete anyway
        }
      }
      if (entry.cancelled) return;
      entry.queued = true;
      enqueue({ id: entry.id, label: entryLabel(entry), commands });
    })();
  }

  function saveEdit(after: Task) {
    setPanel(null);
    if (!task) return;
    const commands = editCommands(task, after);
    if (!commands.length) return;
    setEdits((m) => new Map(m).set(after.id, after));
    record({ kind: "edit", id: newId(), before: task, after }, commands);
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
    if (last.kind === "complete" && !last.queued) {
      last.cancelled = true; // still looking up its subtasks: it will never be sent
      return;
    }
    if (cancel(last.id)) return; // not sent yet: dropped, nothing to reverse
    const commands = revertCommands(last); // queued after the original change
    if (commands.length) enqueue({ id: newId(), label: `undo of ${entryLabel(last)}`, commands });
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

  // Changes still waiting are kept on the device and sent later, so leaving is always safe.
  const close = onClose;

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
      <button id="btn-undo" disabled={history.length === 0} onClick={undo}><Icon d="M7.5 4.5 4 8l3.5 3.5M4 8h8a4 4 0 0 1 0 8H9" />Undo<kbd>Z</kbd></button>
      <button id="btn-new" onClick={() => setPanel("new")}><Icon d="M10 4v12M4 10h12" />New<kbd>N</kbd></button>
      <button id="btn-edit" disabled={!task} onClick={() => setPanel("edit")}><Icon d="M13.5 3.5l3 3L7 16H4v-3zM11.5 5.5l3 3" />Edit<kbd>E</kbd></button>
      <button id="btn-complete" disabled={!task} onClick={complete}><Icon d="M4 10.5l4 4 8-9" />Done<kbd>C</kbd></button>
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
  const saveBar = <OutboxBar />;

  if (!task) {
    return (
      <>
        {index === 0 && <div class="screen">{banner}</div>}
        <Summary history={history} saveBar={saveBar} buttons={buttons} onClose={close} />
        {overlays}
      </>
    );
  }

  const projectName = projects.find((p) => p.id === task.project_id)?.name ?? "";
  const sectionName = sections.find((s) => s.id === task.section_id)?.name;
  // P1 and P2 cards still to go, this one included (with its priority as changed on screen).
  const ahead = [current, ...tasks.slice(index + 1).map((t) => t.priority)];
  const p1Left = ahead.filter((p) => p === 4).length;
  const p2Left = ahead.filter((p) => p === 3).length;
  const pushHint = !pushTo ? "next (already later)" : task.due ? `push to ${formatDay(pushDay)}` : formatDay(mondayDay);

  return (
    <main class="screen deck">
      <div class="deck-top">
        <span class="muted" id="progress">
          {index + 1} / {tasks.length}
          <span id="prio-left"> · <b class="p1-text">{p1Left} P1</b> · <b class="p2-text">{p2Left} P2</b> to go</span>
        </span>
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

// Outline icon for the button bar: one stroke weight (1.5px, matching the regular-weight labels), coloured by the button.
function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
      <path d={d} />
    </svg>
  );
}

type SummaryProps = {
  history: Entry[];
  saveBar: ComponentChildren;
  buttons: ComponentChildren;
  onClose: () => void;
};

function Summary({ history, saveBar, buttons, onClose }: SummaryProps) {
  const { waiting, rejected } = useOutbox();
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
      {waiting === 0 && rejected.length === 0 && <p class="muted" id="all-saved">All changes are saved in Todoist.</p>}
      {buttons}
      <button class="primary big" onClick={onClose}>Back to start</button>
    </main>
  );
}
