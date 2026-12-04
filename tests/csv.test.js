const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const csv = require("../js/csv.js");

const sampleText = fs.readFileSync(path.join(__dirname, "..", "tickets.csv"), "utf8");
const HEADER = "ticket_id,opened,customer,country,delivered,firmware,issue,status,last_reply_from,last_reply_date,notes";

test("parseCsv handles quotes, commas, escaped quotes, CRLF, BOM and blank trailing lines", () => {
  const text = '﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n\n';
  assert.deepEqual(csv.parseCsv(text), [["a", "b"], ["x, y", 'say "hi"']]);
});

test("parseCsv keeps newlines inside quoted fields", () => {
  assert.deepEqual(csv.parseCsv('a\n"line1\nline2"\n'), [["a"], ["line1\nline2"]]);
});

test("sample file loads 12 tickets with no errors", () => {
  const result = csv.loadTickets(sampleText);
  assert.deepEqual(result.errors, []);
  assert.equal(result.tickets.length, 12);
  assert.equal(result.tickets[0].ticket_id, "T-101");
  assert.equal(result.tickets[0].issue, "Cycle stops halfway since the last update. Third time writing in. Wants a full refund.");
  assert.equal(result.tickets[1].notes, "");
});

test("header names are trimmed and lower-cased", () => {
  const text = sampleText.replace("ticket_id,opened", " Ticket_ID , OPENED");
  assert.deepEqual(csv.loadTickets(text).errors, []);
});

test("status and last_reply_from are lower-cased, so 'Closed' and 'Customer' load", () => {
  const result = csv.loadTickets([HEADER, "T-1,2026-10-01,A,CA,2026-09-01,2.4.1,x,Closed,Customer,2026-10-01,"].join("\n"));
  assert.deepEqual(result.errors, []);
  assert.equal(result.tickets[0].status, "closed");
  assert.equal(result.tickets[0].last_reply_from, "customer");
});

test("missing required column is reported", () => {
  const text = sampleText.replace(",delivered,", ",shipped,");
  assert.deepEqual(csv.loadTickets(text).errors, ["Missing column: delivered"]);
});

test("bad date reports row number (header is row 1) and ticket id", () => {
  const text = sampleText.replace("T-105,2026-09-18,Grace Chen,CA,2026-09-01", "T-105,2026-09-18,Grace Chen,CA,2026-13-01");
  const result = csv.loadTickets(text);
  assert.deepEqual(result.errors, ['Row 6 (T-105): "delivered" is not a valid date (2026-13-01)']);
  assert.equal(result.tickets.length, 0);
});

test("all problems are reported at once", () => {
  const text = [
    HEADER,
    "T-1,2026-10-01,A,CA,2026-09-01,2.4.1,x,open,customer,2026-10-01,",
    "T-1,2026-10-01,B,CA,2026-09-01,2.4.1,x,open,them,2026-10-01,",
    "T-3,2026-10-99,C,CA,2026-09-01,2.4.1,x,open,us,2026-10-01,"
  ].join("\n");
  const errors = csv.loadTickets(text).errors;
  assert.equal(errors.length, 3);
  assert.match(errors[0], /^Row 3 \(T-1\): duplicate ticket_id/);
  assert.match(errors[1], /^Row 3 \(T-1\): "last_reply_from" must be "customer" or "us"/);
  assert.equal(errors[2], 'Row 4 (T-3): "opened" is not a valid date (2026-10-99)');
});
