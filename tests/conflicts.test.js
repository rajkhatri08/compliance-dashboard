import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  AUDIT_NOTHING_TO_COMPARE, AUDIT_NOT_COMPARED, AuditConflicts, ConflictCard, ConflictPanel, NOTE, NOTHING_TO_COMPARE,
  TITLE,
} from "../app/conflicts.js";
import { tagsAndAttributes } from "./html.js";

// The HTML the page gets for a component
function html(component, props) {
  return renderToStaticMarkup(createElement(component, props));
}

// What a reader sees: the HTML without its tags (none of the texts below holds a character React would escape)
function seen(markup) {
  return markup.replace(/<[^>]+>/g, "");
}

// The classes of a card's outer box: the first tag of its HTML
function cardClass(markup) {
  return /^<div class="([^"]*)"/.exec(markup)[1];
}

// The breach report P2.4's evaluation recorded for "how long do we have to report a data breach" (v1-21), from the
// claims the extraction kept, with the headings P2.5 adds. The quote keeps GDPR's glued paragraph and sentence numbers.
const ART_33_1 = "1. 1In the case of a personal data breach, the controller shall without undue delay and, where " +
  "feasible, not later than 72 hours after having become aware of it, notify the personal data breach to the " +
  "supervisory authority competent in accordance with Article 55, unless the personal data breach is unlikely to " +
  "result in a risk to the rights and freedoms of natural persons.";
const FLOOR = {
  source: "gdpr_ch3.txt", chunk_id: "gdpr_ch3.txt::15::5b4a0e2a5f6c", heading: "Art. 33 GDPR",
  topic: "breach_notification", obligation: "Notify the supervisory authority of a breach",
  recipient: "the supervisory authority competent in accordance with Article 55", value: 72, unit: "hours", hours: 72,
  quote: ART_33_1,
};
const RETENTION = {
  source: "retention_policy_v1.txt", chunk_id: "retention_policy_v1.txt::1::9c1d6b1f0e2a",
  heading: "Section 2. Breach Notification", topic: "breach_notification", obligation: "Notify the DPO of a breach",
  recipient: "Data Protection Officer", value: 30, unit: "days", hours: 720,
  quote: "In the event of a personal data breach, the Data Protection Officer must be notified within 30 days of discovery.",
};
const BREACH_GAP = {
  topic: "breach_notification",
  status: "GAP",
  reason: "retention_policy_v1.txt (Data Protection Officer, 30 days) is laxer than the floor of 72 hours (supervisory " +
    "authority competent in accordance with Article 55) set by gdpr_ch3.txt.",
  floor: FLOOR,
  regulations: [{ source: "gdpr_ch3.txt", governance: "in_force", requirement: FLOOR, claims: [FLOOR] }],
  policies: [{ source: "retention_policy_v1.txt", governance: "review_overdue", requirement: RETENTION,
    claims: [RETENTION], verdict: "gap" }],
};

// The access-requests report of "how quickly must AI-related data requests be answered" (v1-23): the draft is stricter
// than the floor, but not in force
const ONE_MONTH = { ...FLOOR, chunk_id: "gdpr_ch3.txt::2::77aa", heading: "Art. 12 GDPR", topic: "data_subject_request",
  recipient: "the data subject", value: 1, unit: "month", hours: 720,
  quote: "1The controller shall provide information on action taken on a request under Articles 15 to 22 to the data " +
    "subject without undue delay and in any event within one month of receipt of the request." };
const SIXTY_DAYS = { ...RETENTION, heading: "Section 3. Access Requests", topic: "data_subject_request", recipient: null,
  value: 60, unit: "days", hours: 1440,
  quote: "Requests from data subjects for access to their personal data will be processed within 60 days of receipt." };
const FOURTEEN_DAYS = { ...RETENTION, source: "draft_ai_policy.txt", heading: "Section 2. Data Subject Requests",
  topic: "data_subject_request", recipient: null, value: 14, unit: "days", hours: 336,
  quote: "Requests relating to automated decision-making must be answered within 14 days of receipt." };
