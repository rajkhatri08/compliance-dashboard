// The compliance check (P2.5): /query's `conflicts`, the backend's reports on where the sources used disagree, one card
// per topic. Under the answer on the Query page, and compact on the Audit page, which shows each row's stored reports.
//
// A card describes the sources, not the answer: retrieval can bring a breach report into an access question, and a
// refused answer can still carry one. It never changes the tier. Cards come in the API's order, which is retrieval's:
// the topic whose closest passage matched the question best comes first. Nothing here sorts them.
//
// File names, headings, quotes, recipients and reason sentences come from uploaded documents, so each is only ever a
// text child here, which React escapes: never Markdown, never HTML, never an attribute. Class names come only from the
// fixed maps below. Quotes are shown exactly as stored and verified, GDPR's glued paragraph and sentence numbers
// included ("1. 1In the case…"; Raj's call, 3 Dec).
//
// Written with createElement rather than JSX, as app/markdown.js is, so that Node's test runner can load it
// (tests/conflicts.test.js).

import { createElement } from "react";
import {
  floorLine, governanceLabel, isAlarm, regulationNote, sourceLabel, statusLabel, timeLimit, topicLabel, verdictLabel,
} from "./format.js";

export const TITLE = "Compliance check of the sources used";
export const NOTE = "It compares the time limits stated in these sources, not the answer, and never changes the tier.";
export const NOTHING_TO_COMPARE = "Compliance check: no time limits to compare in the sources used.";
export const AUDIT_NOTHING_TO_COMPARE = "Compliance check: no time limits to compare";
export const AUDIT_NOT_COMPARED = "Compliance check: not compared (before P2.4)";

// Each status's badge and border colour. Alarms are red or amber, information grey; UNCERTAIN's border is dashed, as
// the plan's card has it. A status this page doesn't know is an alarm, so it gets amber. Colour is never the only
// sign: every badge says its status in words, and an alarm's border is thicker (format.isAlarm).
const BADGE = {
  GAP: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  UNCERTAIN: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300",
  POLICY_CONFLICT: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300",
  CONSISTENT: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
  NO_FLOOR: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
};
const BORDER = {
  GAP: "border-red-400 dark:border-red-700",
  UNCERTAIN: "border-dashed border-amber-500",
  POLICY_CONFLICT: "border-amber-500",
  CONSISTENT: "border-gray-300 dark:border-gray-700",
  NO_FLOOR: "border-gray-300 dark:border-gray-700",
};
const UNKNOWN_ALARM = "POLICY_CONFLICT"; // whose amber an unknown status borrows

// The verdicts that deserve a colour of their own; every other verdict is plain text.
const VERDICT_TEXT = {
  gap: "text-red-700 dark:text-red-400",
  uncertain: "text-amber-700 dark:text-amber-400",
  would_gap_if_approved: "text-amber-700 dark:text-amber-400",
};

// The classes a status is drawn with: its own, or, for a status this page doesn't know, an alarm's amber
// (format.isAlarm counts every unknown status as an alarm).
function statusStyle(map, status) {
  return map[status] || map[UNKNOWN_ALARM];
}

function badge(status) {
  return createElement("span", { className: "rounded px-2 py-0.5 text-xs font-bold " + statusStyle(BADGE, status) },
    statusLabel(status));
}

// A quote in quotation marks, exactly as stored.
function quote(text) {
  return createElement("p", { className: "border-l-2 border-gray-300 pl-2 text-gray-700 dark:border-gray-600 dark:text-gray-300" },
    "“" + text + "”");
}

function recipient(claim) {
  return claim.recipient ? createElement("p", null, "To: " + claim.recipient) : null;
}

// One source in a card: where it comes from, then its time limit, its standing and what that means here, then who its
// claim is owed to and its quote. A source with no comparable claim shows its first claim's quote.
function side(key, row, note, noteClass) {
  const claim = row.requirement || row.claims[0];
  const facts = [];
  if (row.requirement) {
    facts.push(createElement("span", { key: "limit" }, timeLimit(row.requirement)), " · ");
  }
  facts.push(
    createElement("span", { key: "standing", className: "rounded border border-gray-300 px-1 text-gray-600 dark:border-gray-600 dark:text-gray-400" },
      governanceLabel(row.governance)),
    " · ",
    createElement("span", { key: "note", className: noteClass }, note),
  );
  return createElement("div", { key, className: "space-y-1" },
    createElement("p", { className: "font-medium" }, sourceLabel(claim)),
    createElement("p", null, facts),
    recipient(claim),
    quote(claim.quote));
}

// One report: its badge and topic, the backend's reason sentence, then the floor, the other regulations and each
// internal policy. `compact` draws it smaller, for the Audit page.
export function ConflictCard({ report, compact = false }) {
  const floor = report.floor;
  const others = report.regulations.filter((row) => !floor || row.source !== floor.source);
  return createElement("div", {
    className: "space-y-2 rounded " + (isAlarm(report.status) ? "border-2 " : "border ") +
      (compact ? "p-2 text-xs " : "p-3 text-sm ") + statusStyle(BORDER, report.status),
  },
  createElement("p", { className: "flex flex-wrap items-baseline gap-2" },
    badge(report.status), createElement("span", { className: "font-bold" }, topicLabel(report.topic))),
  createElement("p", null, report.reason),
  floor && createElement("div", { className: "space-y-1" },
    createElement("p", { className: "font-medium" }, floorLine(floor)),
    recipient(floor),
    quote(floor.quote)),
  others.map((row) => side("regulation:" + row.source, row, regulationNote(row))),
  report.policies.map((row) => side("policy:" + row.source, row, verdictLabel(row.verdict), VERDICT_TEXT[row.verdict])));
}

// Under the answer on the Query page. Nothing at all from an API older than P2.4 (no `conflicts`), and one quiet line
// when the sources used state no two comparable time limits on one topic; none when no source was used.
export function ConflictPanel({ conflicts, sourcesUsed }) {
  if (!Array.isArray(conflicts)) {
    return null;
  }
  if (conflicts.length === 0) {
    return sourcesUsed ? createElement("p", { className: "mt-4 text-xs text-gray-500" }, NOTHING_TO_COMPARE) : null;
  }
  return createElement("section", { className: "mt-6 space-y-3" },
    createElement("h2", { className: "font-bold" }, TITLE),
    createElement("p", { className: "text-xs text-gray-500" }, NOTE),
    conflicts.map((report) => createElement(ConflictCard, { key: report.topic, report })));
}

// On the Audit page, for one row. A row from before P2.4 recorded no comparison (null); one with an empty list was
// compared, and nothing was comparable. Otherwise each report's badge and topic, with the cards inside, compact.
export function AuditConflicts({ conflicts }) {
  if (!Array.isArray(conflicts)) {
    return createElement("p", { className: "mt-1 text-xs text-gray-500" }, AUDIT_NOT_COMPARED);
  }
  if (conflicts.length === 0) {
    return createElement("p", { className: "mt-1 text-xs text-gray-500" }, AUDIT_NOTHING_TO_COMPARE);
  }
  return createElement("details", { className: "mt-2 text-sm" },
    createElement("summary", { className: "cursor-pointer text-gray-600 dark:text-gray-400" },
      "Compliance check:",
      conflicts.map((report) => createElement("span", { key: report.topic, className: "ml-2" },
        badge(report.status), " " + topicLabel(report.topic)))),
    createElement("div", { className: "mt-2 max-w-prose space-y-2" },
      conflicts.map((report) => createElement(ConflictCard, { key: report.topic, report, compact: true }))));
}
