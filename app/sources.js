// The sources an answer was drawn from (P3.2), numbered as the model saw them: under the answer on the Query page, and
// in each row's "Answer and sources" on the Audit page. The backend numbers each source in the prompt from 1, in
// retrieval order, and the list keeps the API's order, so an answer's [2] is the line marked [2]. Nothing here sorts.
//
// A line holds a file name, which the uploader chose, so it is only ever a text child here, which React escapes: never
// Markdown, never HTML, never an attribute. Class names come only from the fixed strings below.
//
// Written with createElement rather than JSX, as app/conflicts.js is, so that Node's test runner can load it
// (tests/sources.test.js).

import { createElement } from "react";
import { citationLabel } from "./format.js";

export const TITLE = "Sources";

// The list's numbers are the "[1]" written into each line, so the browser's own markers are turned off.
const LIST_CLASS = {
  full: "mt-1 list-none text-sm text-gray-700 dark:text-gray-300",
  compact: "mt-2 list-none text-xs text-gray-500 font-mono",
};

// `lines` are the sources' text lines in the API's order (format.querySourceLine, format.auditSourceLine). Nothing is
// drawn for an answer without sources: no source passed the relevance filter.
export function SourceList({ lines, compact = false }) {
  if (!lines || lines.length === 0) {
    return null;
  }
  return createElement(
    "ol",
    { className: compact ? LIST_CLASS.compact : LIST_CLASS.full },
    lines.map((line, index) => createElement("li", { key: index }, citationLabel(index) + " " + line)),
  );
}
