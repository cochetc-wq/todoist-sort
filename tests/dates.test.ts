import { test } from "node:test";
import assert from "node:assert/strict";
import { nextMonday, pushTarget } from "../src/dates.ts";

test("next Monday for undated tasks", () => {
  assert.equal(nextMonday("2026-11-23"), "2026-11-30"); // Mon -> next Mon
  assert.equal(nextMonday("2026-11-27"), "2026-11-30"); // Fri -> Mon
  assert.equal(nextMonday("2026-11-28"), "2026-11-30"); // Sat -> Mon
  assert.equal(nextMonday("2026-11-29"), "2026-12-07"); // Sun -> Monday after next (8 days)
  assert.equal(nextMonday("2026-12-31"), "2027-01-04"); // across the year
});

test("push target: weekdays go one week ahead", () => {
  assert.equal(pushTarget("2026-11-23"), "2026-11-30"); // Mon -> Mon
  assert.equal(pushTarget("2026-11-27"), "2026-12-04"); // Fri -> Fri
});

test("push target: weekends go to the coming Friday", () => {
  assert.equal(pushTarget("2026-11-28"), "2026-12-04"); // Sat -> Fri
  assert.equal(pushTarget("2026-11-29"), "2026-12-04"); // Sun -> Fri
});

test("push target: across a month and a year", () => {
  assert.equal(pushTarget("2026-12-27"), "2027-01-01"); // Sun -> Fri
  assert.equal(pushTarget("2026-12-31"), "2027-01-07"); // Thu -> Thu
});
