import { test } from "node:test";
import assert from "node:assert/strict";
import { dueByToday, sortDeck, withSubprojects } from "../src/deckTasks.ts";
import type { Project, Task } from "../src/api.ts";

const task = (id: string, priority: Task["priority"], date: string | null): Task => ({
  id, content: id, description: "", project_id: "p", section_id: null, parent_id: null, priority, labels: [],
  due: date ? { date, string: date, lang: "en", is_recurring: false, timezone: null } : null,
});

test("deck order: P1 first, then oldest date, undated last within a priority", () => {
  const tasks = [
    task("p4-old", 1, "2026-01-01"),
    task("p1-undated", 4, null),
    task("p2-new", 3, "2026-11-30"),
    task("p1-new", 4, "2026-11-30"),
    task("p1-old-late", 4, "2026-11-20T15:00:00"),
    task("p1-old-early", 4, "2026-11-20T09:00:00"),
    task("p2-old", 3, "2026-11-01"),
  ];
  assert.deepEqual(sortDeck(tasks).map((t) => t.id), [
    "p1-old-early", "p1-old-late", "p1-new", "p1-undated", "p2-old", "p2-new", "p4-old",
  ]);
});

const project = (id: string, parent_id: string | null, is_archived = false): Project =>
  ({ id, name: id, parent_id, child_order: 0, is_archived });

test("ticked projects include all their subprojects, each once, archived ones left out", () => {
  const projects = [
    project("HPC", null), project("A", "HPC"), project("A1", "A"), project("A1x", "A1"),
    project("B", "HPC"), project("Old", "HPC", true), project("Other", null),
  ];
  assert.deepEqual(withSubprojects(projects, ["HPC"]).sort(), ["A", "A1", "A1x", "B", "HPC"]);
  assert.deepEqual(withSubprojects(projects, ["A1", "HPC"]).sort(), ["A", "A1", "A1x", "B", "HPC"]); // A1 not twice
  assert.deepEqual(withSubprojects(projects, ["Other"]), ["Other"]);
});

test("only overdue + today: drops future and undated tasks, keeps timed tasks due today", () => {
  const tasks = [
    task("overdue", 1, "2026-11-01"), task("today", 1, "2026-11-30"), task("today-timed", 1, "2026-11-30T18:00:00"),
    task("tomorrow", 1, "2026-12-01"), task("undated", 1, null),
  ];
  assert.deepEqual(dueByToday(tasks, "2026-11-30").map((t) => t.id), ["overdue", "today", "today-timed"]);
});
