// Expected values come from SPEC section 9.
const test = require("node:test");
const assert = require("node:assert/strict");
const config = require("../js/config.js");
const csv = require("../js/csv.js");
const rules = require("../js/rules.js");
const patterns = require("../js/patterns.js");
const dates = require("../js/dates.js");
const sample = require("../js/sample-data.js");

const open = rules.effectiveTickets(csv.loadTickets(sample.text).tickets, {});
const result = patterns.findPatterns(open, config);
const ids = (tickets) => tickets.map((t) => t.ticket_id);

test("two symptom groups: cycle stops and amber light (Wi-Fi and damage have one customer)", () => {
  assert.deepEqual(result.symptomGroups.map((g) => g.id), ["cycle-stops", "amber-light"]);
});

test("cycle stops group details", () => {
  const g = result.symptomGroups[0];
  assert.deepEqual(ids(g.tickets), ["T-101", "T-102", "T-103"]);
  assert.equal(g.customerCount, 3);
  assert.equal(patterns.firmwareSummary(g), "all on 2.4.1");
  assert.deepEqual(g.countries, ["CA", "US"]);
  assert.equal(dates.formatMonthDay(g.deliveredFrom), "Aug 25");
  assert.equal(dates.formatMonthDay(g.deliveredTo), "Sep 20");
  assert.equal(patterns.otherFirmwareSummary(g), "2.4.0 (3 open tickets), 2.3.0 (4 open tickets)");
});

test("amber light group: T-102 on 2.4.1 and T-112 on 2.4.0", () => {
  const g = result.symptomGroups[1];
  assert.deepEqual(ids(g.tickets), ["T-102", "T-112"]);
  assert.equal(g.customerCount, 2);
  assert.equal(patterns.firmwareSummary(g), "2.4.1 (1), 2.4.0 (1)");
});

test("same customer: Maya Okafor with T-101 and T-109", () => {
  assert.equal(result.sameCustomers.length, 1);
  assert.equal(result.sameCustomers[0].customer, "Maya Okafor");
  assert.deepEqual(ids(result.sameCustomers[0].tickets), ["T-101", "T-109"]);
});

test("escalation draft matches the template", () => {
  const expected = [
    'Firmware 2.4.1: 3 customers report "Cycle stops or pauses mid-run"',
    "",
    "Tickets:",
    '- T-101 Maya Okafor (CA), delivered 2026-08-25: "Cycle stops halfway since the last update. ..."',
    '- T-102 Daniel Reyes (US), delivered 2026-09-12: "Unit pauses mid-cycle and the light blinks amber."',
    '- T-103 Priya Nair (CA), delivered 2026-09-20: "Stops after about an hour. Worked fine before the update."',
    "",
    "Not reported on other firmware: 2.4.0 (3 open tickets), 2.3.0 (4 open tickets)",
    "",
    "Question: [write your question here]"
  ].join("\n");
  assert.equal(patterns.escalationText(result.symptomGroups[0]), expected);
});

test("the same customer twice counts once", () => {
  const twice = open.filter((t) => t.ticket_id === "T-102").concat([Object.assign({}, open[1], { ticket_id: "T-999" })]);
  assert.equal(patterns.findPatterns(twice, config).symptomGroups.length, 0);
});
