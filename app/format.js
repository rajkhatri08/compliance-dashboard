// Text the pages show, built from the API's replies. Plain functions with no React, so that Node's test runner checks
// them (tests/format.test.js).

// The steps of answering a question, in the order they run: the key in /query's timings_ms, and the name shown.
const STAGES = [
  ["retrieval", "retrieval"],
  ["governance", "governance"],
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
