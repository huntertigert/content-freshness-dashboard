import assert from "node:assert/strict";
import test from "node:test";
import { addSixMonthsClamped, parseCalendarDate, parseReviewedOnDate } from "./review-dates.js";

test("rejects malformed and impossible calendar dates", () => {
  for (const value of [
    "",
    "2025-2-03",
    "2025/02/03",
    "2025-13-01",
    "2025-04-31",
    "2025-02-29",
    "not-a-date",
    null,
    20250101,
  ]) {
    assert.equal(parseCalendarDate(value), null, `expected ${String(value)} to be rejected`);
  }
});

test("accepts valid leap days and calendar dates", () => {
  assert.equal(parseCalendarDate("2024-02-29")?.toISOString(), "2024-02-29T12:00:00.000Z");
  assert.equal(parseCalendarDate("2025-02-28")?.toISOString(), "2025-02-28T12:00:00.000Z");
});

test("rejects future reviewed-on dates but accepts today and past dates", () => {
  const today = new Date("2026-11-10T08:00:00.000Z");

  assert.equal(parseReviewedOnDate("2026-11-09", today)?.toISOString(), "2026-11-09T12:00:00.000Z");
  assert.equal(parseReviewedOnDate("2026-11-10", today)?.toISOString(), "2026-11-10T12:00:00.000Z");
  assert.equal(parseReviewedOnDate("2026-11-11", today), null);
});

test("allows future dates for scheduling", () => {
  assert.equal(
    parseCalendarDate("2027-03-15")?.toISOString(),
    "2027-03-15T12:00:00.000Z",
  );
});

test("schedules six months later and clamps month ends including leap years", () => {
  const cases = [
    ["2025-08-31", "2026-02-28"],
    ["2023-08-31", "2024-02-29"],
    ["2024-08-31", "2025-02-28"],
    ["2024-02-29", "2024-08-29"],
  ];

  for (const [reviewedOn, expectedNextReviewOn] of cases) {
    const reviewedAt = parseCalendarDate(reviewedOn);
    assert.ok(reviewedAt);
    assert.equal(
      addSixMonthsClamped(reviewedAt).toISOString(),
      `${expectedNextReviewOn}T12:00:00.000Z`,
      `six-month schedule from ${reviewedOn}`,
    );
  }
});
