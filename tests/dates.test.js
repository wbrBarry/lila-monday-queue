const test = require("node:test");
const assert = require("node:assert/strict");
const dates = require("../js/dates.js");

const d = dates.parseDate;

test("parseDate accepts real dates and rejects bad ones", () => {
  assert.equal(dates.toDateString(d("2026-10-05")), "2026-10-05");
  assert.equal(d("2026-13-01"), null);
  assert.equal(d("2026-02-30"), null);
  assert.equal(d("2026/10/05"), null);
  assert.equal(d(""), null);
  assert.equal(d("yesterday"), null);
});

test("days between 2026-08-25 and 2026-09-24 is 30", () => {
  assert.equal(dates.daysBetween(d("2026-08-25"), d("2026-09-24")), 30);
});

test("formatShort gives weekday, month and day", () => {
  assert.equal(dates.formatShort(d("2026-10-06")), "Tue Oct 6");
  assert.equal(dates.formatShort(d("2026-09-25")), "Fri Sep 25");
});

test("next business day skips the weekend", () => {
  const next = (s) => dates.toDateString(dates.addBusinessDays(d(s), 1, []));
  assert.equal(next("2026-10-01"), "2026-10-02"); // Thu -> Fri
  assert.equal(next("2026-10-02"), "2026-10-05"); // Fri -> Mon
  assert.equal(next("2026-10-03"), "2026-10-05"); // Sat -> Mon
  assert.equal(next("2026-10-04"), "2026-10-05"); // Sun -> Mon
});

test("holidays are skipped", () => {
  const due = dates.addBusinessDays(d("2026-10-02"), 1, ["2026-10-05"]);
  assert.equal(dates.toDateString(due), "2026-10-06");
});
