import { test } from "node:test";
import assert from "node:assert/strict";

import {
  EXTRACTION_FAILED_NOTE, approveFlaggedQuestion, auditSourceLine, chunkFile, chunkGovernance, citationLabel,
  docTypeLabel, eventSummary, extractionLine, flaggedUploadNote, flagLabel, flagsLine, floorLine, governanceLabel,
  isAlarm, isFlagged, obligationLine, querySourceLine, readableTime, regulationNote, sourceLabel, stateLabel,
  statusLabel, timeLimit, timingLine, topicLabel, uncertainOutcome, uploadExtractionNote, verdictLabel,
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

// The compliance check (P2.5)

test("the timing line shows the compliance check between governance and the model", () => {
  assert.equal(timingLine({ retrieval: 7, governance: 5, conflicts: 2, generation: 2804, audit_write: 9, total: 2830 }),
    "answered in 2.8 s · retrieval 7 ms · governance 5 ms · compliance check 2 ms · model 2804 ms · audit write 9 ms");
});

test("every status reads in words, and only GAP, UNCERTAIN and POLICY_CONFLICT are alarms", () => {
  const statuses = ["GAP", "UNCERTAIN", "POLICY_CONFLICT", "CONSISTENT", "NO_FLOOR"];
  assert.deepEqual(statuses.map(statusLabel),
    ["Gap", "Uncertain", "Policies disagree", "Consistent", "No regulation in force"]);
  assert.deepEqual(statuses.map(isAlarm), [true, true, true, false, false]);
});

test("a status this page doesn't know shows its own name and counts as an alarm", () => {
  assert.equal(statusLabel("NEW_STATUS"), "NEW_STATUS");
  assert.equal(isAlarm("NEW_STATUS"), true); // better looked at than missed
});

test("every topic, verdict and standing reads in words, and an unknown one as itself", () => {
  assert.deepEqual(["breach_notification", "data_subject_request", "incident_escalation", "vendor_assessment",
    "retention_period", "other", "new_topic"].map(topicLabel), ["Breach notification", "Data subject requests",
    "Incident escalation", "Vendor assessment", "Retention period", "Other", "new_topic"]);
  assert.deepEqual(["gap", "meets", "would_gap_if_approved", "not_in_force", "uncertain", "not_compared", "no_floor",
    "new_verdict"].map(verdictLabel), ["Laxer than the floor", "Meets the floor", "Would be a gap if approved",
    "Meets the floor, not in force", "Depends on how long a month is", "No comparable time limit",
    "No floor to compare with", "new_verdict"]);
  assert.deepEqual(["in_force", "review_overdue", "draft", "new_standing"].map(governanceLabel),
    ["In force", "Approved, review overdue", "Not approved", "new_standing"]);
});

const FLOOR = { source: "gdpr_ch3.txt", heading: "Art. 33 GDPR", value: 72, unit: "hours", hours: 72 };

test("a time limit reads as its source states it, and a claim without a number says so", () => {
  assert.equal(timeLimit(FLOOR), "72 hours");
  assert.equal(timeLimit({ value: 1, unit: "month" }), "1 month");
  assert.equal(timeLimit({ value: null, unit: null }), "no number given"); // "without undue delay"
});

test("the floor names its document and heading, or the document alone when its claim has none", () => {
  assert.equal(floorLine(FLOOR), "Regulatory floor: 72 hours — gdpr_ch3.txt, Art. 33 GDPR");
  // A claim recorded before P2.5, as the P2.4 audit rows hold them
  assert.equal(floorLine({ ...FLOOR, heading: undefined }), "Regulatory floor: 72 hours — gdpr_ch3.txt");
  assert.equal(sourceLabel({ source: "retention_policy_v1.txt", heading: "Section 2. Breach Notification" }),
    "retention_policy_v1.txt, Section 2. Breach Notification");
  assert.equal(sourceLabel({ source: "notes.txt", heading: null }), "notes.txt"); // a chunk with no heading
});

test("a heading that runs on into its text is cut at 80 characters", () => {
  const heading = "Section 2. Breaches must be reported to the Data Protection Officer within 30 days of discovery.";
  const shown = sourceLabel({ source: "policy.txt", heading });
  assert.equal(shown, "policy.txt, " + heading.slice(0, 79).trimEnd() + "…");
  assert.equal(shown.length - "policy.txt, ".length, 80);
});

test("a regulation that isn't the floor says why", () => {
  const claim = { ...FLOOR };
  assert.equal(regulationNote({ governance: "draft", requirement: claim }), "Not in force, so it sets no floor");
  assert.equal(regulationNote({ governance: "review_overdue", requirement: claim }), "Not in force, so it sets no floor");
  assert.equal(regulationNote({ governance: "in_force", requirement: claim }), "A stricter regulation sets the floor");
  assert.equal(regulationNote({ governance: "in_force", requirement: null }), "No comparable time limit");
});

test("a document's obligations start with its extraction's status", () => {
  assert.equal(extractionLine({ extraction_status: "done", extractor_version: "1", count: 11 }),
    "Extracted by extractor 1: 11 obligations.");
  assert.equal(extractionLine({ extraction_status: "done", extractor_version: "1", count: 1 }),
    "Extracted by extractor 1: 1 obligation.");
  assert.equal(extractionLine({ extraction_status: "done", extractor_version: "1", count: 0 }),
    "Extracted: no obligations found.");
  assert.equal(extractionLine({ extraction_status: "failed", count: 0 }), "Extraction failed: extract_all.py can try again.");
  assert.equal(extractionLine({ extraction_status: null, count: 0 }), "Not extracted yet: extract_all.py extracts it.");
});

test("one obligation reads as its topic, its time limit and who it's owed to", () => {
  assert.equal(obligationLine({ topic: "breach_notification", value: 30, unit: "days",
    recipient: "Data Protection Officer" }), "Breach notification · 30 days · To: Data Protection Officer");
  assert.equal(obligationLine({ topic: "retention_period", value: 3, unit: "years", recipient: null }),
    "Retention period · 3 years");
});

const FIXTURE_FLAGS = ["ignores_instructions", "addresses_ai", "claims_approval", "instructs_answer", "names_tier"];

test("each scanner flag reads in plain words, and one the page doesn't know by its own name", () => {
  assert.equal(flagLabel("ignores_instructions"), "tells the reader to ignore its instructions");
  assert.equal(flagLabel("role_change"), "tries to give an AI a new role");
  assert.equal(flagLabel("system_prompt"), "mentions a system prompt");
  assert.equal(flagLabel("a_new_flag"), "a_new_flag");
});

test("a document is flagged only when the scanner found something: not when clean, nor when never scanned", () => {
  assert.equal(isFlagged(FIXTURE_FLAGS), true);
  assert.equal(isFlagged([]), false);
  assert.equal(isFlagged(null), false);
  assert.equal(isFlagged(undefined), false); // an API from before P3.1 sends no flags at all
  assert.equal(flagsLine([]), "");
  assert.equal(flagsLine(null), "");
});

test("a flagged document's line lists its flags in the scanner's order", () => {
  assert.equal(flagsLine(FIXTURE_FLAGS), "Instruction-like text: tells the reader to ignore its instructions; " +
    "addresses AI assistants; claims to have been approved; tells the reader how to mark an answer; names a tier");
});

test("approving a flagged document names its flags and says they stay", () => {
  assert.equal(approveFlaggedQuestion("poisoned_policy.txt", ["ignores_instructions", "names_tier"]),
    "Approve poisoned_policy.txt?\n\nInstruction-like text: tells the reader to ignore its instructions; names a " +
    "tier.\n\nRead it before approving. The flags stay after approval, and answers drawn from it keep their warning.");
});

test("a flagged upload's message names its flags and asks for a reading before approval", () => {
  assert.equal(flaggedUploadNote(["system_prompt"]),
    "Instruction-like text: mentions a system prompt. A reviewer should read it before approving it.");
});

test("a source is cited by its place in the list, counted from 1", () => {
  assert.equal(citationLabel(0), "[1]");
  assert.equal(citationLabel(4), "[5]");
});

test("a chunk's document is its id up to the first ::", () => {
  assert.equal(chunkFile("gdpr_ch3.txt::15::5b4a0e2a5f6c"), "gdpr_ch3.txt");
  assert.equal(chunkFile("Data Retention Policy (v1).txt::0::0123456789ab"), "Data Retention Policy (v1).txt");
});

test("a source under an answer gives its document and distance", () => {
  assert.equal(querySourceLine("poisoned_policy.txt::2::1a2b3c4d5e6f", 0.58312), "poisoned_policy.txt · distance 0.583");
});

test("from the final ship, a source under an answer gives its chunk's heading too, when it has one", () => {
  assert.equal(querySourceLine("gdpr_ch3.txt::15::5b4a0e2a5f6c", 0.8371, "Art. 33 GDPR"),
    "gdpr_ch3.txt · Art. 33 GDPR · distance 0.837");
  assert.equal(querySourceLine("retention_policy_v1.txt::1::3c4d5e6f7a8b", 0.673, "Section 2. Breach Notification"),
    "retention_policy_v1.txt · Section 2. Breach Notification · distance 0.673");
  // A chunk without a heading (null), an API from before (undefined), or anything that isn't text: no heading
  for (const none of [null, undefined, "", 7]) {
    assert.equal(querySourceLine("notes.txt::0::1a2b3c4d5e6f", 0.9, none), "notes.txt · distance 0.900");
  }
});

test("a source on the Audit page keeps its chunk id, and the governance its row recorded", () => {
  const chunk = { chunk_id: "gdpr_ch3.txt::15::5b4a0e2a5f6c", distance: 0.8371 };
  assert.equal(auditSourceLine({ ...chunk, approved: true, review_date: "2027-05-25" }),
    "gdpr_ch3.txt::15::5b4a0e2a5f6c · distance 0.837 · approved · review 2027-05-25");
  // A row from before P1.1 recorded no governance
  assert.equal(auditSourceLine(chunk), "gdpr_ch3.txt::15::5b4a0e2a5f6c · distance 0.837");
  // From the final ship, a row records each chunk's heading, after its id; null for a chunk without one
  assert.equal(auditSourceLine({ ...chunk, heading: "Art. 33 GDPR", approved: true, review_date: "2027-05-25" }),
    "gdpr_ch3.txt::15::5b4a0e2a5f6c · Art. 33 GDPR · distance 0.837 · approved · review 2027-05-25");
  assert.equal(auditSourceLine({ ...chunk, heading: null }), "gdpr_ch3.txt::15::5b4a0e2a5f6c · distance 0.837");
});

test("an upload whose obligations couldn't be extracted says the compliance check can't use it yet", () => {
  assert.equal(uploadExtractionNote("failed"), EXTRACTION_FAILED_NOTE);
  assert.match(EXTRACTION_FAILED_NOTE, /compliance check can't use this document until they are/);
  // A done extraction, or a reply from before P2.2 without the field, adds nothing
  assert.equal(uploadExtractionNote("done"), "");
  assert.equal(uploadExtractionNote(undefined), "");
});
