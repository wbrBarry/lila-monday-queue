// CSV parsing and validation for the ticket file.
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;
  const dates = isNode ? require("./dates.js") : root.MQ.dates;

  const REQUIRED = ["ticket_id", "opened", "customer", "delivered", "firmware", "issue", "status", "last_reply_from", "last_reply_date"];
  const DATE_COLUMNS = ["opened", "delivered", "last_reply_date"];
  // The rules compare these exactly, so "Closed" and "Customer" are stored lower-case.
  const LOWER_CASE_COLUMNS = ["status", "last_reply_from"];

  // Text -> array of rows (each an array of strings).
  // Handles quoted fields with commas or newlines, "" escapes, CRLF/LF, a leading BOM and blank lines.
  function parseCsv(text) {
    const src = String(text || "").replace(/^﻿/, "");
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (inQuotes) {
        if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else field += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(field); field = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && src[i + 1] === "\n") i++;
        row.push(field); field = "";
        rows.push(row); row = [];
      } else {
        field += ch;
      }
    }
    row.push(field);
    rows.push(row);

    // Drop blank lines (a single empty field).
    return rows.filter((r) => !(r.length === 1 && r[0].trim() === ""));
  }

  // Text -> { tickets, errors }. Reports every problem at once.
  // Row numbers count the header as row 1, like a spreadsheet.
  function loadTickets(text) {
    const rows = parseCsv(text);
    if (rows.length === 0) return { tickets: [], errors: ["The file is empty."] };

    const headers = rows[0].map((h) => h.trim().toLowerCase());
    const missing = REQUIRED.filter((col) => !headers.includes(col));
    if (missing.length) return { tickets: [], errors: missing.map((col) => "Missing column: " + col) };

    const errors = [];
    const tickets = [];
    const seenIds = {};

    rows.slice(1).forEach((cells, index) => {
      const rowNumber = index + 2;
      const ticket = {};
      headers.forEach((h, i) => { ticket[h] = (cells[i] || "").trim(); });
      LOWER_CASE_COLUMNS.forEach((col) => { ticket[col] = ticket[col].toLowerCase(); });
      const label = "Row " + rowNumber + " (" + (ticket.ticket_id || "no id") + ")";

      DATE_COLUMNS.forEach((col) => {
        if (dates.parseDate(ticket[col]) === null) {
          errors.push(label + ': "' + col + '" is not a valid date (' + ticket[col] + ")");
        }
      });
      if (!ticket.ticket_id) errors.push(label + ': "ticket_id" is empty');
      else if (seenIds[ticket.ticket_id]) errors.push(label + ": duplicate ticket_id " + ticket.ticket_id + " (first on row " + seenIds[ticket.ticket_id] + ")");
      else seenIds[ticket.ticket_id] = rowNumber;

      if (ticket.last_reply_from !== "customer" && ticket.last_reply_from !== "us") {
        errors.push(label + ': "last_reply_from" must be "customer" or "us" (' + ticket.last_reply_from + ")");
      }
      tickets.push(ticket);
    });

    return errors.length ? { tickets: [], errors } : { tickets, errors: [] };
  }

  const api = { parseCsv, loadTickets, REQUIRED };
  if (isNode) module.exports = api;
  else (root.MQ = root.MQ || {}).csv = api;
})(this);
