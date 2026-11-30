import { test } from "node:test";
import assert from "node:assert/strict";

import {
  chunkGovernance, docTypeLabel, eventSummary, readableTime, stateLabel, timingLine, uncertainOutcome,
} from "../app/format.js";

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

test("a document's type reads in words, and anything else as a dash", () => {
  assert.equal(docTypeLabel("regulation"), "regulation");
  assert.equal(docTypeLabel("internal_policy"), "internal policy");
  assert.equal(docTypeLabel(undefined), "—");
});

const APPROVED_POLICY = { ...APPROVED, doc_type: "internal_policy" };

test("a change of type that keeps the approval reads as the type before and after", () => {
  // The migration's promotion of the GDPR text kept its approval; a demotion always does
  assert.equal(eventSummary({ actor: "migration 0006", action: "set_doc_type", before: APPROVED_POLICY,
    after: { ...APPROVED, doc_type: "regulation" } }), "migration 0006 · set type: internal policy → regulation");
  assert.equal(eventSummary({ actor: "raj", action: "set_doc_type", before: { ...APPROVED, doc_type: "regulation" },
    after: APPROVED_POLICY }), "raj · set type: regulation → internal policy");
});

test("a promotion to regulation reads with the approval it revoked", () => {
  assert.equal(eventSummary({ actor: "raj", action: "set_doc_type", before: APPROVED_POLICY,
    after: { ...UNAPPROVED, doc_type: "regulation" } }),
    "raj · set type: internal policy → regulation, approved → unapproved");
});

test("from P2.1 every event carries the type, and an approval still reads as an approval", () => {
  const before = { ...UNAPPROVED, doc_type: "regulation" };
  const after = { ...APPROVED, doc_type: "regulation" };
  assert.equal(eventSummary({ actor: "raj", action: "approve", before, after }), "raj · approve: unapproved → approved");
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

const CHECK = "Check its status in the list, or its History, before trying again.";

test("an upload or a change that got no reply may still have gone through, and says how to check", () => {
  assert.equal(uncertainOutcome({ status: 0, message: "Backend unreachable", fromApi: false }, CHECK),
    "No reply from the backend, so it may still have gone through. " + CHECK);
});

test("one answered by Render's error page, not by the API, may still have gone through too", () => {
  const failure = { status: 502, message: "The server answered with an error (HTTP 502).", fromApi: false };
  assert.equal(uncertainOutcome(failure, CHECK),
    "The server answered with an error (HTTP 502). It may still have gone through. " + CHECK);
});

test("the API's own refusal says what happened, with nothing to check", () => {
  const failure = { status: 409, message: "a document with this name already exists", fromApi: true };
  assert.equal(uncertainOutcome(failure, CHECK), "a document with this name already exists");
});
