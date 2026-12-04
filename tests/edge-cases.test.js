// Edge cases from tests/fixtures/test_ticket.csv. Each row's test_case column says what should happen
// with Today = 2026-10-05; the expected values below come from those notes.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const config = require("../js/config.js");
const csv = require("../js/csv.js");
const rules = require("../js/rules.js");
const patterns = require("../js/patterns.js");

const loaded = csv.loadTickets(fs.readFileSync(path.join(__dirname, "fixtures", "test_ticket.csv"), "utf8"));

// Same steps as app.js: effective tickets -> patterns on open tickets -> analyze.
function run() {
  const tickets = rules.effectiveTickets(loaded.tickets, {});
  const open = tickets.filter((t) => t.status !== "closed");
  const groups = patterns.findPatterns(open, config).symptomGroups;
  return rules.analyze(tickets, "2026-10-05", config, groups);
}

const result = run();

function find(id) {
  return result.queue.find((item) => item.ticket.ticket_id === id);
}

function reason(id, code) {
  const item = find(id);
  return item && item.reasons.find((r) => r.code === code);
}

// Codes of the reasons that set a tier (info reasons such as PATTERN are left out).
function tierCodes(id) {
  return find(id).reasons.filter((r) => r.tier !== null).map((r) => r.code);
}

test("fixture loads all 37 tickets with no errors", () => {
  assert.deepEqual(loaded.errors, []);
  assert.equal(loaded.tickets.length, 37);
});

// ---------- Carrier claim (house rule 3) ----------

test("E-01: claim deadline is today", () => {
  assert.equal(reason("E-01", "CLAIM_DEADLINE").text, "Carrier claim due today");
  assert.equal(find("E-01").tier, 1);
});

test("E-02: missed claim deadline is ranked first", () => {
  assert.match(reason("E-02", "CLAIM_DEADLINE").text, /missed on Tue Sep 29/);
  assert.equal(result.queue[0].ticket.ticket_id, "E-02");
});

test("E-03: claim deadline exactly 7 days away is flagged (boundary included)", () => {
  assert.equal(reason("E-03", "CLAIM_DEADLINE").text, "Carrier claim must be filed by Mon Oct 12 (7 days left)");
  assert.equal(find("E-03").tier, 1);
});

test("E-04: claim deadline 8 days away is not flagged", () => {
  assert.equal(reason("E-04", "CLAIM_DEADLINE"), undefined);
  assert.equal(reason("E-04", "REPLY_DUE_LATER").text, "Reply due Tue Oct 6");
  assert.equal(find("E-04").tier, 6);
});

test("E-05: 'claim filed' in the CSV note removes the claim deadline", () => {
  assert.deepEqual(tierCodes("E-05"), ["REPLY_OVERDUE"]);
});

test("E-06: a part cracked after months of use is a warranty case, not a carrier claim", () => {
  assert.deepEqual(tierCodes("E-06"), ["REPLY_OVERDUE"]);
});

test("claim filed phrasings count; 'claim not filed' does not", () => {
  const filed = config.KEYWORDS.claimFiled;
  ["Carrier claim filed 2026-09-30", "Claim was filed today", "The claim has been filed"].forEach((text) => assert.ok(filed.test(text), text));
  ["Carrier claim not filed yet.", "Claim has not been filed"].forEach((text) => assert.ok(!filed.test(text), text));
});

// ---------- Refund (house rule 2) ----------

test("E-07: refund window closes today", () => {
  assert.equal(reason("E-07", "REFUND_WINDOW_CLOSING").text, "Refund window closes Mon Oct 5 (today)");
  assert.equal(find("E-07").tier, 1);
});

test("E-10: 'I don't want a refund' is not a refund request", () => {
  assert.deepEqual(tierCodes("E-10"), ["REPLY_OVERDUE"]);
  ["REFUND_WINDOW_CLOSING", "PAST_REFUND_WINDOW", "REFUND_ON_HOLD"].forEach((code) => assert.equal(reason("E-10", code), undefined, code));
});

test("E-11: 'money back' is a refund request", () => {
  assert.equal(reason("E-11", "REFUND_WINDOW_CLOSING").text, "Refund window closes Sat Oct 10 (5 days left)");
  assert.equal(find("E-11").tier, 1);
});

test("refund phrasings: 'do not need a refund' and a curly apostrophe are not requests", () => {
  const asks = (issue) => config.KEYWORDS.refund.test(issue) && !config.KEYWORDS.noRefund.test(issue);
  assert.ok(!asks("We do not need a refund, just a new filter."));
  assert.ok(!asks("I don’t want a refund."));
  assert.ok(asks("Please refund me."));
});

// ---------- Status and reply ----------

test("E-14: status 'Closed' (capital C) goes to the Closed section", () => {
  assert.equal(find("E-14"), undefined);
  assert.deepEqual(result.closed.map((t) => t.ticket_id), ["E-14", "E-29"]);
});

test("E-15: status 'Waiting on warehouse' (capital W) can be stalled", () => {
  assert.equal(find("E-15").ticket.status, "waiting on warehouse");
  assert.equal(reason("E-15", "STALLED").text, "No update sent to the customer for 10 days");
});

test("E-16: a customer's reply is overdue even when the status says 'waiting on customer'", () => {
  assert.equal(reason("E-16", "REPLY_OVERDUE").text, "Customer has waited 6 days. Reply was due Wed Sep 30.");
  // E-17 is the opposite: our message is the latest, so nothing is due.
  assert.deepEqual(tierCodes("E-17"), ["NOTHING_DUE"]);
});

test("E-21/E-22: stalled starts at exactly 5 days without an update", () => {
  assert.equal(reason("E-21", "STALLED"), undefined);
  assert.equal(find("E-21").tier, 6);
  assert.equal(reason("E-22", "STALLED").text, "No update sent to the customer for 5 days");
});

// ---------- Promise ----------

test("E-26: 'you said you'd ... by Sep 30' is a promise", () => {
  assert.equal(reason("E-26", "PROMISE_PASSED").text, "We promised Wed Sep 30. That date has passed.");
});

test("promise phrasings: 'told me' and 'told us' ... by <date>", () => {
  const promise = config.KEYWORDS.promise;
  assert.deepEqual(promise.exec("You told me it would ship by Oct 3.").slice(1), ["Oct", "3"]);
  assert.deepEqual(promise.exec("Support told us a fix by September 28.").slice(1), ["Sep", "28"]);
});

// ---------- Same customer ----------

test("E-27/E-28: same customer with different capitals is grouped; the closed E-29 is not counted", () => {
  const ids = result.queue.map((item) => item.ticket.ticket_id);
  assert.equal(ids.indexOf("E-28"), ids.indexOf("E-27") + 1);
  assert.equal(reason("E-27", "SAME_CUSTOMER").text, "Same customer as E-28");
  assert.equal(reason("E-28", "SAME_CUSTOMER").text, "Same customer as E-27");
  assert.ok(reason("E-28", "REPEAT_CONTACT"));
});
