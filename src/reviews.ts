// When each project was last reviewed: stored in Todoist as one project comment
// ("Last reviewed with Todoist Sort on 2026-11-29"), so iPhone and Windows show the same date.
// A local copy makes the dates show at once and covers reviews still waiting to be sent.
import { getProjectNotes, newId, type Command } from "./api";
import { enqueue } from "./outbox";

const PREFIX = "Last reviewed with Todoist Sort on ";
const KEY = "todoist-sort.reviews";

export type Reviews = Record<string, { date: string; noteId?: string }>; // by project id

export function cachedReviews(): Reviews {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
const saveCache = (r: Reviews) => localStorage.setItem(KEY, JSON.stringify(r));

// Read all review comments from Todoist (one request). If a project has more than one, the newest is kept
// and the others are deleted. A newer local date (review not sent yet) wins over Todoist's.
export async function loadReviews(token: string): Promise<Reviews> {
  const notes = (await getProjectNotes(token))
    .filter((n) => !n.is_deleted && n.content.startsWith(PREFIX))
    .sort((a, b) => a.content.localeCompare(b.content)); // oldest date first
  const out: Reviews = {};
  const duplicates: string[] = [];
  for (const n of notes) {
    const previous = out[n.project_id]?.noteId;
    if (previous) duplicates.push(previous);
    out[n.project_id] = { date: n.content.slice(PREFIX.length, PREFIX.length + 10), noteId: n.id };
  }
  if (duplicates.length) {
    enqueue({ id: newId(), label: "extra review comments", commands: duplicates.map((id) => ({ type: "note_delete", args: { id } })) });
  }
  for (const [projectId, local] of Object.entries(cachedReviews())) {
    if (!out[projectId] || local.date > out[projectId].date) out[projectId] = { date: local.date, noteId: out[projectId]?.noteId };
  }
  saveCache(out);
  return out;
}

// Record today's review of these projects: updates each project's comment, or adds one.
// Sent through the outbox as one change (works offline).
export function markReviewed(reviews: Reviews, projects: { id: string; name: string }[], today: string): Reviews {
  const todo = projects.filter((p) => reviews[p.id]?.date !== today);
  if (!todo.length) return reviews;
  const content = PREFIX + today;
  const next = { ...reviews };
  const commands: Command[] = todo.map(({ id }) => {
    const noteId = reviews[id]?.noteId;
    next[id] = { date: today, noteId };
    return noteId
      ? { type: "note_update", args: { id: noteId, content } }
      : { type: "note_add", temp_id: newId(), args: { project_id: id, content } };
  });
  const label = todo.length === 1 ? `review date of ${todo[0].name}` : `review dates of ${todo.length} projects`;
  enqueue({ id: newId(), label, commands });
  saveCache(next);
  return next;
}
