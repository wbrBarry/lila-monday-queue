// Wires everything together and renders the page. The only file that touches the DOM.
// Pattern: every action updates `state`, saves if needed, then calls render().
// Ticket data is only ever written with textContent (via el()), never innerHTML.
(function (MQ) {
  "use strict";
  const { config, dates, csv, rules, patterns, email, storage, sample } = MQ;

  const state = {
    csvText: "",
    fileName: "",
    isSample: true,
    datasetId: "",
    rows: [],
    changes: {},
    today: config.DEFAULT_TODAY,  // not saved: the page always opens on the default
    selectedId: null,
    openDraft: null,              // id of the symptom group whose escalation draft is open
    expandedPatterns: {},         // { [symptomGroupId]: true } for groups showing full details
    emailDraft: null,             // while the "Draft email" box is open: { ticketId, ticketIds, to, subject, body, opened, error }
    storageOk: true,
    messages: []                  // banner messages: { type: "error" | "warning", text, items }
  };

  const $ = (id) => document.getElementById(id);

  // Small DOM helper: el("td", { className: "x", onclick: fn }, ["text", childNode])
  function el(tag, props, children) {
    const node = document.createElement(tag);
    Object.assign(node, props || {});
    (children || []).forEach((child) => {
      if (child === null || child === undefined || child === false) return;
      node.appendChild(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
    });
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  // ---------- Data loading and saving ----------

  // Returns true when the CSV loaded. On errors, keeps the previous data and shows every problem.
  function loadCsv(text, name, isSample) {
    const result = csv.loadTickets(text);
    if (result.errors.length) {
      showMessage("error", "Could not load " + name + ". The previous data is still shown.", result.errors);
      return false;
    }
    state.csvText = text;
    state.fileName = name;
    state.isSample = isSample;
    state.rows = result.tickets;
    state.datasetId = storage.datasetId(text);
    state.changes = storage.loadChanges(state.datasetId);
    state.selectedId = null;
    state.openDraft = null;
    state.emailDraft = null;
    storage.saveActiveCsv(isSample ? null : { text, name });
    return true;
  }

  function saveChanges() {
    if (!storage.saveChanges(state.datasetId, state.changes)) storageFailed();
  }

  function storageFailed() {
    if (!state.storageOk) return;
    state.storageOk = false;
    showMessage("warning", "Browser storage is unavailable. Your changes will not be saved after you refresh.");
  }

  function changeFor(ticketId) {
    state.changes[ticketId] = state.changes[ticketId] || { notes: [] };
    return state.changes[ticketId];
  }

  function showMessage(type, text, items) {
    state.messages.push({ type, text, items: items || [] });
  }

  // ---------- Actions ----------

  function onTodayChange(event) {
    if (dates.parseDate(event.target.value) === null) return;
    state.today = event.target.value;
    render();
  }

  function onResetToday() {
    state.today = config.DEFAULT_TODAY;
    render();
  }

  function onUpload(event) {
    const file = event.target.files[0];
    event.target.value = "";  // allow loading the same file again
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (loadCsv(String(reader.result), file.name, false)) state.messages = state.messages.filter((m) => m.type !== "error");
      render();
    };
    reader.onerror = () => {
      showMessage("error", "Could not read " + file.name + ".");
      render();
    };
    reader.readAsText(file);
  }

  function onRestoreSample() {
    loadCsv(sample.text, sample.name, true);
    state.messages = state.messages.filter((m) => m.type !== "error");
    render();
  }

  function onClearChanges() {
    if (!window.confirm("Clear all your status changes and notes for this data set? This cannot be undone.")) return;
    state.changes = {};
    if (!storage.clearChanges(state.datasetId)) storageFailed();
    render();
  }

  function selectTicket(ticketId) {
    if (state.emailDraft && state.emailDraft.ticketId !== ticketId) state.emailDraft = null;
    state.selectedId = ticketId;
    render();
  }

  function closeDetail() {
    state.selectedId = null;
    state.emailDraft = null;
    render();
  }

  function onStatusChange(ticketId, status) {
    changeFor(ticketId).status = status;
    saveChanges();
    render();
  }

  // Our reply is now the latest message, which stops the reply clock (house rule 1).
  function logReply(ticketId) {
    const change = changeFor(ticketId);
    change.lastReplyFrom = "us";
    change.lastReplyDate = state.today;
  }

  // "Log reply sent today"
  function onLogReply(ticketId) {
    logReply(ticketId);
    saveChanges();
    render();
  }

  function onSaveNote(ticketId, text) {
    if (!text.trim()) return;
    changeFor(ticketId).notes.push({ text: text.trim(), at: noteTimestamp() });
    saveChanges();
    render();
  }

  // One draft answers all of the customer's open tickets. It is written once when the box opens,
  // so later re-renders keep the user's edits.
  function toggleEmailDraft(item, queue) {
    const isOpen = state.emailDraft && state.emailDraft.ticketId === item.ticket.ticket_id;
    if (isOpen) {
      state.emailDraft = null;
    } else {
      const items = queue.filter((q) => patterns.customerKey(q.ticket) === patterns.customerKey(item.ticket));
      state.emailDraft = Object.assign({
        ticketId: item.ticket.ticket_id,
        ticketIds: items.map((q) => q.ticket.ticket_id).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
        to: "",
        opened: false,
        error: ""
      }, email.draftReply(items, config));
    }
    render();
  }

  // Opens Outlook.com with the (edited) draft filled in; the user presses Send there, then "Mark as sent".
  function onSendEmail() {
    const draft = state.emailDraft;
    if (!email.isEmailAddress(draft.to)) {
      draft.error = "Enter the customer's email address.";
      render();
      return;
    }
    draft.error = "";
    window.open(email.outlookComposeUrl(draft.to.trim(), draft), "_blank", "noopener");
    draft.opened = true;
    render();
  }

  // The page cannot see Outlook, so the user confirms the send. Every ticket the reply covered
  // gets a note and a logged reply.
  function onMarkSent() {
    const draft = state.emailDraft;
    draft.ticketIds.forEach((id) => {
      changeFor(id).notes.push({ text: email.sentNote(draft.to, draft.subject), at: noteTimestamp() });
      logReply(id);
    });
    state.emailDraft = null;
    saveChanges();
    render();
  }

  function toggleDraft(groupId) {
    state.openDraft = state.openDraft === groupId ? null : groupId;
    render();
  }

  function togglePatternDetails(groupId) {
    state.expandedPatterns[groupId] = !state.expandedPatterns[groupId];
    render();
  }

  function onCopy(textarea, button) {
    const done = () => { button.textContent = "Copied"; };
    const fallback = () => {
      // Clipboard API blocked (e.g. on file://): select the text so the user can press Ctrl+C.
      textarea.focus();
      textarea.select();
      button.textContent = "Press Ctrl+C / Cmd+C";
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(textarea.value).then(done, fallback);
    } else {
      fallback();
    }
  }

  // ---------- Formatting ----------

  // The Today value plus the real local time, e.g. "2026-10-05 14:32".
  function noteTimestamp() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return state.today + " " + pad(now.getHours()) + ":" + pad(now.getMinutes());
  }

  // "2026-10-05 14:32" -> "Mon Oct 5, 14:32"
  function formatNoteTime(at) {
    const [day, time] = String(at).split(" ");
    const parsed = dates.parseDate(day);
    return parsed === null ? at : dates.formatShort(parsed) + (time ? ", " + time : "");
  }

  function tierBadge(tier) {
    return el("span", { className: "badge tier-" + tier }, [tier + " " + rules.TIER_NAMES[tier]]);
  }

  function reasonChip(reason) {
    const style = reason.tone === "red" ? "red" : reason.tier === null ? "info" : reason.tier;
    return el("span", { className: "badge tier-" + style, title: reason.text }, [reason.short]);
  }

  // The next step of the most urgent reason that has one.
  function nextStep(item) {
    const withStep = item.reasons.filter((r) => r.nextStep && r.tier !== null).sort((a, b) => a.tier - b.tier);
    return withStep.length ? withStep[0].nextStep : "";
  }

  function statusOptions(currentStatus) {
    const fromCsv = state.rows.map((r) => r.status);
    return config.STATUSES.concat(fromCsv, [currentStatus]).filter((s, i, all) => s && all.indexOf(s) === i);
  }

  // ---------- Rendering ----------

  function render() {
    const tickets = rules.effectiveTickets(state.rows, state.changes);
    const open = tickets.filter((t) => t.status !== "closed");
    const found = patterns.findPatterns(open, config);
    const result = rules.analyze(tickets, state.today, config, found.symptomGroups);

    renderHeader();
    renderBanner();
    renderSummary(result.counts);
    renderPatterns(found);
    renderQueue(result.queue);
    renderClosed(result.closed);
    renderDetail(tickets, result.queue);
  }

  function renderHeader() {
    $("today-input").value = state.today;
    const name = state.isSample ? sample.name : state.fileName;
    $("source").textContent = name + " · " + state.rows.length + " tickets";
  }

  function renderBanner() {
    const box = clear($("banner"));
    state.messages.forEach((message, index) => {
      const dismiss = el("button", { type: "button", onclick: () => { state.messages.splice(index, 1); render(); } }, ["Dismiss"]);
      const list = message.items.length ? el("ul", {}, message.items.map((item) => el("li", {}, [item]))) : null;
      box.appendChild(el("div", { className: "banner " + message.type, role: "alert" }, [el("div", {}, [message.text, list]), dismiss]));
    });
  }

  function renderSummary(counts) {
    $("summary").textContent = [
      "Deadline soon " + counts.deadline,
      "Reply overdue " + counts.overdue,
      "Reply due today " + counts.dueToday,
      "Stalled " + counts.stalled,
      "Open " + counts.open
    ].join(" · ");
  }

  function ticketLink(ticket) {
    return el("button", { type: "button", className: "link", onclick: () => selectTicket(ticket.ticket_id) }, [ticket.ticket_id]);
  }

  function renderPatterns(found) {
    const panel = clear($("patterns"));
    panel.appendChild(el("h2", {}, ["Patterns"]));

    if (found.symptomGroups.length === 0) {
      panel.appendChild(el("p", { className: "pattern-line" }, ["No symptom is reported by " + config.PATTERN_MIN_CUSTOMERS + " or more customers."]));
    }
    found.symptomGroups.forEach((group) => panel.appendChild(renderSymptomGroup(group)));

    if (found.sameCustomers.length) {
      const customers = found.sameCustomers.map((c) => el("span", {}, [" · " + c.customer + ": "].concat(c.tickets.map(ticketLink))));
      panel.appendChild(el("div", { className: "pattern-line" }, [el("strong", {}, ["Same customer"])].concat(customers)));
    }
  }

  // One line per group by default; full details and the escalation draft open underneath.
  function renderSymptomGroup(group) {
    const expanded = Boolean(state.expandedPatterns[group.id]);
    const draftOpen = state.openDraft === group.id;
    const line = el("div", { className: "pattern-line" }, [
      el("strong", {}, [group.label]),
      " · " + group.customerCount + " customers · " + patterns.firmwareSummary(group) + " · "
    ].concat(group.tickets.map(ticketLink), [
      el("button", { type: "button", className: "small", onclick: () => toggleDraft(group.id) }, [draftOpen ? "Hide draft" : "Draft escalation"]),
      el("button", { type: "button", className: "small", ariaExpanded: String(expanded), onclick: () => togglePatternDetails(group.id) },
        [expanded ? "Hide details" : "Details"])
    ]));
    const box = el("div", { className: "pattern" }, [line]);

    if (expanded) {
      const range = dates.formatMonthDay(group.deliveredFrom) + " to " + dates.formatMonthDay(group.deliveredTo);
      box.appendChild(el("p", { className: "pattern-details" }, [
        "Countries: " + (group.countries.join(", ") || "unknown") + " · Delivered " + range +
        " · Not reported on other firmware: " + patterns.otherFirmwareSummary(group)
      ]));
    }
    if (draftOpen) {
      const textarea = el("textarea", { value: patterns.escalationText(group) });
      const copy = el("button", { type: "button" }, ["Copy"]);
      copy.onclick = () => onCopy(textarea, copy);
      box.appendChild(textarea);
      box.appendChild(copy);
    }
    return box;
  }

  function renderQueue(queue) {
    const body = clear($("queue-body"));
    queue.forEach((item) => {
      const t = item.ticket;
      // Grouped tickets sit under the customer's highest-ranked ticket, which may be in a more urgent tier.
      const anchor = queue.find((q) => patterns.customerKey(q.ticket) === patterns.customerKey(t));
      const groupNote = anchor !== item
        ? el("div", { className: "group-note", title: "Shown with this customer's highest-ranked ticket" }, ["↳ with " + anchor.ticket.ticket_id])
        : null;
      body.appendChild(el("tr", { className: t.ticket_id === state.selectedId ? "selected" : "", onclick: () => selectTicket(t.ticket_id) }, [
        el("td", {}, [item.rank]),
        el("td", {}, [t.ticket_id]),
        el("td", {}, [t.customer, groupNote]),
        el("td", { className: "issue", title: t.issue }, [t.issue]),
        el("td", {}, [t.status]),
        el("td", {}, [tierBadge(item.tier)]),
        el("td", {}, [el("div", { className: "chips" }, item.reasons.map(reasonChip))]),
        el("td", {}, [nextStep(item)])
      ]));
    });
  }

  function renderClosed(closed) {
    const box = clear($("closed"));
    box.appendChild(el("summary", {}, ["Closed (" + closed.length + ")"]));
    if (closed.length === 0) {
      box.appendChild(el("p", {}, ["No closed tickets. Closing a ticket moves it here; change its status to reopen it."]));
      return;
    }
    box.appendChild(el("ul", {}, closed.map((t) => el("li", {}, [ticketLink(t), " " + t.customer + ": " + t.issue]))));
  }

  function renderDetail(tickets, queue) {
    const panel = clear($("detail"));
    const ticket = tickets.find((t) => t.ticket_id === state.selectedId);
    panel.hidden = !ticket;
    document.body.classList.toggle("detail-open", Boolean(ticket));
    if (!ticket) return;

    const row = state.rows.find((r) => r.ticket_id === ticket.ticket_id);
    const item = queue.find((q) => q.ticket.ticket_id === ticket.ticket_id);

    panel.appendChild(el("div", { className: "detail-head" }, [
      el("h2", {}, [ticket.ticket_id + " · " + ticket.customer]),
      el("button", { type: "button", onclick: closeDetail }, ["Close"])
    ]));
    panel.appendChild(renderActions(ticket, item, queue));
    if (item && state.emailDraft && state.emailDraft.ticketId === ticket.ticket_id) panel.appendChild(renderEmailDraft());
    panel.appendChild(el("h3", {}, ["Why it is here"]));
    panel.appendChild(item ? renderReasons(item) : el("p", {}, ["Closed. Change the status to put it back in the queue."]));
    panel.appendChild(el("h3", {}, ["Ticket"]));
    panel.appendChild(renderFields(row, ticket));
    panel.appendChild(el("h3", {}, ["Notes"]));
    panel.appendChild(renderNotes(ticket));
  }

  // item is the ticket's queue entry; closed tickets have none, so they get no "Draft email" button.
  function renderActions(ticket, item, queue) {
    const select = el("select", { onchange: (e) => onStatusChange(ticket.ticket_id, e.target.value) },
      statusOptions(ticket.status).map((s) => el("option", { value: s, selected: s === ticket.status }, [s])));
    const draftOpen = Boolean(state.emailDraft) && state.emailDraft.ticketId === ticket.ticket_id;
    return el("div", { className: "actions" }, [
      el("label", {}, ["Status ", select]),
      el("button", { type: "button", onclick: () => onLogReply(ticket.ticket_id) }, ["Log reply sent today"]),
      item ? el("button", { type: "button", ariaExpanded: String(draftOpen), onclick: () => toggleEmailDraft(item, queue) },
        [draftOpen ? "Hide email" : "Draft email"]) : null
    ]);
  }

  // Editable To, subject and body; edits go straight into state (no re-render, so the cursor stays put).
  function renderEmailDraft() {
    const draft = state.emailDraft;
    const to = el("input", { type: "email", value: draft.to, placeholder: "customer@example.com", oninput: (e) => { draft.to = e.target.value; } });
    const subject = el("input", { type: "text", value: draft.subject, oninput: (e) => { draft.subject = e.target.value; } });
    const body = el("textarea", { value: draft.body, oninput: (e) => { draft.body = e.target.value; } });
    const copy = el("button", { type: "button" }, ["Copy"]);
    copy.onclick = () => onCopy(body, copy);
    const covers = draft.ticketIds.length > 1 ? "One reply for " + draft.ticketIds.join(", ") + ". " : "";
    return el("div", { className: "email-draft" }, [
      el("label", {}, ["To", to]),
      draft.error ? el("p", { className: "error", role: "alert" }, [draft.error]) : null,
      el("label", {}, ["Subject", subject]),
      el("label", {}, ["Body", body]),
      el("p", { className: "hint" }, ["Do the next step before sending, e.g. file the claim or send the label."]),
      el("div", { className: "actions" }, [
        el("button", { type: "button", onclick: onSendEmail }, ["Send via Outlook.com"]),
        draft.opened ? el("button", { type: "button", onclick: onMarkSent }, ["Mark as sent"]) : null,
        copy
      ]),
      el("p", { className: "hint" }, [covers + "Send via Outlook.com opens a new tab with this email filled in. " +
        "Press Send there, then Mark as sent to log it."])
    ]);
  }

  function renderReasons(item) {
    return el("div", {}, item.reasons.map((r) => el("div", { className: "reason" }, [
      reasonChip(r), " ", r.text,
      r.nextStep ? el("div", { className: "next" }, ["Next step: " + r.nextStep]) : null
    ])));
  }

  // All CSV fields. Values changed in this browser show the original CSV value too.
  function renderFields(row, ticket) {
    const columns = Object.keys(row).filter((key) => key !== "notes");
    return el("table", { className: "fields" }, columns.map((key) => {
      const changed = ticket[key] !== row[key];
      return el("tr", {}, [
        el("th", {}, [key]),
        el("td", {}, [ticket[key], changed ? el("span", { className: "changed" }, [" (changed here; CSV: " + row[key] + ")"]) : null])
      ]);
    }));
  }

  function renderNotes(ticket) {
    const box = el("div");
    ticket.userNotes.slice().reverse().forEach((note) => {
      box.appendChild(el("div", { className: "note" }, [el("span", { className: "note-meta" }, [formatNoteTime(note.at)]), note.text]));
    });
    if (ticket.notes) {
      box.appendChild(el("div", { className: "note" }, [el("span", { className: "note-meta" }, ["From CSV"]), ticket.notes]));
    }
    const input = el("textarea", { placeholder: "Add a note (e.g. \"claim filed\")" });
    box.appendChild(input);
    box.appendChild(el("button", { type: "button", onclick: () => onSaveNote(ticket.ticket_id, input.value) }, ["Save note"]));
    return box;
  }

  // ---------- Start ----------

  function init() {
    $("reset-today").textContent = "Reset to " + config.DEFAULT_TODAY;
    $("today-input").addEventListener("change", onTodayChange);
    $("reset-today").addEventListener("click", onResetToday);
    $("csv-input").addEventListener("change", onUpload);
    $("restore-sample").addEventListener("click", onRestoreSample);
    $("clear-changes").addEventListener("click", onClearChanges);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.selectedId) closeDetail(); });

    if (!storage.isAvailable()) storageFailed();
    const active = storage.loadActiveCsv();
    const loadedUpload = active && active.text && loadCsv(active.text, active.name, false);
    if (!loadedUpload) loadCsv(sample.text, sample.name, true);
    render();
  }

  init();
})(window.MQ);
