# LILA Monday Queue

A small page for running the LILA support queue on Monday morning. It ranks the open tickets using the house rules, gives the reason for every ticket, lets you change a ticket's status and add notes (saved in this browser), drafts a reply email for each customer, and shows patterns across tickets.

**Live link:** https://wbrbarry.github.io/lila-monday-queue/

**Source:** https://github.com/wbrBarry/lila-monday-queue

## How to use

The page opens on the scenario date, Mon 2026-10-05, with the 12 sample tickets already ranked.

### Date
- **Today** starts at 2026-10-05. Pick another date to see deadlines move: on 2026-10-06, Tom's carrier claim becomes due today.
- **Reset to 2026-10-05** goes back. The date is not saved, so the page always opens on 2026-10-05.

### Data
- The built-in sample is the same as `tickets.csv`.
- **Load CSV** opens any file with the same columns. Column order and capital letters don't matter. Extra columns are ignored by the rules but shown in the ticket panel.
- If a file has problems, they are listed (by row where possible) and the current data stays loaded.
- An uploaded file stays loaded after a refresh. **Restore sample data** switches back.
- `tests/fixtures/test_ticket.csv` holds 37 edge-case tickets: boundary dates, messy capitals, Excel line endings, misleading wording. Its `test_case` column says what should happen for each ticket. Load it to try them.

### The queue
- Tickets are sorted by what needs attention first under the house rules: 1 Deadline, 2 Reply overdue, 3 Stalled, 4 Reply due today, 5 Waiting on others, 6 Nothing due now.
- Each row shows its reasons and the next step.
- Tickets from the same customer sit together, marked "↳ with T-109".
- The line above the queue counts deadlines, overdue replies, replies due today and stalled tickets.

### Working a ticket
Click a row to open its panel:
- **Status:** change it here. `closed` moves the ticket to the Closed section at the bottom.
- **Log reply sent today:** records that we replied, which stops the reply clock.
- **Notes:** add a note. It is saved with the date and time. A note that says "claim filed" clears a carrier-claim deadline.
- **Why it is here:** every reason in full, with its next step.
- **Draft email:** writes a reply to the customer from the ticket's reasons and the house rules. For example: an apology when the reply is late, the carrier claim, the refund window end date, warranty repair instead of a refund, or a line for each reported symptom.
  - **One reply per customer:** a customer with more than one open ticket gets one reply covering all of them (Maya: T-101 and T-109), with each paragraph only once.
  - **Sending:** type the customer's address in **To**, edit the text if you like, then press **Send via Outlook.com**. This opens Outlook.com in a new tab with the email filled in; press Send there (you need to be signed in).
  - **Logging:** back on the page, press **Mark as sent**. Every ticket the reply covered gets a note (`Email sent to <address>: "<subject>"`) and a logged reply, so the reply clock stops.
  - **Copy** puts the text on the clipboard instead.
  - Do the ticket's next step (file the claim, send the label) before sending. Closed tickets have no draft.

Changes are saved in this browser and survive a refresh. **Clear my changes** resets them for the data currently loaded.

### Extra feature: Patterns
The Patterns panel shows what open tickets have in common:
- **Shared symptoms:** a problem reported by two or more customers, with firmware versions and ticket links. **Details** adds countries, delivery dates and how many tickets on other firmware don't report it. In the sample, three customers on 2.4.1 report the cycle stopping mid-run.
- **Draft escalation:** writes a plain-text summary for the firmware team, ready to copy.
- **Same customer:** customers with more than one open ticket.

Why: a support person reads tickets one at a time. Seeing that three customers share a problem turns three separate replies into one fix.

## Run locally

- Double-click `index.html`. It works over `file://` with no server.
- Or run `python3 -m http.server` in this folder and open http://localhost:8000.

## Run the tests

You need Node 18 or newer. There are no dependencies to install.

```sh
node --test tests/*.test.js
```

Run them under two time zones to catch date bugs. Both must pass:

```sh
TZ=America/Vancouver node --test tests/*.test.js
TZ=Asia/Shanghai node --test tests/*.test.js
```

On Windows, use PowerShell. Git Bash does not pass `TZ` on to Node, so the commands above quietly run in your own time zone:

