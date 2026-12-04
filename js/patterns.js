// Extra feature: groups of related open tickets (same symptom, same customer),
// plus a plain-text escalation draft for each symptom group.
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;
  const dates = isNode ? require("./dates.js") : root.MQ.dates;

  const ISSUE_PREVIEW_CHARS = 60;

  function customerKey(ticket) {
    return ticket.customer.trim().toLowerCase();
  }

  function byTicketId(a, b) {
    return a.ticket_id.localeCompare(b.ticket_id, undefined, { numeric: true });
  }

  // Newest version first: "2.4.1" before "2.4.0" before "2.3.0".
  function compareVersionsDesc(a, b) {
    const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const diff = (pb[i] || 0) - (pa[i] || 0);
      if (diff) return diff;
    }
    return 0;
  }

  function unique(list) {
    return list.filter((x, i) => x && list.indexOf(x) === i);
  }

  // { "2.4.1": 3, ... } sorted newest first -> [{ version, count }]
  function countByFirmware(tickets) {
    const counts = {};
    tickets.forEach((t) => { counts[t.firmware] = (counts[t.firmware] || 0) + 1; });
    return Object.keys(counts).sort(compareVersionsDesc).map((version) => ({ version, count: counts[version] }));
  }

  function buildSymptomGroup(symptom, matching, openTickets) {
    const firmware = countByFirmware(matching);
    const versions = firmware.map((f) => f.version);
    const delivered = matching.map((t) => dates.parseDate(t.delivered)).sort((a, b) => a - b);
    return {
      id: symptom.id,
      label: symptom.label,
      tickets: matching,
      customerCount: unique(matching.map(customerKey)).length,
      firmware: firmware,
      versions: versions,
      countries: unique(matching.map((t) => t.country)).sort(),
      deliveredFrom: delivered[0],
      deliveredTo: delivered[delivered.length - 1],
      // Open tickets on other firmware versions; none of them report this symptom.
      otherFirmware: countByFirmware(openTickets.filter((t) => !versions.includes(t.firmware)))
    };
  }

  // A symptom is a pattern when at least PATTERN_MIN_CUSTOMERS different customers report it.
  function findSymptomGroups(openTickets, config) {
    const groups = [];
    config.SYMPTOMS.forEach((symptom) => {
      const matching = openTickets.filter((t) => symptom.pattern.test(t.issue)).sort(byTicketId);
      const group = buildSymptomGroup(symptom, matching, openTickets);
      if (group.customerCount >= config.PATTERN_MIN_CUSTOMERS) groups.push(group);
    });
    return groups;
  }

  // Customers with more than one open ticket.
  function findSameCustomers(openTickets) {
    const byCustomer = {};
    openTickets.forEach((t) => {
      const key = customerKey(t);
      (byCustomer[key] = byCustomer[key] || []).push(t);
    });
    return Object.keys(byCustomer)
      .filter((key) => byCustomer[key].length > 1)
      .map((key) => {
        const tickets = byCustomer[key].sort(byTicketId);
        return { customer: tickets[0].customer, tickets };
      });
  }

  function findPatterns(openTickets, config) {
    return {
      symptomGroups: findSymptomGroups(openTickets, config),
      sameCustomers: findSameCustomers(openTickets)
    };
  }

  // "all on 2.4.1" or "2.4.1 (1), 2.4.0 (1)"
  function firmwareSummary(group) {
    if (group.firmware.length === 1) return "all on " + group.firmware[0].version;
    return group.firmware.map((f) => f.version + " (" + f.count + ")").join(", ");
  }

  function otherFirmwareSummary(group) {
    if (group.otherFirmware.length === 0) return "none";
    return group.otherFirmware
      .map((f) => f.version + " (" + f.count + " open ticket" + (f.count === 1 ? "" : "s") + ")")
      .join(", ");
  }

  // Long issues are cut at the last sentence end that fits, so the draft stays readable.
  function shortIssue(text) {
    if (text.length <= ISSUE_PREVIEW_CHARS) return text;
    const head = text.slice(0, ISSUE_PREVIEW_CHARS);
    const sentenceEnd = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
    const cut = sentenceEnd > 0 ? sentenceEnd + 1 : head.lastIndexOf(" ");
    return text.slice(0, cut > 0 ? cut : ISSUE_PREVIEW_CHARS) + " ...";
  }

  function escalationText(group) {
    const lines = [
      "Firmware " + group.versions.join(", ") + ": " + group.customerCount + " customers report \"" + group.label + "\"",
      "",
      "Tickets:"
    ];
    group.tickets.forEach((t) => {
      const country = t.country ? " (" + t.country + ")" : "";
      lines.push("- " + t.ticket_id + " " + t.customer + country + ", delivered " + t.delivered + ": \"" + shortIssue(t.issue) + "\"");
    });
    lines.push("", "Not reported on other firmware: " + otherFirmwareSummary(group), "", "Question: [write your question here]");
    return lines.join("\n");
  }

  const api = { findPatterns, firmwareSummary, otherFirmwareSummary, escalationText, shortIssue, customerKey };
  if (isNode) module.exports = api;
  else (root.MQ = root.MQ || {}).patterns = api;
})(this);
