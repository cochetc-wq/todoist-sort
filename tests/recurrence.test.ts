// Run with: npm test   (Node's built-in test runner; Node 24 runs TypeScript directly)
import { test } from "node:test";
import assert from "node:assert/strict";
import { dailyOrWeekly, fitsToday } from "../src/recurrence.ts";

const DAILY = [0, 1, 2, 3, 4, 5, 6];
const WORK = [1, 2, 3, 4, 5];

// Repeat rules found in the user's Todoist on 2026-11-28, plus the plan's examples.
const autoComplete: [string, number[] | "week"][] = [
  ["every day", DAILY],
  ["every! day", DAILY],
  ["every workday", WORK],
  ["every weekday starting Jul 20", WORK],
  ["every weekday starting 20 Jul 2026", WORK],
  ["tous les jours", DAILY],
  ["chaque jour", DAILY],
  ["tous les jours ouvrables", WORK],
  ["every week", "week"],
  ["chaque semaine", "week"],
  ["toutes les semaines", "week"],
  ["every Saturday", [6]],
  ["every friday", [5]],
  ["every Friday", [5]],
  ["every fri", [5]],
  ["every Monday starting Jul 20", [1]],
  ["every Thursday starting Jul 23", [4]],
  ["every Friday starting 24 Jul 2026", [5]],
  ["every tuesday,thursday", [2, 4]],
  ["every Mon, Thu", [1, 4]],
  ["tous samedis", [6]],
  ["tous vendredis", [5]],
  ["tous les vendredis", [5]],
  ["tous les jeudis", [4]],
  ["tous les lun, jeu", [1, 4]],
  ["chaque jeu", [4]],
  ["chaque lundi", [1]],
  ["chaque sam", [6]],
  ["chaque ven", [5]],
  ["chaque vendredi", [5]],
  ["chaque vendredi à partir du 13 novembre 2026", [5]],
  ["chaque mardi", [2]],
  ["chaque dimanche", [0]],
  ["chaque dim", [0]],
];

const never = [
  "chaque 2e vendredi",
  "tous 6 mois",
  "every year",
  "every 6 months",
  "every 3 months",
  "tous 16",
  "Chaque 1er",
  "every month",
  "chaque 15",
  "tous les ans",
  "chaque mois",
  "tous les 3 mois",
  "tous les mois",
  "every 1st friday",
  "every friday ending 2026-07-24",
  "every tuesday,thursday ending 2027-01-28",
  "every friday for 2 weeks starting in 9 weeks",
  "every 2 days",
  "every other week",
  "2026-11-25",
];

for (const [rule, expected] of autoComplete) {
  test(`auto-complete: ${rule}`, () => {
    const r = dailyOrWeekly(rule);
    assert.ok(r, "should be recognised");
    if (expected === "week") assert.deepEqual(r, { sameWeekday: true });
    else assert.deepEqual(r, { days: expected });
  });
}

for (const rule of never) {
  test(`never: ${rule}`, () => assert.equal(dailyOrWeekly(rule), null));
}

test("fitsToday", () => {
  const sat = "2026-11-28"; // a Saturday
  assert.equal(fitsToday({ days: DAILY }, sat, "2026-11-29"), true);
  assert.equal(fitsToday({ days: WORK }, sat, "2026-11-30"), false);
  assert.equal(fitsToday({ days: [6] }, sat, "2026-12-05"), true);
  assert.equal(fitsToday({ days: [5] }, sat, "2026-12-04"), false);
  assert.equal(fitsToday({ sameWeekday: true }, sat, "2026-12-05"), true);
  assert.equal(fitsToday({ sameWeekday: true }, sat, "2026-12-03"), false);
});
