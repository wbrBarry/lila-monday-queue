// Saved changes in localStorage. Every access is wrapped in try/catch:
// storage can be blocked (private mode, file:// in some browsers, full disk).
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;

  const PREFIX = "mq.v1.";
  const ACTIVE_CSV_KEY = PREFIX + "activeCsv";

  function getStore() {
    return root.localStorage;
  }

  function isAvailable() {
    try {
      const key = PREFIX + "test";
      getStore().setItem(key, "1");
      getStore().removeItem(key);
      return true;
    } catch (e) {
      return false;
    }
  }

  // Short FNV-1a hash of the CSV text, so each data set keeps its own changes.
  // Line endings and BOM are normalised so re-uploading the same file finds the same changes.
  function datasetId(csvText) {
    const text = String(csvText).replace(/^﻿/, "").replace(/\r\n?/g, "\n");
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
  }

  function readJson(key, fallback) {
    try {
      const raw = getStore().getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  // Returns true when saved, false when storage is unavailable.
  function writeJson(key, value) {
    try {
      if (value === null) getStore().removeItem(key);
      else getStore().setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  // { [ticketId]: { status?, lastReplyFrom?, lastReplyDate?, notes: [{ text, at }] } }
  function loadChanges(id) {
    return readJson(PREFIX + id, {});
  }

  function saveChanges(id, changes) {
    return writeJson(PREFIX + id, changes);
  }

  function clearChanges(id) {
    return writeJson(PREFIX + id, null);
  }

  // { text, name } of the last uploaded CSV, or null when the sample is in use.
  function loadActiveCsv() {
    return readJson(ACTIVE_CSV_KEY, null);
  }

  function saveActiveCsv(active) {
    return writeJson(ACTIVE_CSV_KEY, active);
  }

  const api = { isAvailable, datasetId, loadChanges, saveChanges, clearChanges, loadActiveCsv, saveActiveCsv };
  if (isNode) module.exports = api;
  else (root.MQ = root.MQ || {}).storage = api;
})(this);
