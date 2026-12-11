// Priority logic: tickets + today + config -> ranked queue with reasons.
// Pure functions only: no DOM, no globals, no real clock.
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;
  const dates = isNode ? require("./dates.js") : root.MQ.dates;

  const TIER_NAMES = { 1: "Deadline", 2: "Reply overdue", 3: "Stalled", 4: "Reply due today", 5: "Waiting on others", 6: "Nothing due now" };
  const WAITING_ON_PARTNER = ["waiting on us", "waiting on warehouse", "waiting on engineering"];

  // ---------- Effective ticket: CSV row + the user's saved changes ----------

  function effectiveTickets(rows, changes) {
    return rows.map((row) => {
      const change = (changes || {})[row.ticket_id] || {};
      return Object.assign({}, row, {
        status: change.status || row.status,
        last_reply_from: change.lastReplyFrom || row.last_reply_from,
        last_reply_date: change.lastReplyDate || row.last_reply_date,
        userNotes: change.notes || []
      });
    });
  }

  // ---------- Small helpers ----------

  function plural(n, word) {
    return n + " " + word + (Math.abs(n) === 1 ? "" : "s");
  }

  function customerKey(ticket) {
    return ticket.customer.trim().toLowerCase();
  }

  function userNotesText(ticket) {
    return ticket.userNotes.map((n) => n.text).join("\n");
  }

  function notesText(ticket) {
    return (ticket.notes || "") + "\n" + userNotesText(ticket);
  }

  function issueAndNotes(ticket) {
    return ticket.issue + "\n" + notesText(ticket);
  }

  function reason(code, tier, short, text, nextStep, extra) {
    return Object.assign({ code, tier, short, text, nextStep: nextStep || "" }, extra || {});
  }

  // ---------- One function per reason ----------

  // House rule 3: a carrier damage claim must be filed within 14 days of delivery.
  // Only shipping damage counts: a part that cracks after months of use is a warranty case.
  function claimDeadline(t, today, config) {
    const k = config.KEYWORDS;
    const written = issueAndNotes(t);
    if (!k.damage.test(written) || !k.shipping.test(written)) return null;
    if (k.claimFiled.test(notesText(t))) return null;
    const deadline = dates.parseDate(t.delivered) + config.CLAIM_WINDOW_DAYS;
    const left = deadline - today;
    if (left > config.DEADLINE_WARNING_DAYS) return null;
    const when = dates.formatShort(deadline);
    let text = "Carrier claim must be filed by " + when + " (" + plural(left, "day") + " left)";
    if (left === 0) text = "Carrier claim due today";
    if (left < 0) text = "Claim deadline missed on " + when + ". Tell the manager.";
    return reason("CLAIM_DEADLINE", 1, "Claim deadline", text, "File the carrier claim with the customer's photos.", { daysLeft: left, date: deadline });
  }

  // The issue asks for a refund, unless the customer says they do not want one.
  function asksForRefund(t, config) {
    return config.KEYWORDS.refund.test(t.issue) && !config.KEYWORDS.noRefund.test(t.issue);
  }

  // House rule 2: refunds only within 30 days of delivery. The date the customer asked (opened) decides.
  function refundWindowEnd(t, config) {
    return dates.parseDate(t.delivered) + config.REFUND_WINDOW_DAYS;
  }

  // House rule 2: an open refund request inside the window must get the return started before it closes.
  function refundWindowClosing(t, today, config) {
    if (!asksForRefund(t, config)) return null;
    if (t.status === "waiting on warehouse") return null;
    const end = refundWindowEnd(t, config);
    const left = end - today;
    if (dates.parseDate(t.opened) > end || left < 0 || left > config.DEADLINE_WARNING_DAYS) return null;
    const text = "Refund window closes " + dates.formatShort(end) + " (" + (left === 0 ? "today" : plural(left, "day") + " left") + ")";
    return reason("REFUND_WINDOW_CLOSING", 1, "Refund window closing", text,
      "Send the return label now so the return is under way before the window closes.", { daysLeft: left, date: end });
  }

  // House rule 2: after the window, warranty covers repair or replacement; only a manager can approve a refund.
  function pastRefundWindow(t, today, config) {
    if (!asksForRefund(t, config)) return null;
    const end = refundWindowEnd(t, config);
    if (dates.parseDate(t.opened) <= end) return null;
    const text = "Refund asked for after the " + config.REFUND_WINDOW_DAYS + "-day window (ended " + dates.formatShort(end) +
      "). Warranty covers repair or replacement. Only a manager can approve a refund.";
    return reason("PAST_REFUND_WINDOW", null, "Past refund window", text, "", { tone: "red", date: end });
  }

  // House rule 4: a refund is paid only after the warehouse confirms the returned unit arrived.
  function refundOnHold(t, today, config) {
    if (!asksForRefund(t, config)) return null;
    if (t.status !== "waiting on warehouse" && !config.KEYWORDS.refundOnHold.test(notesText(t))) return null;
    return reason("REFUND_ON_HOLD", 5, "Refund on hold", "Refund on hold until the warehouse confirms the unit arrived (rule 4)",
      "Ask the warehouse to confirm receipt.");
  }

  // House rule 1: every customer gets a reply within 1 business day of their latest message.
  // The latest message decides, whatever the status: "waiting on customer" must not hide a customer's reply.
  // Only closing stops the clock, and closed tickets never reach the rules (see analyze).
  function replyStatus(t, today, config) {
    if (t.last_reply_from !== "customer") return null;
    const last = dates.parseDate(t.last_reply_date);
    const due = dates.addBusinessDays(last, config.REPLY_SLA_BUSINESS_DAYS, config.HOLIDAYS);
    if (today > due) {
      const text = "Customer has waited " + plural(today - last, "day") + ". Reply was due " + dates.formatShort(due) + ".";
      return reason("REPLY_OVERDUE", 2, "Reply overdue", text, "Reply now.");
    }
    if (today === due) return reason("REPLY_DUE_TODAY", 4, "Reply due today", "Reply due today", "Reply today.");
    return reason("REPLY_DUE_LATER", 6, "Reply due later", "Reply due " + dates.formatShort(due), "");
  }

  // House rule 1 in spirit: while we or a partner hold the ticket, the customer still hears from us regularly.
  function stalled(t, today, config) {
    if (!WAITING_ON_PARTNER.includes(t.status) || t.last_reply_from !== "us") return null;
    const days = today - dates.parseDate(t.last_reply_date);
    if (days < config.STALE_UPDATE_DAYS) return null;
    return reason("STALLED", 3, "Stalled", "No update sent to the customer for " + plural(days, "day"),
      "Send a status update, even if nothing has changed.");
  }

  // A date we promised has passed. The year is taken from the date the ticket was opened.
  function promisePassed(t, today, config) {
    const match = config.KEYWORDS.promise.exec(issueAndNotes(t));
    if (!match) return null;
    const year = dates.utcParts(dates.parseDate(t.opened)).y;
    const promised = dates.fromYmd(year, dates.monthNumber(match[1]), Number(match[2]));
    if (!(promised < today)) return null;
    return reason("PROMISE_PASSED", 3, "Promise passed", "We promised " + dates.formatShort(promised) + ". That date has passed.",
      "Tell the customer where things stand and give a new date.", { date: promised });
  }

  function repeatContact(t, today, config) {
    if (!config.KEYWORDS.repeat.test(issueAndNotes(t))) return null;
    return reason("REPEAT_CONTACT", null, "Repeat contact", "Customer has written in more than once", "");
  }

  function sameCustomer(t, openTickets) {
    const others = openTickets.filter((o) => o.ticket_id !== t.ticket_id && customerKey(o) === customerKey(t));
    if (others.length === 0) return null;
    return reason("SAME_CUSTOMER", null, "Same customer", "Same customer as " + others.map((o) => o.ticket_id).join(", "), "");
  }

  function patternReasons(t, patternGroups) {
    return (patternGroups || [])
      .filter((g) => g.tickets.some((p) => p.ticket_id === t.ticket_id))
      .map((g) => reason("PATTERN", null, "Pattern",
        "Part of a pattern: " + g.customerCount + " customers on " + g.versions.join(", ") + " report \"" + g.label + "\"", ""));
  }

  const TICKET_RULES = [claimDeadline, refundWindowClosing, replyStatus, stalled, promisePassed, refundOnHold, pastRefundWindow, repeatContact];

  function reasonsFor(t, today, config, openTickets, patternGroups) {
    const reasons = TICKET_RULES.map((rule) => rule(t, today, config))
      .concat([sameCustomer(t, openTickets)], patternReasons(t, patternGroups))
      .filter(Boolean);
    if (!reasons.some((r) => r.tier !== null)) {
      reasons.push(reason("NOTHING_DUE", 6, "Nothing due", "Nothing due from us right now", ""));
    }
    return reasons;
  }

  // ---------- Sorting ----------

  // Higher weight sorts first among otherwise equal tickets: faults and returns before requests before sales.
  function issueWeight(t, config) {
    const k = config.KEYWORDS;
    if (k.sales.test(t.issue)) return 1;
    if (k.request.test(t.issue)) return 2;
    if (config.SYMPTOMS.some((s) => s.pattern.test(t.issue)) || k.faultOrReturn.test(t.issue)) return 3;
    return 2;
  }

  function compareItems(a, b) {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.tier === 1 && a.daysLeft !== b.daysLeft) return a.daysLeft - b.daysLeft;
    if ((a.tier === 2 || a.tier === 3) && a.daysWaited !== b.daysWaited) return b.daysWaited - a.daysWaited;
    if (a.weight !== b.weight) return b.weight - a.weight;
    if (a.ticket.last_reply_date !== b.ticket.last_reply_date) return a.ticket.last_reply_date < b.ticket.last_reply_date ? -1 : 1;
    return a.ticket.ticket_id.localeCompare(b.ticket.ticket_id, undefined, { numeric: true });
  }

  // Tickets from the same customer are shown together, at the position of their highest-ranked ticket.
  function groupByCustomer(sorted) {
    const result = [];
    const placed = {};
    sorted.forEach((item) => {
      const key = customerKey(item.ticket);
      if (placed[key]) return;
      placed[key] = true;
      sorted.forEach((other) => { if (customerKey(other.ticket) === key) result.push(other); });
    });
    return result;
  }

  // ---------- Main entry ----------

  // tickets: effective tickets. today: "YYYY-MM-DD". patternGroups: from patterns.findPatterns (optional).
  function analyze(tickets, todayText, config, patternGroups) {
    const today = dates.parseDate(todayText);
    const open = tickets.filter((t) => t.status !== "closed");
    const closed = tickets.filter((t) => t.status === "closed");

    const items = open.map((t) => {
      const reasons = reasonsFor(t, today, config, open, patternGroups);
      const tiers = reasons.filter((r) => r.tier !== null).map((r) => r.tier);
      const deadlines = reasons.filter((r) => r.daysLeft !== undefined).map((r) => r.daysLeft);
      return {
        ticket: t,
        reasons: reasons,
        tier: Math.min.apply(null, tiers),
        daysLeft: deadlines.length ? Math.min.apply(null, deadlines) : null,
        daysWaited: today - dates.parseDate(t.last_reply_date),
        weight: issueWeight(t, config)
      };
    });

    const queue = groupByCustomer(items.sort(compareItems));
    queue.forEach((item, i) => { item.rank = i + 1; });

    const has = (code) => queue.filter((item) => item.reasons.some((r) => r.code === code)).length;
    const counts = {
      deadline: queue.filter((item) => item.tier === 1).length,
      overdue: has("REPLY_OVERDUE"),
      dueToday: has("REPLY_DUE_TODAY"),
      stalled: has("STALLED"),
      open: queue.length
    };

    return { queue, closed, counts };
  }

  const api = { analyze, effectiveTickets, issueWeight, TIER_NAMES };
  if (isNode) module.exports = api;
  else (root.MQ = root.MQ || {}).rules = api;
})(this);
