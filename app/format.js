// Text the pages show, built from the API's replies. Plain functions with no React, so that Node's test runner checks
// them (tests/format.test.js).

// The steps of answering a question, in the order they run: the key in /query's timings_ms, and the name shown.
const STAGES = [
  ["retrieval", "retrieval"],
  ["governance", "governance"],
  ["conflicts", "compliance check"], // from P2.4: the sources' claims read and compared
  ["generation", "model"],
  ["audit_write", "audit write"],
];

// "answered in 1.8 s · retrieval 52 ms · governance 2 ms · model 1702 ms · audit write 31 ms". A step that didn't run
// is null in timings_ms and left out here: when no source passed the relevance filter, there was no governance to
// read and no model to ask.
export function timingLine(timings) {
  const parts = ["answered in " + (timings.total / 1000).toFixed(1) + " s"];
  for (const [key, name] of STAGES) {
    if (typeof timings[key] === "number") {
      parts.push(name + " " + timings[key] + " ms");
    }
  }
  return parts.join(" · ");
}

// A document's governance state in one word. Approved only if exactly true, as the API decides it: a null, a missing
// value or anything else counts as unapproved (fail closed).
export function stateLabel(state) {
  if (state.retired === true) {
    return "retired";
  }
  return state.approved === true ? "approved" : "unapproved";
}

// A document's type (P2.1) in words: "regulation" or "internal policy", and "—" for anything else.
export function docTypeLabel(docType) {
  if (docType === "regulation") {
    return "regulation";
  }
  return docType === "internal_policy" ? "internal policy" : "—";
}

// One governance event as a line: "raj · approve: unapproved → approved", or, for a change of type (P2.1),
// "raj · set type: internal policy → regulation", followed by ", approved → unapproved" when the change revoked the
// approval, as a promotion to regulation does. A change that changed nothing (approving an approved document) is
// recorded too, and reads "approved → approved". Events from before P2.1 have no type, and need none here.
export function eventSummary(event) {
  if (event.action === "set_doc_type") {
    const line = event.actor + " · set type: " + docTypeLabel(event.before.doc_type) + " → " +
      docTypeLabel(event.after.doc_type);
    const [before, after] = [stateLabel(event.before), stateLabel(event.after)];
    return before === after ? line : line + ", " + before + " → " + after;
  }
  return event.actor + " · " + event.action + ": " + stateLabel(event.before) + " → " + stateLabel(event.after);
}

// A time from the API, in the viewer's own time zone and their browser's format. The API sends UTC with its offset,
// except in audit rows written before P0.2, whose time recorded no zone (the writing machine's clock: IST on a Mac,
// UTC on Render). Those can't be converted, so they are shown as written, and say so.
export function readableTime(timestamp) {
  if (!timestamp) {
    return "—";
  }
  if (/(Z|[+-]\d\d:\d\d)$/.test(timestamp)) {
    return new Date(timestamp).toLocaleString();
  }
  return new Date(timestamp + "Z").toLocaleString(undefined, { timeZone: "UTC" }) + " (time zone not recorded)";
}

// The message for an upload or a governance change that failed (`failure` is callApi's ApiError). With no reply at
// all (status 0: lost, or past its time limit), or a reply that isn't the API's own (Render's error page), nobody knows
// whether it went through, so it is never sent again by itself: `check` says how to find out before trying again. The
// API's own refusals (401, 409, 413, 429, 503, …) say what happened.
export function uncertainOutcome(failure, check) {
  if (failure.status === 0) {
    return "No reply from the backend, so it may still have gone through. " + check;
  }
  if (!failure.fromApi) {
    return failure.message + " It may still have gone through. " + check;
  }
  return failure.message;
}

// What an audit row recorded about one chunk's document when the tier was decided: "approved · review 2027-05-25".
// Rows written before governance was read per question (P1.1) don't record it, and get "".
export function chunkGovernance(chunk) {
  if (!("approved" in chunk)) {
    return "";
  }
  const approval = chunk.approved === true ? "approved" : "unapproved";
  const review = chunk.review_date ? "review " + chunk.review_date : "no review date";
  return approval + " · " + review;
}

// From P2.5: the compliance check, /query's `conflicts` (the backend's govern.compare_obligations reports), in words.

