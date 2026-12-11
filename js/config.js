// House-rule numbers, default "today" and keyword lists. Numbers and lists only, no logic.
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;

  const config = {
    DEFAULT_TODAY: "2026-10-05",
    REPLY_SLA_BUSINESS_DAYS: 1,  // house rule 1
    REFUND_WINDOW_DAYS: 30,      // house rule 2
    CLAIM_WINDOW_DAYS: 14,       // house rule 3
    DEADLINE_WARNING_DAYS: 7,    // a rule deadline this close counts as urgent
    STALE_UPDATE_DAYS: 5,        // waiting on us or a partner, no update sent to the customer for this many days
    PATTERN_MIN_CUSTOMERS: 2,    // patterns panel
    HOLIDAYS: [],                // "YYYY-MM-DD" dates that are not business days

    // Statuses always offered in the dropdown (plus any others found in the CSV).
    STATUSES: ["open", "waiting on us", "waiting on customer", "waiting on warehouse", "waiting on engineering", "closed"],

    KEYWORDS: {
      refund:       /refund|money back/i,                         // checked in issue only
      noRefund:     /\b(don['’]?t|do not|doesn['’]?t|does not) (want|need) (a )?refund\b/i,  // issue; cancels a refund match
      damage:       /crushed|cracked|damaged|carrier claim/i,     // issue + notes
      shipping:     /\barriv(ed|al)\b|in transit|\bdeliver(y|ed)\b|\bbox\b|\bshipp(ed|ing)\b|\bcarrier\b/i,  // issue + notes; damage needs one of these
      claimFiled:   /\bclaim (was |has been )?filed\b/i,          // CSV note + user notes; "claim not filed" does not match
      refundOnHold: /refund on hold|not confirmed receipt/i,      // notes
      repeat:       /third time|second time|follow(ing)?[ -]?up|nobody has answered|earlier tickets/i,
      promise:      /(?:promised|said you(?:['’]d| would)|told (?:me|us)) .*?\bby (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})/i,
      sales:        /\bloves?\b|second unit|order (a|another)|\bbuy\b/i,
      request:      /onboarding|\bcall\b|how (do|to)/i,
      faultOrReturn:/refund|money back|return|replacement|crushed|cracked|damaged/i
    },

    // Firmware symptoms only. Shipping damage is not listed: the claim deadline covers it.
    // reply: the customer-facing line "Draft email" uses for a ticket with this symptom.
    SYMPTOMS: [
      { id: "cycle-stops",     label: "Cycle stops or pauses mid-run", pattern: /\bstops?\b|\bstopp(ed|ing)\b|\bpaus(e|es|ed|ing)\b|mid-cycle|halfway/i,
        reply: "I'm sorry your unit is stopping partway through its cycle. We're looking into the cause now and will update you as soon as we know more." },
      { id: "amber-light",     label: "Amber light blinking",          pattern: /\bamber\b/i,
        reply: "Thanks for telling us about the amber light. If the unit is still running normally, it's safe to keep using it while we look into what the light means." },
      { id: "wifi-setup",      label: "Wi-Fi or setup problem",        pattern: /wi-?fi|cannot connect|can't connect/i,
        reply: "I'm sorry you're having trouble getting connected. I'll send you step-by-step Wi-Fi setup instructions, and if a call would be easier, just reply with a time that suits you." }
    ]
  };

  if (isNode) module.exports = config;
  else (root.MQ = root.MQ || {}).config = config;
})(this);