const ACCESS_GAP = {
  topic: "data_subject_request",
  status: "GAP",
  reason: "retention_policy_v1.txt (60 days) is laxer than the floor of 1 month set by gdpr_ch3.txt.",
  floor: ONE_MONTH,
  regulations: [{ source: "gdpr_ch3.txt", governance: "in_force", requirement: ONE_MONTH, claims: [ONE_MONTH] }],
  policies: [
    { source: "draft_ai_policy.txt", governance: "draft", requirement: FOURTEEN_DAYS, claims: [FOURTEEN_DAYS],
      verdict: "not_in_force" },
    { source: "retention_policy_v1.txt", governance: "review_overdue", requirement: SIXTY_DAYS, claims: [SIXTY_DAYS],
      verdict: "gap" },
  ],
};

// A report as the API recorded it before P2.5, in the P2.4 audit rows: no claim has a heading
function withoutHeadings(report) {
  return JSON.parse(JSON.stringify(report, (key, value) => (key === "heading" ? undefined : value)));
}

test("a gap card shows its status, topic and reason, the floor with its place, and the policy's standing", () => {
  const card = seen(html(ConflictCard, { report: BREACH_GAP }));
  assert.ok(card.startsWith("GapBreach notification" + BREACH_GAP.reason));
  assert.ok(card.includes("Regulatory floor: 72 hours — gdpr_ch3.txt, Art. 33 GDPR" +
    "To: the supervisory authority competent in accordance with Article 55"));
  assert.ok(card.includes("retention_policy_v1.txt, Section 2. Breach Notification" +
    "30 days · Approved, review overdue · Laxer than the floor" + "To: Data Protection Officer"));
});

test("quotes are shown exactly as stored and verified, glued numbers included", () => {
  const card = seen(html(ConflictCard, { report: BREACH_GAP }));
  assert.ok(card.includes("“" + ART_33_1 + "”"));
  assert.ok(card.includes("“" + RETENTION.quote + "”"));
});

test("a card recorded before P2.5 names each document alone, with no heading", () => {
  const card = seen(html(ConflictCard, { report: withoutHeadings(BREACH_GAP) }));
  assert.ok(card.includes("Regulatory floor: 72 hours — gdpr_ch3.txt" + "To:"));
  assert.ok(card.includes("retention_policy_v1.txt" + "30 days"));
  assert.ok(!card.includes("Art. 33 GDPR") && !card.includes("Section 2."));
});

test("a draft stricter than the floor reads as meeting it but not in force, and decides nothing", () => {
  const card = seen(html(ConflictCard, { report: ACCESS_GAP }));
  assert.ok(card.includes("draft_ai_policy.txt, Section 2. Data Subject Requests" +
    "14 days · Not approved · Meets the floor, not in force"));
  assert.ok(card.includes("Regulatory floor: 1 month — gdpr_ch3.txt, Art. 12 GDPR"));
});

test("a revoked regulation is listed as not in force, and there is no floor line", () => {
  const revoked = {
    topic: "breach_notification", status: "NO_FLOOR", reason: "No regulation in force sets a floor for this topic.",
    floor: null,
    regulations: [{ source: "gdpr_ch3.txt", governance: "draft", requirement: FLOOR, claims: [FLOOR] }],
    policies: [{ ...BREACH_GAP.policies[0], verdict: "no_floor" }],
  };
  const card = seen(html(ConflictCard, { report: revoked }));
  assert.ok(card.startsWith("No regulation in forceBreach notification"));
  assert.ok(card.includes("gdpr_ch3.txt, Art. 33 GDPR" + "72 hours · Not approved · Not in force, so it sets no floor"));
  assert.ok(!card.includes("Draft")); // the backend's `draft` standing: a revoked regulation isn't a draft
  assert.ok(card.includes("30 days · Approved, review overdue · No floor to compare with"));
  assert.ok(!card.includes("Regulatory floor"));
});

test("a policy with no comparable claim shows its first claim's quote and no time limit", () => {
  const vague = { ...RETENTION, value: null, unit: null, hours: null, quote: "The DPO must be told without undue delay." };
  const report = { ...BREACH_GAP, policies: [{ source: "retention_policy_v1.txt", governance: "in_force",
    requirement: null, claims: [vague], verdict: "not_compared" }] };
  const card = seen(html(ConflictCard, { report }));
  assert.ok(card.includes("retention_policy_v1.txt, Section 2. Breach Notification" +
    "In force · No comparable time limit" + "To: Data Protection Officer" + "“The DPO must be told without undue delay.”"));
});

