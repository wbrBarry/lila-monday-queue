# LILA Monday Queue

A small page for running the LILA support queue on Monday morning. It ranks the open tickets using the house rules, gives the reason for every ticket, lets you change a ticket's status and add notes (saved in this browser), and shows patterns across tickets.

**Live link:** https://wbrbarry.github.io/lila-monday-queue/

**Source:** https://github.com/wbrBarry/lila-monday-queue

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

`tests/fixtures/test_ticket.csv` holds 37 edge-case tickets. Each row's `test_case` column says what should happen with Today = 2026-10-05, and `tests/edge-cases.test.js` checks them. You can also open it in the page with Load CSV.

## Where things live

| What | Where |
|---|---|
| House-rule numbers, default "today", keyword lists, symptoms | `js/config.js` |
| Priority logic (reasons, tiers, sort order) | `js/rules.js`, one small function per reason |
| Patterns panel and escalation draft | `js/patterns.js` |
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
