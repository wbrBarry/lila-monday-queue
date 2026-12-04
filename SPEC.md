# SPEC: LILA Monday Queue

## 1. What we are building

A small web page that a support person opens on Monday morning to run the LILA support queue. It must:

1. Load the 12 sample tickets.
2. Show which tickets need attention first, and say why for every ticket. The house rules decide what matters.
3. Let the user change a ticket's status and add a note, and keep those changes after the page is refreshed.

Plus one extra feature: a **Patterns panel** (section 9).

Scenario: today is **Monday, 2026-10-05**. All customers and data are invented.

This is a take-home exercise with about 2 hours of build time. A rough tool that works beats a polished one that does not. Reviewers open it from a link, and in the interview they will ask for one small change while they watch. The code must be easy to read and easy to change.

## 2. House rules (source of truth)

1. Every customer gets a reply within 1 business day.
2. Refunds are available for 30 days after delivery. After that, the warranty covers repair or replacement, not a refund.
3. A carrier damage claim must be filed within 14 days of delivery.
4. A refund is paid only after the warehouse confirms the returned unit has arrived.

The support person cannot change these rules or make an exception. A manager can.

## 3. Technical constraints (must follow)

- Plain HTML, CSS and vanilla JavaScript. No framework, no build step, no npm packages.
- Classic `<script>` tags only. **Do not use `type="module"`, `import`/`export`, or `fetch()` for local files.** The page must work on GitHub Pages and also when `index.html` is opened by double-click (file://). Modules and fetch fail on file://.
- The sample data ships inside `js/sample-data.js` as a string, so nothing has to be fetched.
- Each browser file adds itself to one global object, `window.MQ`. Logic files also export for Node so the tests can load them:

```js
// js/rules.js
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;
  const dates = isNode ? require("./dates.js") : root.MQ.dates;

  function analyze(tickets, today, config) { /* ... */ }

  const api = { analyze };
  if (isNode) module.exports = api;
  else (root.MQ = root.MQ || {}).rules = api;
})(this);
```

- Logic functions are pure. They receive `today` and `config` as arguments and never read globals, the DOM or the real clock. Only `app.js` touches the DOM.
- Never put ticket data into `innerHTML`. An uploaded CSV could contain HTML. Use `textContent` and `createElement`.
- Saving uses `localStorage` only. Wrap every access in try/catch. If storage is unavailable, show a banner saying changes will not be saved.
- Tests use Node's built-in runner with no dependencies: `node --test tests/*.test.js` (Node 18+).
- Target current Chrome, Safari and Firefox on a laptop screen. A mobile layout is not required.

## 4. Files

```
index.html          page skeleton; loads scripts in this order:
                    config, dates, csv, rules, patterns, storage, sample-data, app
styles.css
js/config.js        house-rule numbers, default "today", keyword lists (numbers and lists only, no logic)
js/dates.js         date helpers (section 5)
js/csv.js           CSV parsing and validation
js/rules.js         priority logic: tickets + today + config -> ranked list with reasons
js/patterns.js      extra feature: groups of related tickets
js/storage.js       saved changes in localStorage
js/sample-data.js   the 12 sample tickets as a CSV string (identical to tickets.csv)
js/app.js           wires everything together and renders the page
tickets.csv         the original sample file (also handy for testing upload)
tests/dates.test.js
tests/csv.test.js
tests/rules.test.js
tests/patterns.test.js
tests/edge-cases.test.js        checks rows of tests/fixtures/test_ticket.csv (37 edge-case tickets)
README.md
```

## 5. Dates: the part most likely to go wrong

- Dates are plain `YYYY-MM-DD` strings with no time zone. Convert them to a day number with `Date.UTC(y, m - 1, d) / 86400000` and do all date math on day numbers.
- Never use `new Date("2026-09-22")` for comparison or display. It parses as UTC midnight, which is the previous day in Vancouver.
- Never use the real clock in the rules. "Today" comes from the Today date picker.
- Business days are Monday to Friday. Dates listed in `config.HOLIDAYS` (empty by default) are also skipped.
- Display dates like `Tue Oct 6`, formatted by hand or with `timeZone: "UTC"`.
- Run the tests under two time zones to catch mistakes: `TZ=America/Vancouver` and `TZ=Asia/Shanghai`. Both must pass.

## 6. Data

| Column | Required | Meaning |
|---|---|---|
| `ticket_id` | yes | e.g. `T-101`; must be unique |
| `opened` | yes | date the ticket was opened |
| `customer` | yes | customer name; the same name means the same customer |
| `country` | no | `CA` or `US` |
| `delivered` | yes | date the unit was delivered |
| `firmware` | yes | e.g. `2.4.1` |
| `issue` | yes | free text from the customer |
| `status` | yes | `open`, `waiting on us`, `waiting on warehouse` in the sample |
| `last_reply_from` | yes | who wrote most recently: `customer` or `us` |
| `last_reply_date` | yes | date of that latest message |
| `notes` | no | internal note; may be empty |

Parsing: handle quoted fields that contain commas, `""` escapes, CRLF or LF line endings, a leading BOM and blank trailing lines. Trim and lower-case the header names. Lower-case the `status` and `last_reply_from` values too, so `Closed` and `Customer` work.

Validation: report all problems at once, and keep the previously loaded data when there is an error.
- Missing required column: `Missing column: delivered`
- Bad date: `Row 6 (T-105): "delivered" is not a valid date (2026-13-01)`. The header counts as row 1.
- Duplicate `ticket_id`
- `last_reply_from` is not `customer` or `us`

The status dropdown offers `open`, `waiting on us`, `waiting on customer`, `waiting on warehouse`, `waiting on engineering`, `closed`, plus any other status found in the loaded CSV.

## 7. Priority rules

### 7.1 Config

```js
MQ.config = {
  DEFAULT_TODAY: "2026-10-05",
  REPLY_SLA_BUSINESS_DAYS: 1,  // house rule 1
  REFUND_WINDOW_DAYS: 30,      // house rule 2
  CLAIM_WINDOW_DAYS: 14,       // house rule 3
  DEADLINE_WARNING_DAYS: 7,    // a rule deadline this close counts as urgent
  STALE_UPDATE_DAYS: 5,        // waiting on us or a partner, no update sent to the customer for this many days
  PATTERN_MIN_CUSTOMERS: 2,    // section 9
  HOLIDAYS: [],                // "YYYY-MM-DD" dates that are not business days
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
  SYMPTOMS: [   // section 9; firmware symptoms only, shipping damage is covered by the claim deadline
    { id: "cycle-stops",     label: "Cycle stops or pauses mid-run", pattern: /\bstops?\b|\bstopp(ed|ing)\b|\bpaus(e|es|ed|ing)\b|mid-cycle|halfway/i },
    { id: "amber-light",     label: "Amber light blinking",          pattern: /\bamber\b/i },
    { id: "wifi-setup",      label: "Wi-Fi or setup problem",        pattern: /wi-?fi|cannot connect|can't connect/i }
  ]
};
```

### 7.2 Effective ticket

The rules run on the **effective ticket**: the CSV row with the user's saved changes applied (status, latest-message override from "Log reply sent", user notes). Closed tickets leave the queue and appear in a collapsed Closed section.

### 7.3 Reasons and tiers

Each ticket gets a list of reasons. Some reasons set a tier, others are information only. **A ticket's tier is the lowest tier number among its reasons.** Every ticket shows at least one reason.

Tiers: **1 Deadline**, **2 Reply overdue**, **3 Stalled**, **4 Reply due today**, **5 Waiting on others**, **6 Nothing due now**.

| Code | Fires when | Tier | Example label / next step |
|---|---|---|---|
| `CLAIM_DEADLINE` | issue or notes match `damage` and also `shipping` (damage after months of use is a warranty case), and neither the CSV note nor a user note matches `claimFiled`. Deadline = delivered + 14 days. Fires when deadline − today ≤ 7, including today and missed. | 1 | "Carrier claim must be filed by Tue Oct 6 (1 day left)". On the day: "Carrier claim due today". After: "Claim deadline missed on Tue Oct 6. Tell the manager." Next step: "File the carrier claim with the customer's photos." |
| `REFUND_WINDOW_CLOSING` | issue matches `refund`; opened ≤ window end; today ≤ window end; window end − today ≤ 7; status is not `waiting on warehouse`. Window end = delivered + 30 days. | 1 | "Refund window closes Sat Oct 10 (5 days left)". Next step: "Send the return label now so the return is under way before the window closes." |
| `PAST_REFUND_WINDOW` | issue matches `refund` and opened > window end | info (red) | "Refund asked for after the 30-day window (ended Thu Sep 24). Warranty covers repair or replacement. Only a manager can approve a refund." |
| `REFUND_ON_HOLD` | issue matches `refund`, and status is `waiting on warehouse` or notes match `refundOnHold` | 5 | "Refund on hold until the warehouse confirms the unit arrived (rule 4)". Next step: "Ask the warehouse to confirm receipt." |
| `REPLY_OVERDUE` | latest message is from the customer (any status; closed tickets have left the queue), and today > reply due. Reply due = last_reply_date + `REPLY_SLA_BUSINESS_DAYS` business days. | 2 | "Customer has waited 11 days. Reply was due Fri Sep 25." Next step: "Reply now." |
| `REPLY_DUE_TODAY` | same conditions, today = reply due | 4 | "Reply due today" |
| `REPLY_DUE_LATER` | same conditions, today < reply due | 6 | "Reply due Tue Oct 6" |
| `STALLED` | status is `waiting on us`, `waiting on warehouse` or `waiting on engineering`; latest message is from us; days since it ≥ `STALE_UPDATE_DAYS` | 3 | "No update sent to the customer for 9 days". Next step: "Send a status update, even if nothing has changed." |
| `PROMISE_PASSED` | issue or notes match `promise` and that date (year taken from `opened`) is before today | 3 | "We promised Sat Sep 26. That date has passed." |
| `REPEAT_CONTACT` | issue or notes match `repeat` | info | "Customer has written in more than once" |
| `SAME_CUSTOMER` | another open ticket has the same customer name (case-insensitive, trimmed) | info | "Same customer as T-109" |
| `PATTERN` | the ticket belongs to a pattern in section 9 | info | "Part of a pattern: 3 customers on 2.4.1 report the cycle stopping" |
| `NOTHING_DUE` | no other reason sets a tier | 6 | "Nothing due from us right now" |

"Issue matches `refund`" means it matches `refund` and not `noRefund` ("I don't want a refund" is not a refund request).

### 7.4 Sort order

1. Tier, ascending.
2. Inside tier 1: days left, ascending. Inside tiers 2 and 3: days waited (or days since our last update), descending.
3. Issue type weight, descending. Check in this order: `sales` = 1; `request` = 2; any `SYMPTOMS` match or `faultOrReturn` = 3; anything else = 2.
4. `last_reply_date`, ascending.
5. `ticket_id`, ascending.

Then group by customer: tickets from the same customer are shown together, at the position of that customer's highest-ranked ticket.

## 8. Expected results with the sample data (hand-checked)

Today = 2026-10-05, default config.

| # | Ticket | Tier | Reasons that must appear |
|---|---|---|---|
| 1 | T-104 Tom Lindqvist | 1 | CLAIM_DEADLINE (2026-10-06, 1 day left); REPLY_OVERDUE (due 2026-09-25, waited 11 days) |
| 2 | T-108 Andre Baptiste | 1 | REFUND_WINDOW_CLOSING (2026-10-10, 5 days left); REPLY_OVERDUE (due 2026-09-30, waited 6 days) |
| 3 | T-109 Maya Okafor | 2 | REPLY_OVERDUE (due 2026-10-01, waited 5 days); PAST_REFUND_WINDOW (ended 2026-09-24); REPEAT_CONTACT; SAME_CUSTOMER (T-101) |
| 4 | T-101 Maya Okafor | 4, placed here by grouping | REPLY_DUE_TODAY; PAST_REFUND_WINDOW (ended 2026-09-24); REPEAT_CONTACT; SAME_CUSTOMER (T-109); PATTERN (cycle stops) |
| 5 | T-102 Daniel Reyes | 2 | REPLY_OVERDUE (due 2026-10-02, waited 4 days); PATTERN (cycle stops, amber light) |
| 6 | T-112 Sofia Marino | 2 | REPLY_OVERDUE (due 2026-10-02, waited 4 days); PATTERN (amber light) |
| 7 | T-110 Hannah Brooks | 3 | STALLED (9 days); PROMISE_PASSED (2026-09-26) |
| 8 | T-105 Grace Chen | 3 | STALLED (8 days); REFUND_ON_HOLD |
| 9 | T-103 Priya Nair | 4 | REPLY_DUE_TODAY; PATTERN (cycle stops) |
| 10 | T-106 Samir Haddad | 4 | REPLY_DUE_TODAY |
| 11 | T-107 Lena Fischer | 4 | REPLY_DUE_TODAY |
| 12 | T-111 Oliver Grant | 4 | REPLY_DUE_TODAY |

Tie-breaks: T-102 comes before T-112 by ticket_id (same tier, days waited, weight and reply date). T-103 and T-106 come before T-107 by weight (3 vs 2), and T-103 comes before T-106 by its earlier last reply. T-111 is last by weight (1).

Summary counts: Deadline soon 2 · Reply overdue 5 · Reply due today 5 · Stalled 2 · Open 12.

More checks for the tests:
- `REPLY_SLA_BUSINESS_DAYS = 2`: T-102 and T-112 become "Reply due today". T-109 is still overdue (due 2026-10-02). T-101, T-103, T-106, T-107 and T-111 show "Reply due Tue Oct 6".
- Today = 2026-10-06: T-104 shows "Carrier claim due today". Today = 2026-10-07: T-104 shows "missed on Tue Oct 6" and is still ranked 1.
- A user note "claim filed" on T-104 removes CLAIM_DEADLINE.
- "Log reply sent" on T-102 (today 2026-10-05) removes REPLY_OVERDUE. T-102 then shows NOTHING_DUE plus its PATTERN info.
- Status `closed` on any ticket removes it from the queue, the counts and the patterns.
- Date helpers: next business day after Thu 10-01 is Fri 10-02; after Fri 10-02, Sat 10-03 or Sun 10-04 it is Mon 10-05. Days from 2026-08-25 to 2026-09-24 = 30.
- `js/sample-data.js` contains exactly the text of `tickets.csv` (compare with line endings normalised).

**If the code disagrees with this section, do not edit the test. Say which rule produces the difference and ask.**

## 9. Extra feature: Patterns panel

A panel above the queue that shows what open tickets have in common.

- **Symptom groups.** For each entry in `SYMPTOMS`, collect open tickets whose issue matches. Show the group when it has at least `PATTERN_MIN_CUSTOMERS` different customers. Show: the label, number of customers, ticket IDs (clicking one opens it), firmware breakdown ("all on 2.4.1" when there is a single version), countries, delivery date range, and how many open tickets on other firmware versions do not report it.
- **Same customer.** Customers with more than one open ticket.
- **Draft escalation.** Each symptom group has a button that opens a box of plain text with a Copy button. If the clipboard API fails, select the text in the textarea so the user can copy it by hand. Template:

```
Firmware 2.4.1: 3 customers report "Cycle stops or pauses mid-run"

Tickets:
- T-101 Maya Okafor (CA), delivered 2026-08-25: "Cycle stops halfway since the last update. ..."
- T-102 Daniel Reyes (US), delivered 2026-09-12: "Unit pauses mid-cycle and the light blinks amber."
- T-103 Priya Nair (CA), delivered 2026-09-20: "Stops after about an hour. Worked fine before the update."

Not reported on other firmware: 2.4.0 (3 open tickets), 2.3.0 (4 open tickets)

Question: [write your question here]
```

Expected with the sample data:
- Cycle stops or pauses mid-run: T-101, T-102, T-103. 3 customers, all on 2.4.1, CA and US, delivered Aug 25 to Sep 20.
- Amber light blinking: T-102 (2.4.1) and T-112 (2.4.0). 2 customers.
- Same customer: Maya Okafor, T-101 and T-109.
- Wi-Fi has one customer, so it is not shown. Shipping damage is not a symptom group; the claim deadline covers it.

## 10. Page layout

- **Header:** title "LILA Monday Queue"; a Today date input (default 2026-10-05) with "Reset to 2026-10-05"; Load CSV (file input, `.csv`); Restore sample data; Clear my changes (asks to confirm). A line showing the data source, e.g. "Sample data · 12 tickets" or the uploaded file name.
- **Summary line:** the counts from section 8.
- **Patterns panel** (section 9).
- **Queue table**, one row per ticket: rank, ticket ID, customer, issue (one line, full text on expand), status, tier badge, short reason labels, next step. Tier colours: 1 red, 2 orange, 3 amber, 4 blue, 5 grey, 6 light grey. Badges carry text too, not colour alone.
- **Detail panel** opens when a row is clicked: all CSV fields; every reason with full text and next step; status dropdown; a "Log reply sent today" button; notes (the CSV note marked "From CSV", user notes newest first with date and time); a textarea and Save button for a new note.
- **Closed section:** collapsed at the bottom; changing the status reopens a ticket.
- **Banner** for errors and warnings (upload problems, storage unavailable).

Changing the Today date re-ranks the queue straight away.

## 11. Saving changes

- Key `mq.v1.<datasetId>`, where datasetId is a short hash (for example FNV-1a) of the CSV text. Value: `{ [ticketId]: { status?, lastReplyFrom?, lastReplyDate?, notes: [{ text, at }] } }`. Changes are stored per dataset, so uploading another CSV that also has a T-101 never shows the old notes on the new ticket.
- Key `mq.v1.activeCsv` stores the text and file name of the last loaded CSV, so a refresh keeps an uploaded file loaded. When it is empty, the sample data is used.
- "Restore sample data" switches back to the sample. Changes made to it earlier are still there.
- "Log reply sent today" sets `lastReplyFrom = "us"` and `lastReplyDate` = the Today value.
- A note's `at` is the Today value plus the real local time (e.g. "Mon Oct 5, 14:32").
- The Today value is not saved. The page always opens on 2026-10-05.

## 12. README must include

- The live link (GitHub Pages).
- How to run locally: double-click `index.html`, or `python3 -m http.server` and open http://localhost:8000.
- How to run the tests.
- Where the rules live (`js/config.js` for numbers, `js/rules.js` for logic).
- The assumptions in section 13.

## 13. Assumptions

1. A reply is due by the end of the next business day after the customer's latest message (Monday to Friday; no holidays unless added to `HOLIDAYS`).
2. Refund window: the date the customer asked (`opened`) decides whether a refund is allowed. While an open refund request is still inside the window, the window end is treated as a deadline to get the return started.
3. The latest message decides whether a reply is due. If it is from the customer, a reply is due whatever the status, including `waiting on customer`. If it is from us, no reply is due. Only `closed` stops the reply clock.
4. The keyword rules are simple and visible. They can miss things, which is why every reason is shown for a person to judge.
5. Changes are saved in this browser only. A real version would use a shared database.

## 14. Out of scope

Backend, login, sending email, multiple users, mobile layout, editing ticket fields other than status, notes and "Log reply sent".

If time runs short, cut in this order: PROMISE_PASSED, "Clear my changes", the escalation draft text (keep the groups).

## 15. How to work on this (instructions for the AI)

1. Read this whole file. Propose a plan (files, main functions, order of work) and wait for approval before writing code.
2. Build in this order and run the tests after each step:
   1. `dates.js` + `csv.js` + their tests
   2. `rules.js` + tests against section 8
   3. queue table + Today picker
   4. status, notes, "Log reply sent", saving
   5. upload, validation, restore sample
   6. Patterns panel
   7. README; check the page by double-clicking `index.html` and on GitHub Pages, with a clean console
3. Do not change the expected values in the tests. If the code disagrees with section 8, explain which rule causes it and ask.
4. Keep functions short with plain names. Comment the reason for each rule and cite the house rule number.
5. No new dependencies, frameworks or build tools.
