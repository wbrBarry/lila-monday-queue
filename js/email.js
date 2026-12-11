// "Draft email": writes a reply to the customer from the reasons of all their open tickets,
// and builds an Outlook.com compose link for it. Pure functions only: no DOM, no globals, no real clock.
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;
  const dates = isNode ? require("./dates.js") : root.MQ.dates;

  const OUTLOOK_COMPOSE = "https://outlook.live.com/mail/0/deeplink/compose";
  const GENERIC = "Thanks for getting in touch. I'm looking into this and will get back to you shortly.";

  // ---------- Small helpers ----------

  // "Maya Okafor" -> "Maya"; "Smith, John" -> "John"; "王小明" -> "王小明"
  function firstName(customer) {
    const name = customer.trim();
    if (name.includes(",")) return name.split(",")[1].trim().split(/\s+/)[0] || name;
    return name.split(/\s+/)[0];
  }

  // ["A"] -> "A"; ["A", "B"] -> "A and B"; ["A", "B", "C"] -> "A, B and C"
  function listText(list) {
    return list.length < 2 ? list.join("") : list.slice(0, -1).join(", ") + " and " + list[list.length - 1];
  }

  // The first reason with this code across the customer's tickets (items are in ticket_id order).
  function findReason(items, code) {
    for (const item of items) {
      const found = item.reasons.find((r) => r.code === code);
      if (found) return found;
    }
    return null;
  }

  function anyIssue(items, pattern) {
    return items.some((item) => pattern.test(item.ticket.issue));
  }

  function byTicketId(a, b) {
    return a.ticket.ticket_id.localeCompare(b.ticket.ticket_id, undefined, { numeric: true });
  }

  // ---------- Customer paragraphs ----------
  // Each runs once over all the customer's tickets, so every paragraph appears at most once.
  // Each returns a paragraph or null. Internal wording ("Tell the manager") never reaches the customer.

  // One apology covering a late reply and/or a customer who had to write again.
  function apology(items) {
    const late = Boolean(findReason(items, "REPLY_OVERDUE"));
    const repeat = Boolean(findReason(items, "REPEAT_CONTACT"));
    if (late && repeat) return "I'm sorry it has taken us this long to reply, and that you've had to write to us more than once about this.";
    if (late) return "I'm sorry it has taken us this long to reply.";
    if (repeat) return "I'm sorry you've had to write to us more than once about this.";
    return null;
  }

  function salesParagraph(items, config) {
    if (!anyIssue(items, config.KEYWORDS.sales)) return null;
    return "Thank you, it's great to hear you're enjoying it! I'll send you the details for ordering another unit.";
  }

  function requestParagraph(items, config) {
    if (!anyIssue(items, config.KEYWORDS.request)) return null;
    return "I'd be happy to help with this. I'll send you step-by-step instructions, and if a call would be easier, " +
      "just reply with a time that suits you.";
  }

  // One line per reported symptom, written in config.SYMPTOMS.
  function symptomParagraphs(items, config) {
    return config.SYMPTOMS.filter((s) => anyIssue(items, s.pattern)).map((s) => s.reply);
  }

  // House rule 3: carrier claim within 14 days of delivery. A missed deadline goes to the manager.
  function claimParagraph(items) {
    const r = findReason(items, "CLAIM_DEADLINE");
    if (!r) return null;
    if (r.daysLeft < 0) {
      return "I'm sorry your unit arrived damaged. I've passed your case to my manager, who will contact you about the next steps.";
    }
    return "I'm sorry your unit arrived damaged. Thank you for the photos. We're filing a claim with the carrier now " +
      "and will let you know as soon as we hear back.";
  }

  // House rules 2 and 4: inside the window, get the return started; the refund follows warehouse receipt.
  function refundWindowParagraph(items, config) {
    const r = findReason(items, "REFUND_WINDOW_CLOSING");
    if (!r) return null;
    return "You're within our " + config.REFUND_WINDOW_DAYS + "-day refund window. I'm sending you a return label, " +
      "so please ship the unit back by " + dates.formatShort(r.date) + ". Your refund is issued as soon as our warehouse " +
      "confirms the unit has arrived.";
  }

  // House rule 2: after the window, warranty repair or replacement only. Never promise a refund here.
  function pastWindowParagraph(items, config) {
    const r = findReason(items, "PAST_REFUND_WINDOW");
    if (!r) return null;
    return "Refunds are available for " + config.REFUND_WINDOW_DAYS + " days after delivery, and for your unit that window " +
      "ended on " + dates.formatShort(r.date) + ", so I can't offer a refund. Your warranty does cover a repair or a " +
      "replacement, and I'd be glad to arrange either one for you.";
  }

  // House rule 4: a refund is paid only after the warehouse confirms the returned unit arrived.
  function refundOnHoldParagraph(items) {
    if (!findReason(items, "REFUND_ON_HOLD")) return null;
    return "We're waiting for our warehouse to confirm that your returned unit has arrived. Your refund is issued as soon " +
      "as they do, and I've asked them to check.";
  }

  function promiseParagraph(items) {
    const r = findReason(items, "PROMISE_PASSED");
    if (!r) return null;
    return "We told you this would be done by " + dates.formatShort(r.date) + ", and it wasn't. I'm sorry. " +
      "Here is where things stand: [add the latest update and a new date].";
  }

  function stalledParagraph(items, config) {
    if (!findReason(items, "STALLED")) return null;
    // The promise paragraph already gives the update; only the follow-up commitment is added.
    const update = findReason(items, "PROMISE_PASSED") ? "" : "I wanted to give you an update: we're still working on this. ";
    return update + "I'll write again within " + config.STALE_UPDATE_DAYS + " days, even if nothing has changed.";
  }

  // Other customers are never named.
  function patternParagraph(items) {
    if (!findReason(items, "PATTERN")) return null;
    return "We've had similar reports from other customers, and I've passed the details to our engineering team " +
      "so they can find the cause.";
  }

  // One reply answers all of the customer's open tickets.
  function coversParagraph(items) {
    if (items.length < 2) return null;
    const ids = listText(items.map((item) => item.ticket.ticket_id));
    return "This reply covers " + (items.length === 2 ? "both" : "all") + " of your open requests (" + ids + ").";
  }

  // What the customer asked about first, then the house-rule answers.
  const ANSWERS = [salesParagraph, requestParagraph, symptomParagraphs, claimParagraph, refundWindowParagraph,
    pastWindowParagraph, refundOnHoldParagraph, promiseParagraph, stalledParagraph, patternParagraph];

  // ---------- The whole email ----------

  // items: all open queue items of one customer (from rules.analyze) -> { subject, body }.
  // Items are sorted by ticket_id, so every ticket of the customer gives the same reply.
  function draftReply(items, config) {
    const sorted = items.slice().sort(byTicketId);
    const run = (list) => [].concat(...list.map((write) => write(sorted, config))).filter(Boolean);
    const answers = run(ANSWERS);
    const paragraphs = run([apology]).concat(answers.length ? answers : [GENERIC], run([coversParagraph]));
    const ids = sorted.map((item) => item.ticket.ticket_id);
    return {
      subject: "Your LILA support request" + (ids.length > 1 ? "s" : "") + " (" + ids.join(", ") + ")",
      body: ["Hi " + firstName(sorted[0].ticket.customer) + ","].concat(paragraphs, ["Best regards,\nLILA Support"]).join("\n\n")
    };
  }

  // Outlook.com compose page with To, Subject and Body filled in. The user presses Send there.
  function outlookComposeUrl(to, draft) {
    return OUTLOOK_COMPOSE +
      "?to=" + encodeURIComponent(to) +
      "&subject=" + encodeURIComponent(draft.subject) +
      "&body=" + encodeURIComponent(draft.body);
  }

  // A simple shape check, enough to catch an empty or half-typed address.
  function isEmailAddress(text) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(text || "").trim());
  }

  // The note saved on each ticket once the email is marked as sent.
  // The body is left out on purpose: the rules scan notes for keywords, and a combined reply
  // ("arrived damaged") saved on another ticket could add a reason to it.
  function sentNote(to, subject) {
    return "Email sent to " + String(to).trim() + ": \"" + subject + "\"";
  }

  const api = { draftReply, outlookComposeUrl, isEmailAddress, sentNote, firstName };
  if (isNode) module.exports = api;
  else (root.MQ = root.MQ || {}).email = api;
})(this);