```powershell
$env:TZ = "America/Vancouver"; node --test (Get-ChildItem tests\*.test.js).FullName
$env:TZ = "Asia/Shanghai";     node --test (Get-ChildItem tests\*.test.js).FullName
```

`tests/edge-cases.test.js` checks the 37 tickets in `tests/fixtures/test_ticket.csv` against each row's `test_case` note (Today = 2026-10-05). `tests/email.test.js` checks the drafted replies, the Outlook.com link and the "Mark as sent" log.

## Where things live

| What | Where |
|---|---|
| House-rule numbers, default "today", keyword lists, symptoms (with their customer reply lines) | `js/config.js` |
| Priority logic (reasons, tiers, sort order) | `js/rules.js`, one small function per reason |
| Patterns panel and escalation draft | `js/patterns.js` |
| "Draft email" text and the Outlook.com link | `js/email.js`, one small function per paragraph |
| Date helpers (day numbers, business days) | `js/dates.js` |
| CSV parsing and validation | `js/csv.js` |
| Saving changes (localStorage) | `js/storage.js` |
| Sample data (same text as `tickets.csv`) | `js/sample-data.js` |
| Page rendering and event handlers | `js/app.js` |

**To add a rule:** write a function in `js/rules.js` that returns a reason (or `null`), add it to `TICKET_RULES`, and put any number it needs in `js/config.js`. The reason then appears in the table, the detail panel and the sort order.

## Assumptions

1. A reply is due by the end of the next business day after the customer's latest message (Monday to Friday; no holidays unless they are added to `HOLIDAYS`).
2. Refund window: the date the customer asked (`opened`) decides whether a refund is allowed. While an open refund request is still inside the window, the window end is treated as a deadline to get the return started.
3. The latest message decides whether a reply is due. If it is from the customer, a reply is due whatever the status, including `waiting on customer`. If it is from us, no reply is due. Only `closed` stops the reply clock.
4. The keyword rules are simple and visible. They can miss things, which is why every reason is shown for a person to judge.
5. Changes are saved in this browser only. A real version would use a shared database.

Smaller choices made while building:

- Summary counts count reasons: "Reply overdue" includes tickets whose tier is Deadline but which also have an overdue reply.
- A carrier claim counts as filed when the CSV note or a note you add says "claim filed", "claim was filed" or "claim has been filed". "Claim not filed yet" (T-104's CSV note) does not count.
- Damage only starts the claim clock when the text also mentions arrival or shipping (arrived, on arrival, in transit, delivery, box, shipping, carrier). A part that cracks after months of use is a warranty case.
- "Money back" counts as a refund request. "Don't want a refund" or "do not need a refund" does not.
- A promise is "promised ... by <date>", "said you'd ... by <date>" or "told me/us ... by <date>".
- `status` and `last_reply_from` are lower-cased when the CSV loads, so `Closed`, `Waiting on warehouse` and `Customer` work.
- Shipping damage is not in the Patterns panel, which is for firmware symptoms. The claim deadline already covers it.
- Re-uploading the same file (even with different line endings) finds the same saved changes, because the data set id is a hash of the normalised text.
- In the escalation draft, issues longer than 60 characters are cut at the last sentence that fits and end with " ...".
- The page has no server, so "Draft email" cannot send mail by itself. It opens a filled-in Outlook.com message instead, and you press Send. The page cannot see whether you did, so nothing is logged until you press **Mark as sent**.
- The customer reply never names other customers, never promises a refund outside the 30-day window, and leaves internal wording ("Tell the manager") out. A missed promise gets a `[add the latest update and a new date]` placeholder to fill in.
- Each symptom's customer line is the `reply` text in `config.SYMPTOMS`.
- The "Email sent" note keeps only the address and subject, not the body. The rules read notes for keywords, so a combined reply saved on another ticket could otherwise add a reason to it (for example, "arrived damaged" starting a claim deadline).
- The draft is written when you open it. If you then log a reply or change the status, press Hide email and Draft email again to rewrite it.

## What I'd build next

1. A shared database fed by the helpdesk and shop, replacing the sample file and fixed date, so everyone works from today's real tickets and sees each other's changes on any device.
2. Sign-in and a change history with undo, so every status change has a name on it and mistakes can be reversed.
3. A cleaner layout, shaped by what people actually scan first.
