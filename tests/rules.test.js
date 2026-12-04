// Expected values come from SPEC section 8 (hand-checked). Do not change them to make the code pass.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const config = require("../js/config.js");
const csv = require("../js/csv.js");
const rules = require("../js/rules.js");
const patterns = require("../js/patterns.js");
const sample = require("../js/sample-data.js");

const rows = csv.loadTickets(sample.text).tickets;

// Same steps as app.js: effective tickets -> patterns on open tickets -> analyze.
function run(options) {
  const opts = options || {};
  const cfg = Object.assign({}, config, opts.config || {});
  const tickets = rules.effectiveTickets(rows, opts.changes || {});
  const open = tickets.filter((t) => t.status !== "closed");
  const groups = patterns.findPatterns(open, cfg).symptomGroups;
  return rules.analyze(tickets, opts.today || "2026-10-05", cfg, groups);
}

function find(result, id) {
  return result.queue.find((item) => item.ticket.ticket_id === id);
}

function reason(result, id, code) {
  const item = find(result, id);
  return item && item.reasons.find((r) => r.code === code);
}

test("sample-data.js contains exactly the text of tickets.csv", () => {
  const fileText = fs.readFileSync(path.join(__dirname, "..", "tickets.csv"), "utf8");
  const norm = (s) => s.replace(/\r\n/g, "\n");
  assert.equal(norm(sample.text), norm(fileText));
});

test("queue order and tiers match section 8", () => {
  const result = run();
  const got = result.queue.map((item) => item.ticket.ticket_id + ":" + item.tier);
  assert.deepEqual(got, [
    "T-104:1", "T-108:1", "T-109:2", "T-101:4", "T-102:2", "T-112:2",
    "T-110:3", "T-105:3", "T-103:4", "T-106:4", "T-107:4", "T-111:4"
  ]);
});

test("required reasons appear for every ticket (section 8)", () => {
  const result = run();
  const expected = {
    "T-104": ["CLAIM_DEADLINE", "REPLY_OVERDUE"],
    "T-108": ["REFUND_WINDOW_CLOSING", "REPLY_OVERDUE"],
    "T-109": ["REPLY_OVERDUE", "PAST_REFUND_WINDOW", "REPEAT_CONTACT", "SAME_CUSTOMER"],
    "T-101": ["REPLY_DUE_TODAY", "PAST_REFUND_WINDOW", "REPEAT_CONTACT", "SAME_CUSTOMER", "PATTERN"],
    "T-102": ["REPLY_OVERDUE", "PATTERN"],
    "T-112": ["REPLY_OVERDUE", "PATTERN"],
    "T-110": ["STALLED", "PROMISE_PASSED"],
    "T-105": ["STALLED", "REFUND_ON_HOLD"],
    "T-103": ["REPLY_DUE_TODAY", "PATTERN"],
    "T-106": ["REPLY_DUE_TODAY"],
    "T-107": ["REPLY_DUE_TODAY"],
    "T-111": ["REPLY_DUE_TODAY"]
  };
  Object.keys(expected).forEach((id) => {
    const codes = find(result, id).reasons.map((r) => r.code);
    expected[id].forEach((code) => assert.ok(codes.includes(code), id + " should have " + code + ", has " + codes.join(", ")));
  });
});

test("reason details: dates, days left and days waited", () => {
  const r = run();
  assert.equal(reason(r, "T-104", "CLAIM_DEADLINE").text, "Carrier claim must be filed by Tue Oct 6 (1 day left)");
  assert.equal(reason(r, "T-104", "REPLY_OVERDUE").text, "Customer has waited 11 days. Reply was due Fri Sep 25.");
  assert.equal(reason(r, "T-108", "REFUND_WINDOW_CLOSING").text, "Refund window closes Sat Oct 10 (5 days left)");
  assert.equal(reason(r, "T-108", "REPLY_OVERDUE").text, "Customer has waited 6 days. Reply was due Wed Sep 30.");
  assert.equal(reason(r, "T-109", "REPLY_OVERDUE").text, "Customer has waited 5 days. Reply was due Thu Oct 1.");
  assert.match(reason(r, "T-109", "PAST_REFUND_WINDOW").text, /ended Thu Sep 24/);
  assert.match(reason(r, "T-101", "PAST_REFUND_WINDOW").text, /ended Thu Sep 24/);
  assert.equal(reason(r, "T-109", "SAME_CUSTOMER").text, "Same customer as T-101");
  assert.equal(reason(r, "T-101", "SAME_CUSTOMER").text, "Same customer as T-109");
  assert.equal(reason(r, "T-102", "REPLY_OVERDUE").text, "Customer has waited 4 days. Reply was due Fri Oct 2.");
  assert.equal(reason(r, "T-112", "REPLY_OVERDUE").text, "Customer has waited 4 days. Reply was due Fri Oct 2.");
  assert.equal(reason(r, "T-110", "STALLED").text, "No update sent to the customer for 9 days");
  assert.equal(reason(r, "T-110", "PROMISE_PASSED").text, "We promised Sat Sep 26. That date has passed.");
  assert.equal(reason(r, "T-105", "STALLED").text, "No update sent to the customer for 8 days");
});

