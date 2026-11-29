// Changes waiting to be sent to Todoist. They are stored on the device (localStorage), so closing the app or a
// reload by iOS doesn't lose them, and sent one after another, in order. Each command keeps the same uuid on every
// attempt, so Todoist applies it only once even if an earlier attempt did arrive but its answer was lost.
import { newId, runCommands, type Command } from "./api";

export type Item = { id: string; label: string; commands: Command[] };

export type OutboxState = {
  waiting: number; // changes not sent yet
  sending: boolean;
  offline: boolean; // the last attempt could not reach Todoist; retried automatically
  rejected: string[]; // labels of changes Todoist refused (e.g. the task was deleted elsewhere)
};

const KEY = "todoist-sort.outbox";

function load(): Item[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
const save = (items: Item[]) => localStorage.setItem(KEY, JSON.stringify(items));

let state: OutboxState = { waiting: load().length, sending: false, offline: false, rejected: [] };
const listeners = new Set<(s: OutboxState) => void>();

function update(patch: Partial<OutboxState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
}

export const outboxState = () => state;

export function subscribe(listener: (s: OutboxState) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const clearRejected = () => update({ rejected: [] });

let token = "";
let inFlight: string | null = null;
let running: Promise<void> | null = null;

// Queue a change and start sending. The commands get their permanent uuids here.
export function enqueue(item: Item) {
  const items = load();
  items.push({ ...item, commands: item.commands.map((c) => ({ ...c, uuid: c.uuid ?? newId() })) });
  save(items);
  update({ waiting: items.length });
  void flush();
}

// For undo: drop a change that hasn't been sent yet. Returns false if it is already sent (or being sent).
export function cancel(id: string) {
  if (inFlight === id) return false;
  const items = load();
  const rest = items.filter((x) => x.id !== id);
  if (rest.length === items.length) return false;
  save(rest);
  update({ waiting: rest.length });
  return true;
}

// Send everything waiting, oldest first (one run at a time).
export function flush(): Promise<void> {
  if (!running && token) running = drain().finally(() => (running = null));
  return running ?? Promise.resolve();
}

async function drain() {
  update({ sending: true });
  try {
    for (;;) {
      const [item] = load();
      if (!item) break;
      inFlight = item.id;
      let ok: boolean[];
      try {
        ok = await runCommands(token, item.commands);
      } catch {
        update({ offline: true }); // no connection (or Todoist unavailable): keep it and try again later
        return;
      } finally {
        inFlight = null;
      }
      const rest = load().filter((x) => x.id !== item.id);
      save(rest);
      update({
        waiting: rest.length,
        offline: false,
        rejected: ok.every(Boolean) ? state.rejected : [...state.rejected, item.label],
      });
    }
  } finally {
    update({ sending: false });
  }
}

// Called once with the token: sends what was left from last time and retries automatically
// when the connection comes back, when the app returns to the screen, and every 20 seconds.
export async function startOutbox(t: string) {
  const first = !token;
  token = t;
  if (first) {
    window.addEventListener("online", () => void flush());
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void flush());
    setInterval(() => state.waiting > 0 && !state.sending && void flush(), 20_000);
  }
  const before = load().length;
  await flush();
  return before - load().length; // changes from the last session that were sent now
}