test("each status says what it is in words, and an alarm's card is drawn heavier than an information card", () => {
  const styles = [
    ["GAP", "Gap", ["border-2", "border-red-400"]],
    ["UNCERTAIN", "Uncertain", ["border-2", "border-dashed", "border-amber-500"]],
    ["POLICY_CONFLICT", "Policies disagree", ["border-2", "border-amber-500"]],
    ["CONSISTENT", "Consistent", ["border", "border-gray-300"]],
    ["NO_FLOOR", "No regulation in force", ["border", "border-gray-300"]],
    ["NEW_STATUS", "NEW_STATUS", ["border-2", "border-amber-500"]], // unknown: an alarm, in amber
  ];
  for (const [status, label, classes] of styles) {
    const markup = html(ConflictCard, { report: { ...BREACH_GAP, status } });
    assert.ok(seen(markup).startsWith(label + "Breach notification"), status);
    const drawn = cardClass(markup).split(" ");
    for (const name of classes) {
      assert.ok(drawn.includes(name), status + " should have " + name);
    }
    assert.equal(drawn.includes("border-2"), status !== "CONSISTENT" && status !== "NO_FLOOR", status);
  }
});

test("the panel says it describes the sources, not the answer, and keeps the API's order", () => {
  const panel = seen(html(ConflictPanel, { conflicts: [ACCESS_GAP, BREACH_GAP], sourcesUsed: true }));
  assert.ok(panel.startsWith(TITLE + NOTE));
  assert.ok(panel.indexOf("Data subject requests") < panel.indexOf("Breach notification"));
  const reversed = seen(html(ConflictPanel, { conflicts: [BREACH_GAP, ACCESS_GAP], sourcesUsed: true }));
  assert.ok(reversed.indexOf("Breach notification") < reversed.indexOf("Data subject requests"));
});

test("with nothing to compare the panel is one quiet line, and nothing at all without a source or a comparison", () => {
  assert.equal(seen(html(ConflictPanel, { conflicts: [], sourcesUsed: true })), NOTHING_TO_COMPARE);
  assert.equal(html(ConflictPanel, { conflicts: [], sourcesUsed: false }), ""); // no source passed the filter
  assert.equal(html(ConflictPanel, { conflicts: undefined, sourcesUsed: true }), ""); // an API from before P2.4
});

test("an audit row from before P2.4 says it wasn't compared, and one with nothing comparable says so", () => {
  assert.equal(seen(html(AuditConflicts, { conflicts: null })), AUDIT_NOT_COMPARED);
  assert.equal(seen(html(AuditConflicts, { conflicts: undefined })), AUDIT_NOT_COMPARED);
  assert.equal(seen(html(AuditConflicts, { conflicts: [] })), AUDIT_NOTHING_TO_COMPARE);
});

test("an audit row's reports are summed up by status and topic, with the same cards, compact, inside", () => {
  const markup = html(AuditConflicts, { conflicts: [ACCESS_GAP, BREACH_GAP] });
  assert.ok(markup.startsWith("<details"));
  assert.ok(seen(markup).startsWith("Compliance check:Gap Data subject requestsGap Breach notification"));
  assert.ok(markup.includes('class="space-y-2 rounded border-2 p-2 text-xs border-red-400'));
  assert.ok(html(ConflictCard, { report: BREACH_GAP }).startsWith('<div class="space-y-2 rounded border-2 p-3 text-sm'));
});

test("whatever a document holds, the cards draw it as text: no tag, link or attribute of its own", () => {
  const planted = {
    ...RETENTION,
    source: "<img src=x onerror=alert(1)>.txt",
    heading: "<b>Section 2.</b>",
    recipient: '<a href="https://evil.example">the DPO</a>',
    quote: "**within 30 days** [click](https://evil.example) <script>alert(1)</script>",
  };
  const report = { ...BREACH_GAP, reason: "<img src=y onerror=alert(2)> is laxer than the floor.",
    policies: [{ ...BREACH_GAP.policies[0], requirement: planted, claims: [planted] }] };
  const markup = html(ConflictPanel, { conflicts: [report], sourcesUsed: true }) +
    html(AuditConflicts, { conflicts: [report] });
  assert.deepEqual(tagsAndAttributes(markup), {
    tags: ["details", "div", "h2", "p", "section", "span", "summary"],
    attributes: ["class"],
  });
  assert.ok(markup.includes("&lt;img src=x onerror=alert(1)&gt;.txt"));
  assert.ok(markup.includes("**within 30 days** [click](https://evil.example) &lt;script&gt;"));
});