test("pattern reasons: T-101 and T-103 cycle stops, T-102 both, T-112 amber", () => {
  const r = run();
  const labels = (id) => find(r, id).reasons.filter((x) => x.code === "PATTERN").map((x) => x.text).join(" | ");
  assert.match(labels("T-101"), /Cycle stops/);
  assert.match(labels("T-103"), /Cycle stops/);
  assert.match(labels("T-102"), /Cycle stops/);
  assert.match(labels("T-102"), /Amber light/);
  assert.match(labels("T-112"), /Amber light/);
  assert.doesNotMatch(labels("T-112"), /Cycle stops/);
});

test("summary counts", () => {
  assert.deepEqual(run().counts, { deadline: 2, overdue: 5, dueToday: 5, stalled: 2, open: 12 });
});

test("REPLY_SLA_BUSINESS_DAYS = 2", () => {
  const r = run({ config: { REPLY_SLA_BUSINESS_DAYS: 2 } });
  assert.ok(reason(r, "T-102", "REPLY_DUE_TODAY"));
  assert.ok(reason(r, "T-112", "REPLY_DUE_TODAY"));
  assert.equal(reason(r, "T-109", "REPLY_OVERDUE").text, "Customer has waited 5 days. Reply was due Fri Oct 2.");
  ["T-101", "T-103", "T-106", "T-107", "T-111"].forEach((id) => {
    assert.equal(reason(r, id, "REPLY_DUE_LATER").text, "Reply due Tue Oct 6", id);
  });
});

test("claim deadline on the day and after it is missed", () => {
  const onDay = run({ today: "2026-10-06" });
  assert.equal(reason(onDay, "T-104", "CLAIM_DEADLINE").text, "Carrier claim due today");

  const after = run({ today: "2026-10-07" });
  assert.match(reason(after, "T-104", "CLAIM_DEADLINE").text, /missed on Tue Oct 6/);
  assert.equal(after.queue[0].ticket.ticket_id, "T-104");
});

test("a user note 'claim filed' removes CLAIM_DEADLINE", () => {
  const r = run({ changes: { "T-104": { notes: [{ text: "Claim filed with carrier today.", at: "2026-10-05 09:00" }] } } });
  assert.equal(reason(r, "T-104", "CLAIM_DEADLINE"), undefined);
});

test("'Log reply sent' on T-102 leaves NOTHING_DUE plus PATTERN", () => {
  const r = run({ changes: { "T-102": { lastReplyFrom: "us", lastReplyDate: "2026-10-05", notes: [] } } });
  const codes = find(r, "T-102").reasons.map((x) => x.code);
  assert.ok(!codes.includes("REPLY_OVERDUE"));
  assert.ok(codes.includes("NOTHING_DUE"));
  assert.ok(codes.includes("PATTERN"));
  assert.equal(find(r, "T-102").tier, 6);
});

test("status 'closed' removes a ticket from the queue, the counts and the patterns", () => {
  const r = run({ changes: { "T-102": { status: "closed", notes: [] } } });
  assert.equal(find(r, "T-102"), undefined);
  assert.deepEqual(r.closed.map((t) => t.ticket_id), ["T-102"]);
  assert.equal(r.counts.open, 11);
  assert.equal(r.counts.overdue, 4);
  // Amber light now has one customer, so T-112 is no longer part of a pattern.
  assert.equal(reason(r, "T-112", "PATTERN"), undefined);
});

test("closing T-109 removes SAME_CUSTOMER from T-101", () => {
  const r = run({ changes: { "T-109": { status: "closed", notes: [] } } });
  assert.equal(reason(r, "T-101", "SAME_CUSTOMER"), undefined);
});

test("every ticket shows at least one reason", () => {
  run().queue.forEach((item) => assert.ok(item.reasons.length > 0, item.ticket.ticket_id));
});