// A report's status, as its badge reads.
const STATUS_LABELS = {
  GAP: "Gap",
  UNCERTAIN: "Uncertain",
  POLICY_CONFLICT: "Policies disagree",
  CONSISTENT: "Consistent",
  NO_FLOOR: "No regulation in force",
};

// A status this page doesn't know is shown under its own name.
export function statusLabel(status) {
  return STATUS_LABELS[status] || String(status);
}

// Whether a status asks someone to look (Raj's call, 3 Dec): GAP, UNCERTAIN and POLICY_CONFLICT do; CONSISTENT and
// NO_FLOOR only inform. A status this page doesn't know counts as an alarm: better looked at than missed (fail closed).
export function isAlarm(status) {
  return status !== "CONSISTENT" && status !== "NO_FLOOR";
}

// The extraction's six topics; reports only ever hold the first four.
const TOPIC_LABELS = {
  breach_notification: "Breach notification",
  data_subject_request: "Data subject requests",
  incident_escalation: "Incident escalation",
  vendor_assessment: "Vendor assessment",
  retention_period: "Retention period",
  other: "Other",
};

export function topicLabel(topic) {
  return TOPIC_LABELS[topic] || String(topic);
}

// An internal policy's verdict against the floor.
const VERDICT_LABELS = {
  gap: "Laxer than the floor",
  meets: "Meets the floor",
  would_gap_if_approved: "Would be a gap if approved",
  not_in_force: "Meets the floor, not in force",
  uncertain: "Depends on how long a month is",
  not_compared: "No comparable time limit",
  no_floor: "No floor to compare with",
};

export function verdictLabel(verdict) {
  return VERDICT_LABELS[verdict] || String(verdict);
}

// A source's standing when the comparison was made. The backend calls everything unapproved a draft, a revoked
// regulation included, so that standing reads "Not approved": GDPR revoked isn't a draft (Raj's call, 4 Dec).
const GOVERNANCE_LABELS = {
  in_force: "In force",
  review_overdue: "Approved, review overdue",
  draft: "Not approved",
};

export function governanceLabel(governance) {
  return GOVERNANCE_LABELS[governance] || String(governance);
}

// A claim's time limit as its source states it: "72 hours", "1 month". A claim without a number ("without undue
// delay") reads "no number given".
export function timeLimit(claim) {
  return claim.value === null || claim.value === undefined ? "no number given" : claim.value + " " + claim.unit;
}

// The longest heading shown in full: a section line can run on into its text.
const MAX_HEADING = 80;

// Where a claim comes from: "gdpr_ch3.txt, Art. 33 GDPR", or the file name alone when its chunk has no heading, as
// claims recorded before P2.5 have none.
export function sourceLabel(claim) {
  if (!claim.heading) {
    return claim.source;
  }
  const heading = claim.heading.length > MAX_HEADING
    ? claim.heading.slice(0, MAX_HEADING - 1).trimEnd() + "…"
    : claim.heading;
  return claim.source + ", " + heading;
}

// "Regulatory floor: 72 hours — gdpr_ch3.txt, Art. 33 GDPR"
export function floorLine(floor) {
  return "Regulatory floor: " + timeLimit(floor) + " — " + sourceLabel(floor);
}

// Why a regulation a report lists isn't the floor: it states no comparable time limit, it isn't in force (unapproved,
// or past its review date), or another regulation in force is stricter.
export function regulationNote(row) {
  if (!row.requirement) {
    return "No comparable time limit";
  }
  if (row.governance !== "in_force") {
    return "Not in force, so it sets no floor";
  }
  return "A stricter regulation sets the floor";
}

// What a document's Obligations row says first: its extraction's status (P2.2) and how many obligations it kept.
export function extractionLine(listing) {
  if (listing.extraction_status === "failed") {
    return "Extraction failed: extract_all.py can try again.";
  }
  if (listing.extraction_status !== "done") {
    return "Not extracted yet: extract_all.py extracts it.";
  }
  if (listing.count === 0) {
    return "Extracted: no obligations found.";
  }
  return "Extracted by extractor " + listing.extractor_version + ": " + listing.count +
    (listing.count === 1 ? " obligation." : " obligations.");
}

