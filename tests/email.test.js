// "Draft email": a customer-facing reply built from the reasons of all the customer's open tickets.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const config = require("../js/config.js");
const csv = require("../js/csv.js");
const rules = require("../js/rules.js");
const patterns = require("../js/patterns.js");
const email = require("../js/email.js");
const sample = require("../js/sample-data.js");

const sampleRows = csv.loadTickets(sample.text).tickets;
const fixtureRows = csv.loadTickets(fs.readFileSync(path.join(__dirname, "fixtures", "test_ticket.csv"), "utf8")).tickets;

// Same steps as app.js: effective tickets -> patterns on open tickets -> analyze.
function analyze(rows, changes, today) {
  const tickets = rules.effectiveTickets(rows, changes || {});
  const open = tickets.filter((t) => t.status !== "closed");
  return rules.analyze(tickets, today || "2026-10-05", config, patterns.findPatterns(open, config).symptomGroups);
}

const result = analyze(sampleRows);

// Same as app.js: the draft covers every open ticket of the clicked ticket's customer.
function draft(id, from) {
  const queue = (from || result).queue;
  const item = queue.find((q) => q.ticket.ticket_id === id);
  return email.draftReply(queue.filter((q) => patterns.customerKey(q.ticket) === patterns.customerKey(item.ticket)), config);
}

function body(id, from) {
  return draft(id, from).body;
}

function count(text, phrase) {
  return text.split(phrase).length - 1;
}

function codes(r, id) {
  return r.queue.find((q) => q.ticket.ticket_id === id).reasons.map((x) => x.code);
}

// ---------- Customer-facing ----------

test("subject is customer-facing and names the tickets", () => {
  assert.equal(draft("T-104").subject, "Your LILA support request (T-104)");
  assert.equal(draft("T-101").subject, "Your LILA support requests (T-101, T-109)");
});

test("every sample draft is only the customer reply: greeting, paragraphs, sign-off", () => {
  result.queue.forEach((item) => {
    const id = item.ticket.ticket_id;
    const parts = body(id).split("\n\n");
    assert.equal(parts[0], "Hi " + item.ticket.customer.split(" ")[0] + ",", id);
    assert.ok(parts.length >= 3, id);
    assert.equal(parts[parts.length - 1], "Best regards,\nLILA Support", id);
    ["Why it is here", "Next step", "tier", "Draft reply", "Tell the manager", "Only a manager"].forEach((internal) =>
      assert.ok(!body(id).includes(internal), id + " contains " + internal));
  });
});

// ---------- One reply per customer ----------

