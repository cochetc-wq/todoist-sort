// Todoist API v1, called directly from the browser (CORS allowed, tested in step 0).
const BASE = "https://api.todoist.com/api/v1";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type Project = {
  id: string;
  name: string;
  parent_id: string | null;
  child_order: number;
  inbox_project?: boolean;
  is_archived?: boolean;
  is_collapsed?: boolean; // collapsed in Todoist's own sidebar
};

export type Due = {
  date: string; // "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM:SS"
  string: string;
  lang: string;
  is_recurring: boolean;
  timezone: string | null;
};

export type Task = {
  id: string;
  content: string;
  description: string;
  project_id: string;
  section_id: string | null;
  parent_id: string | null;
  priority: 1 | 2 | 3 | 4; // 4 = P1 (most urgent), 1 = P4
  due: Due | null;
  labels: string[];
};

async function request<T>(token: string, path: string, params: Record<string, string> = {}): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  // Read requests carry no body and no Content-Type (Todoist's network rejects GETs with a body).
  const res = await fetch(`${BASE}${path}${qs ? `?${qs}` : ""}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new ApiError(res.status, res.status === 401 ? "Token not accepted by Todoist" : `Todoist error ${res.status}`);
  }
  return res.json() as Promise<T>;
}

// Lists are paged (50 by default); fetch every page.
async function getAll<T>(token: string, path: string, params: Record<string, string> = {}): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  do {
    const page: { results: T[]; next_cursor: string | null } = await request(token, path, {
      ...params,
      limit: "200",
      ...(cursor ? { cursor } : {}),
    });
    out.push(...page.results);
    cursor = page.next_cursor;
  } while (cursor);
  return out;
}

export const getProjects = (token: string) => getAll<Project>(token, "/projects");

export async function getTasksByIds(token: string, ids: string[]) {
  const out: Task[] = [];
  for (let i = 0; i < ids.length; i += 50) out.push(...(await getAll<Task>(token, "/tasks", { ids: ids.slice(i, i + 50).join(",") })));
  return out;
}

// crypto.randomUUID only exists on https/localhost; this also works when testing over the local network.
export const newId = () =>
  "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });

// uuid: Todoist applies a command only once per uuid, so a resent command (after a lost answer) is harmless.
// temp_id: needed by Todoist for commands that create something (e.g. note_add).
export type Command = { type: string; args: Record<string, unknown>; uuid?: string; temp_id?: string };

// Sends commands through the sync endpoint (up to 100 per call). Returns, for each command, whether it succeeded.
export async function runCommands(token: string, commands: Command[]): Promise<boolean[]> {
  const ok: boolean[] = [];
  for (let i = 0; i < commands.length; i += 100) {
    const chunk = commands.slice(i, i + 100).map((c) => ({ ...c, uuid: c.uuid ?? newId() }));
    const res = await fetch(`${BASE}/sync`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ commands: chunk }),
    });
    if (!res.ok) throw new ApiError(res.status, `Todoist error ${res.status}`);
    const { sync_status } = (await res.json()) as { sync_status: Record<string, unknown> };
    ok.push(...chunk.map((c) => sync_status[c.uuid] === "ok"));
  }
  return ok;
}

// Like runCommands, but fails unless every command succeeded.
export async function sendCommands(token: string, commands: Command[]) {
  if (commands.length && !(await runCommands(token, commands)).every(Boolean)) throw new Error("Todoist refused the change");
}

// Quick add: understands "tomorrow", "p2", "#Project" like Todoist's own quick add.
export async function quickAdd(token: string, text: string): Promise<Task> {
  const res = await fetch(`${BASE}/tasks/quick`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new ApiError(res.status, `Todoist error ${res.status}`);
  return res.json();
}

// Moving to a section also moves to that section's project.
export const moveCommand = (id: string, to: { project_id: string; section_id: string | null }): Command => ({
  type: "item_move",
  args: to.section_id ? { id, section_id: to.section_id } : { id, project_id: to.project_id },
});

// A new due value for item_update ("YYYY-MM-DD" or with "THH:MM:SS"). For recurring tasks the repeat
// rule must be sent along, or Todoist drops it (tested in step 0); one-off tasks only need the date.
export function dueArg(due: Due, date: string) {
  const tz = due.timezone ? { timezone: due.timezone } : {};
  return due.is_recurring ? { date, string: due.string, lang: due.lang, is_recurring: true, ...tz } : { date, ...tz };
}

export const setDueCommand = (id: string, due: Due, date: string): Command => ({
  type: "item_update",
  args: { id, due: dueArg(due, date) },
});

export type Section = { id: string; name: string; project_id: string };

export const getSections = (token: string) => getAll<Section>(token, "/sections");

export const getOverdueAndToday = (token: string) =>
  getAll<Task>(token, "/tasks/filter", { query: "overdue | today" });

export const getProjectTasks = (token: string, projectId: string) =>
  getAll<Task>(token, "/tasks", { project_id: projectId });

export type ProjectNote = { id: string; project_id: string; content: string; is_deleted?: boolean };

// All project comments in one request (the "notes" resource also returns task comments, which are ignored).
export async function getProjectNotes(token: string): Promise<ProjectNote[]> {
  const res = await fetch(`${BASE}/sync`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ sync_token: "*", resource_types: ["notes"] }),
  });
  if (!res.ok) throw new ApiError(res.status, `Todoist error ${res.status}`);
  return ((await res.json()) as { project_notes?: ProjectNote[] }).project_notes ?? [];
}
