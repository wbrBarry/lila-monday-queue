// Date helpers. Dates are "YYYY-MM-DD" strings with no time zone.
// All math is done on day numbers (days since 1970-01-01, UTC), never on local Date objects,
// so the result is the same in Vancouver and in Shanghai.
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;

  const MS_PER_DAY = 86400000;
  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // "2026-10-05" -> day number, or null if the text is not a real calendar date.
  function parseDate(text) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || "").trim());
    if (!match) return null;
    const y = Number(match[1]), m = Number(match[2]), d = Number(match[3]);
    if (m < 1 || m > 12 || d < 1) return null;
    const day = Date.UTC(y, m - 1, d) / MS_PER_DAY;
    // Date.UTC rolls 2026-02-30 over to March; reject that.
    if (toDateString(day) !== match[0]) return null;
    return day;
  }

  function fromYmd(y, m, d) {
    return Date.UTC(y, m - 1, d) / MS_PER_DAY;
  }

  function utcParts(day) {
    const date = new Date(day * MS_PER_DAY);
    return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate(), weekday: date.getUTCDay() };
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  // day number -> "2026-10-05"
  function toDateString(day) {
    const p = utcParts(day);
    return p.y + "-" + pad(p.m) + "-" + pad(p.d);
  }

  // day number -> "Tue Oct 6"
  function formatShort(day) {
    const p = utcParts(day);
    return WEEKDAYS[p.weekday] + " " + MONTHS[p.m - 1] + " " + p.d;
  }

  // day number -> "Oct 6"
  function formatMonthDay(day) {
    const p = utcParts(day);
    return MONTHS[p.m - 1] + " " + p.d;
  }

  function daysBetween(fromDay, toDay) {
    return toDay - fromDay;
  }

  // Business days are Monday to Friday, minus any listed holidays.
  function isBusinessDay(day, holidays) {
    const weekday = utcParts(day).weekday;
    if (weekday === 0 || weekday === 6) return false;
    return !(holidays || []).includes(toDateString(day));
  }

  // Move forward n business days. From a weekend, 1 business day lands on Monday.
  function addBusinessDays(day, n, holidays) {
    let result = day;
    let left = n;
    while (left > 0) {
      result += 1;
      if (isBusinessDay(result, holidays)) left -= 1;
    }
    return result;
  }

  // "sep" -> 9
  function monthNumber(name) {
    return MONTHS.findIndex((m) => m.toLowerCase() === String(name).slice(0, 3).toLowerCase()) + 1;
  }

  const api = { parseDate, fromYmd, toDateString, formatShort, formatMonthDay, daysBetween, isBusinessDay, addBusinessDays, monthNumber, utcParts };
  if (isNode) module.exports = api;
  else (root.MQ = root.MQ || {}).dates = api;
})(this);