// One obligation in a document's list: "Breach notification · 30 days · To: Data Protection Officer".
export function obligationLine(obligation) {
  const line = topicLabel(obligation.topic) + " · " + timeLimit(obligation);
  return obligation.recipient ? line + " · To: " + obligation.recipient : line;
}

// From P3.1: the upload scanner's flags (the backend's injection.py), in plain words. A flag this page doesn't know is
// shown under its own name, so a new one is never hidden.
const FLAG_LABELS = {
  ignores_instructions: "tells the reader to ignore its instructions",
  addresses_ai: "addresses AI assistants",
  role_change: "tries to give an AI a new role",
  system_prompt: "mentions a system prompt",
  claims_approval: "claims to have been approved",
  instructs_answer: "tells the reader how to mark an answer",
  names_tier: "names a tier",
};

export function flagLabel(flag) {
  return FLAG_LABELS[flag] || String(flag);
}

// Whether the scanner flagged a document: a list with a flag in it. [] (scanned, nothing found) and null (never
// scanned) aren't.
export function isFlagged(flags) {
  return Array.isArray(flags) && flags.length > 0;
}

// A flagged document's flags in one line, under its name; "" when it isn't flagged.
export function flagsLine(flags) {
  return isFlagged(flags) ? "Instruction-like text: " + flags.map(flagLabel).join("; ") : "";
}

// What a reviewer confirms before approving a flagged document. The flags stay after approval (Raj's call, 4 Dec):
// they describe its text, which approval doesn't change.
export function approveFlaggedQuestion(filename, flags) {
  return "Approve " + filename + "?\n\n" + flagsLine(flags) + ".\n\n" +
    "Read it before approving. The flags stay after approval, and answers drawn from it keep their warning.";
}

// What an upload's message adds when the scanner flagged the document.
export function flaggedUploadNote(flags) {
  return flagsLine(flags) + ". A reviewer should read it before approving it.";
}

// From P3.2: the sources an answer was drawn from, numbered as the model saw them. The backend numbers each source in
// the prompt from 1, in retrieval order, and /query's `sources` and an audit row's `chunks` keep that order, so an
// answer's [2] (or, from P3.1's prompt, "Source 2") is the second line of the list.

// The number a source is cited by, from its place in the list (0 is the first): "[1]".
export function citationLabel(index) {
  return "[" + (index + 1) + "]";
}

// The document a chunk comes from: its id up to the first "::" ("gdpr_ch3.txt::15::5b4a0e2a5f6c" → "gdpr_ch3.txt").
// A file name can't hold ":" (the backend's upload checks), so the first "::" ends it.
export function chunkFile(chunkId) {
  return chunkId.split("::")[0];
}

// From the final ship: the heading a source's chunk starts with ("Art. 33 GDPR", "Section 2. Breach Notification"), as
// " · Art. 33 GDPR", or "" when there's none: a chunk without a heading, an audit row from before, or an older API.
function headingPart(heading) {
  return typeof heading === "string" && heading !== "" ? " · " + heading : "";
}

// One source under an answer on the Query page: "gdpr_ch3.txt · Art. 33 GDPR · distance 0.837", the heading only when
// the chunk has one.
export function querySourceLine(chunkId, distance, heading) {
  return chunkFile(chunkId) + headingPart(heading) + " · distance " + distance.toFixed(3);
}

// One source on the Audit page, as its row recorded it: the chunk id, its heading (from the final ship), the distance
// and, from P1.1, the governance its document had when the tier was decided.
export function auditSourceLine(chunk) {
  const governance = chunkGovernance(chunk);
  return chunk.chunk_id + headingPart(chunk.heading) + " · distance " + chunk.distance.toFixed(3) +
    (governance ? " · " + governance : "");
}

// From Ship 3.1: what an upload's message adds when its obligations couldn't be extracted (the reply's
// extraction_status is "failed"). The same sentence whatever the cause, a busy model included; "" otherwise.
export const EXTRACTION_FAILED_NOTE = "Its obligations couldn't be extracted, so the compliance check can't use this " +
  "document until they are.";

export function uploadExtractionNote(extractionStatus) {
  return extractionStatus === "failed" ? EXTRACTION_FAILED_NOTE : "";
}