test("Maya: T-101 and T-109 give the same reply, built from both tickets", () => {
  assert.deepEqual(draft("T-101"), draft("T-109"));
  const text = body("T-101");
  assert.match(text, /sorry it has taken us this long to reply, and that you've had to write to us more than once/); // overdue is on T-109
  assert.ok(text.includes(config.SYMPTOMS[0].reply));                                                              // cycle stops is on T-101
  assert.match(text, /engineering team/);
  assert.match(text, /This reply covers both of your open requests \(T-101 and T-109\)\./);
});

test("Maya: each paragraph appears only once", () => {
  const text = body("T-101");
  assert.equal(count(text, "I can't offer a refund"), 1);
  assert.equal(count(text, "I'm sorry it has taken us"), 1);
  assert.equal(count(text, "engineering team"), 1);
  const parts = text.split("\n\n");
  assert.equal(new Set(parts).size, parts.length);
});

test("closing T-109 leaves a single-ticket reply for T-101", () => {
  const r = analyze(sampleRows, { "T-109": { status: "closed", notes: [] } });
  assert.equal(draft("T-101", r).subject, "Your LILA support request (T-101)");
  assert.doesNotMatch(body("T-101", r), /covers/);
  assert.doesNotMatch(body("T-101", r), /taken us this long/); // the overdue reply was T-109's
});

test("fixture: Leo Wagner's E-27 and E-28 (different capitals) give one reply", () => {
  const r = analyze(fixtureRows);
  assert.deepEqual(draft("E-27", r), draft("E-28", r));
  assert.equal(draft("E-27", r).subject, "Your LILA support requests (E-27, E-28)");
  assert.match(body("E-27", r), /^Hi Leo,/);
});

// ---------- Symptom lines from config ----------

test("every symptom in config has a customer-facing reply line", () => {
  config.SYMPTOMS.forEach((s) => assert.ok(typeof s.reply === "string" && s.reply.length > 20, s.id));
});

test("symptom lines: amber light runs normally, Wi-Fi offers setup help or a call, cycle stops", () => {
  assert.match(body("T-112"), /amber light\. If the unit is still running normally/);
  assert.match(body("T-106"), /step-by-step Wi-Fi setup instructions, and if a call would be easier/);
  assert.match(body("T-103"), /stopping partway through its cycle/);
  assert.ok(body("T-102").includes(config.SYMPTOMS[0].reply) && body("T-102").includes(config.SYMPTOMS[1].reply));
  result.queue.forEach((item) => assert.doesNotMatch(body(item.ticket.ticket_id), /isn't working as it should/));
});

// ---------- House-rule paragraphs ----------

test("T-104: apology for the late reply and the carrier claim (rule 3)", () => {
  assert.match(body("T-104"), /^Hi Tom,/);
  assert.match(body("T-104"), /sorry it has taken us this long to reply/);
  assert.match(body("T-104"), /filing a claim with the carrier/);
});

test("T-104 after the claim deadline: passed to the manager", () => {
  const later = analyze(sampleRows, {}, "2026-10-07");
  assert.match(body("T-104", later), /passed your case to my manager/);
});

test("T-108: return label and the refund window end date (rules 2 and 4)", () => {
  assert.match(body("T-108"), /return label/);
  assert.match(body("T-108"), /ship the unit back by Sat Oct 10/);
  assert.match(body("T-108"), /issued as soon as our warehouse confirms/);
});

test("Maya: past the refund window, warranty offered, no refund promised (rule 2)", () => {
  const text = body("T-109");
  assert.match(text, /ended on Thu Sep 24, so I can't offer a refund/);
  assert.match(text, /repair or a replacement/);
  assert.doesNotMatch(text, /refund (is|will be) (issued|approved)/i);
});

test("T-105: refund on hold until the warehouse confirms (rule 4), with a follow-up promise", () => {
  assert.match(body("T-105"), /waiting for our warehouse to confirm/);
  assert.match(body("T-105"), /write again within 5 days/);
});

test("T-110: the missed promise, with a placeholder for the new date", () => {
  assert.match(body("T-110"), /done by Sat Sep 26, and it wasn't/);
  assert.match(body("T-110"), /\[add the latest update and a new date\]/);
});

test("pattern tickets mention engineering but never other customers' names", () => {
  ["Maya", "Priya", "Sofia"].forEach((name) => assert.doesNotMatch(body("T-102"), new RegExp(name)));
});

test("T-111 sales and T-107 request get the matching paragraph", () => {
  assert.match(body("T-111"), /great to hear you're enjoying it/);
  assert.match(body("T-107"), /reply with a time that suits you/);
});

test("first names: 'Last, First', capitals and single-word names", () => {
  assert.equal(email.firstName("Smith, John"), "John");
  assert.equal(email.firstName("LEO WAGNER"), "LEO");
  assert.equal(email.firstName(" 王小明 "), "王小明");
});

test("fixture: every open ticket gets a draft; E-35 greets John", () => {
  const r = analyze(fixtureRows);
  assert.match(body("E-35", r), /^Hi John,/);
  r.queue.forEach((item) => assert.match(body(item.ticket.ticket_id, r), /Best regards,\nLILA Support$/, item.ticket.ticket_id));
});

// ---------- Address, link and logging ----------

test("no personal address in config; the To field starts blank", () => {
  assert.equal(config.DRAFT_EMAIL_TO, undefined);
  assert.match(email.outlookComposeUrl("", draft("T-104")), /\?to=&subject=Your%20LILA%20support%20request%20\(T-104\)&body=Hi%20Tom%2C/);
});

test("isEmailAddress accepts a plain address and rejects blank or half-typed ones", () => {
  assert.ok(email.isEmailAddress("a@b.co"));
  assert.ok(email.isEmailAddress("  maya.okafor@example.com "));
  ["", "maya", "a@b", "a b@c.d", "@b.co"].forEach((text) => assert.ok(!email.isEmailAddress(text), JSON.stringify(text)));
});

test("Outlook compose link encodes the address, subject and body", () => {
  const url = email.outlookComposeUrl("maya@example.com", { subject: "A & B", body: "Hi,\n\n50% off?" });
  assert.equal(url, "https://outlook.live.com/mail/0/deeplink/compose?to=maya%40example.com&subject=A%20%26%20B&body=Hi%2C%0A%0A50%25%20off%3F");
});

test("Mark as sent: the note and logged reply stop the reply clock and add no other reason", () => {
  const subject = draft("T-101").subject;
  const note = email.sentNote(" maya@example.com ", subject);
  assert.equal(note, "Email sent to maya@example.com: \"Your LILA support requests (T-101, T-109)\"");

  const logged = { notes: [{ text: note, at: "2026-10-05 10:00" }], lastReplyFrom: "us", lastReplyDate: "2026-10-05" };
  const after = analyze(sampleRows, { "T-101": logged, "T-109": logged });
  ["T-101", "T-109"].forEach((id) => {
    const before = codes(result, id).filter((c) => !/^REPLY_/.test(c));
    const now = codes(after, id);
    assert.ok(!now.some((c) => /^REPLY_/.test(c)), id + " still has a reply reason");
    now.forEach((c) => assert.ok(before.includes(c) || c === "NOTHING_DUE", id + " gained " + c));
  });
});
