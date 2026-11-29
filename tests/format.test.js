import { test } from "node:test";
import assert from "node:assert/strict";

import { chunkGovernance, eventSummary, readableTime, stateLabel, timingLine } from "../app/format.js";

process.env.TZ = "Asia/Kolkata"; // the times below are read as a viewer in India (UTC+5:30) would see them

const APPROVED = { approved: true, retired: false, review_date: "2027-01-15" };
const UNAPPROVED = { approved: false, retired: false, review_date: "2027-01-15" };
const RETIRED = { approved: true, retired: true, review_date: "2027-01-15" };

test("the timing line gives the total in seconds, then each step in milliseconds", () => {
  assert.equal(timingLine({ retrieval: 52, governance: 2, generation: 1702, audit_write: 31, total: 1790 }),
    "answered in 1.8 s · retrieval 52 ms · governance 2 ms · model 1702 ms · audit write 31 ms");
});

test("a step that didn't run is left out of the timing line", () => {
  // No source passed the relevance filter: no governance to read, no model to ask
  assert.equal(timingLine({ retrieval: 48, governance: null, generation: null, audit_write: 12, total: 61 }),
    "answered in 0.1 s · retrieval 48 ms · audit write 12 ms");
});

test("each kind of change reads as who did what, and the state before and after", () => {
  assert.equal(eventSummary({ actor: "raj", action: "approve", before: UNAPPROVED, after: APPROVED }),
    "raj · approve: unapproved → approved");
  assert.equal(eventSummary({ actor: "raj", action: "unapprove", before: APPROVED, after: UNAPPROVED }),
    "raj · unapprove: approved → unapproved");
  assert.equal(eventSummary({ actor: "reviewer2", action: "retire", before: APPROVED, after: RETIRED }),
    "reviewer2 · retire: approved → retired");
  assert.equal(eventSummary({ actor: "raj", action: "reinstate", before: RETIRED, after: UNAPPROVED }),
    "raj · reinstate: retired → unapproved");
});

test("a change that changed nothing still reads as recorded", () => {
  assert.equal(eventSummary({ actor: "raj", action: "approve", before: APPROVED, after: APPROVED }),
    "raj · approve: approved → approved");
});

test("only an approval that is exactly true reads as approved", () => {
  assert.equal(stateLabel({ approved: null, retired: false }), "unapproved"); // a NULL in Postgres
  assert.equal(stateLabel({ retired: false }), "unapproved");
  assert.equal(stateLabel({ approved: null, retired: null }), "unapproved");
});

test("an audit chunk shows the governance its document had when the tier was decided", () => {
  assert.equal(chunkGovernance({ chunk_id: "a", approved: true, review_date: "2027-05-25" }),
    "approved · review 2027-05-25");
  assert.equal(chunkGovernance({ chunk_id: "a", approved: null, review_date: null }), "unapproved · no review date");
});

test("an audit chunk written before governance was recorded shows none", () => {
  assert.equal(chunkGovernance({ chunk_id: "a", source: "gdpr_ch3.txt", content_hash: "abc", distance: 0.7 }), "");
});

test("a time the API sends in UTC is shown in the viewer's own time zone", () => {
  assert.match(readableTime("2026-11-29T05:12:33.123456+00:00"), /\b10:42:33\b/); // 05:12 UTC is 10:42 in India
});

test("an audit time written before P0.2, with no zone recorded, is shown as written, and says so", () => {
  const shown = readableTime("2026-11-20T19:23:00.123456");
  assert.match(shown, /\b(19|7):23:00\b/); // not moved 5½ hours, as if it had been UTC
  assert.ok(shown.endsWith(" (time zone not recorded)"));
});

test("a missing time is shown as a dash", () => {
  assert.equal(readableTime(null), "—");
});
