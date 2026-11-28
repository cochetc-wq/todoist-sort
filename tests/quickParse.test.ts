import { test } from "node:test";
import assert from "node:assert/strict";
import { detect, matchProjects, projectQuery, withoutProject } from "../src/quickParse.ts";

const project = (id: string, name: string) => ({ id, name, parent_id: null, child_order: 0 });
const projects = [project("1", "Inbox"), project("2", "Sandbox (todoist-sort)"), project("3", "EVOLUTION"), project("4", "Health")];

const found = (text: string) => {
  const r = detect(text, projects, null);
  return { date: r.date, priority: r.priority, project: r.project?.name };
};

test("dates in English", () => {
  assert.equal(found("Call the bank tomorrow").date, "tomorrow");
  assert.equal(found("Report next friday at 3pm").date, "next friday at 3pm");
  assert.equal(found("Pay rent 5 dec").date, "5 dec");
  assert.equal(found("Pay rent Dec 5").date, "Dec 5");
  assert.equal(found("Water plants every monday").date, "every monday");
  assert.equal(found("Review in 3 days").date, "in 3 days");
});

test("dates in French", () => {
  assert.equal(found("Appeler la banque demain").date, "demain");
  assert.equal(found("Réunion vendredi à 14h").date, "vendredi à 14h");
  assert.equal(found("Payer le loyer 5 décembre").date, "5 décembre");
  assert.equal(found("Sport tous les jours").date, "tous les jours");
  assert.equal(found("Bilan chaque semaine").date, "chaque semaine");
});

test("no date inside other words", () => {
  assert.equal(found("Visit the monument").date, undefined);
  assert.equal(found("Saturnine thoughts").date, undefined);
});

test("priorities", () => {
  assert.equal(found("Task p1").priority, 1);
  assert.equal(found("Task P3 tomorrow").priority, 3);
  assert.equal(found("Task p5").priority, undefined);
  assert.equal(found("map2 drawing").priority, undefined);
});

test("one-word #project typed directly, any case or accents", () => {
  assert.equal(found("Run #health").project, "Health");
  assert.equal(found("Lire #évolution").project, "EVOLUTION");
  assert.equal(found("Thing #unknown").project, undefined);
});

test("picked project with spaces in its name", () => {
  const r = detect("Test #Sandbox (todoist-sort) tomorrow p2", projects, projects[1]);
  assert.equal(r.project?.name, "Sandbox (todoist-sort)");
  assert.equal(r.date, "tomorrow");
  assert.equal(r.priority, 2);
  assert.deepEqual(r.ranges.map((x) => x.kind), ["project", "date", "priority"]);
  assert.equal(withoutProject("Test #Sandbox (todoist-sort) tomorrow p2", projects[1]), "Test tomorrow p2");
});

test("project list while typing #", () => {
  assert.deepEqual(projectQuery("Buy milk #sa", 12), { start: 9, query: "sa" });
  assert.equal(projectQuery("Buy milk", 8), null);
  assert.deepEqual(matchProjects(projects, "sa").map((p) => p.name), ["Sandbox (todoist-sort)"]);
  assert.deepEqual(matchProjects(projects, "e").map((p) => p.name), ["EVOLUTION", "Health"]); // starts with first
  assert.deepEqual(matchProjects(projects, "o").map((p) => p.name), ["Inbox", "Sandbox (todoist-sort)", "EVOLUTION"]);
});
