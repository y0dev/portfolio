import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { daysBetween, getPlanStart, getPlanYear, parseDateKey, toDateKey } from "../src/utils/reading-dates.ts";

const plan = createRequire(import.meta.url)("../src/data/bible-reading-plan.json");

// Mondays of week 1 in the schedules published at fivedaybiblereading.com
test("week 1 matches the published schedules", () => {
  const published = { 2021: "2021-01-04", 2022: "2022-01-03", 2026: "2025-12-29", 2027: "2027-01-04" };
  for (const [year, start] of Object.entries(published)) {
    assert.equal(toDateKey(getPlanStart(Number(year))), start);
  }
});

test("the plan year changes on week 1, not on January 1", () => {
  assert.equal(getPlanYear(new Date(2025, 11, 28, 23, 59)), 2025);
  assert.equal(getPlanYear(new Date(2025, 11, 29)), 2026);
  assert.equal(getPlanYear(new Date(2026, 11, 31)), 2026);
  assert.equal(getPlanYear(new Date(2027, 0, 3, 23, 59)), 2026);
  assert.equal(getPlanYear(new Date(2027, 0, 4)), 2027);
});

test("each plan year starts on a Monday and lasts 52 or 53 weeks", () => {
  for (let year = 2000; year < 2100; year++) {
    assert.equal(getPlanStart(year).getDay(), 1);
    assert.ok([364, 371].includes(daysBetween(getPlanStart(year), getPlanStart(year + 1))));
  }
});

test("a date key is the local day at any hour", () => {
  assert.equal(toDateKey(new Date(2026, 11, 31, 23, 30)), "2026-12-31");
  assert.equal(toDateKey(new Date(2027, 0, 1, 0, 30)), "2027-01-01");
  assert.equal(toDateKey(parseDateKey("2027-01-04")), "2027-01-04");
});

test("the plan data is 52 weeks of 5 days in order", () => {
  assert.equal(plan.length, 260);
  plan.forEach((entry, i) => {
    assert.deepEqual([entry.week, entry.day], [Math.floor(i / 5) + 1, (i % 5) + 1]);
  });
});
