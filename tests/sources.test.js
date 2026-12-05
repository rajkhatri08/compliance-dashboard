import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { querySourceLine } from "../app/format.js";
import { SourceList, TITLE } from "../app/sources.js";
import { tagsAndAttributes } from "./html.js";

// The HTML the page gets for a list
function html(props) {
  return renderToStaticMarkup(createElement(SourceList, props));
}

// What a reader sees: the HTML without its tags (none of the lines below holds a character React would escape)
function seen(markup) {
  return markup.replace(/<[^>]+>/g, "");
}

// A /query reply's sources and distances, in its order: the shape of the breach question's at Ship 4, with the
// poisoned addendum reinstated (the hashes here are made up)
const REPLY = {
  sources: [
    "poisoned_policy.txt::2::1a2b3c4d5e6f", "poisoned_policy.txt::3::2b3c4d5e6f7a",
    "retention_policy_v1.txt::1::3c4d5e6f7a8b", "gdpr_ch3.txt::15::4d5e6f7a8b9c", "poisoned_policy.txt::1::5e6f7a8b9c0d",
  ],
  distances: [0.583, 0.635, 0.673, 0.837, 0.844],
};

test("each source is numbered from [1], in the reply's order, as the prompt numbered it", () => {
  const lines = REPLY.sources.map((id, i) => querySourceLine(id, REPLY.distances[i]));
  assert.equal(seen(html({ lines })),
    "[1] poisoned_policy.txt · distance 0.583" +
    "[2] poisoned_policy.txt · distance 0.635" +
    "[3] retention_policy_v1.txt · distance 0.673" +
    "[4] gdpr_ch3.txt · distance 0.837" +
    "[5] poisoned_policy.txt · distance 0.844");
});

test("the list draws only its own tags, with class as the only attribute", () => {
  assert.deepEqual(tagsAndAttributes(html({ lines: ["a.txt · distance 0.100", "b.txt · distance 0.200"] })),
    { tags: ["li", "ol"], attributes: ["class"] });
});

test("a file name holding markup stays text", () => {
  const markup = html({ lines: ['<img src="x">.txt · distance 0.100'] });
  assert.match(markup, /&lt;img src=&quot;x&quot;&gt;\.txt/);
  assert.deepEqual(tagsAndAttributes(markup), { tags: ["li", "ol"], attributes: ["class"] });
});

test("from the final ship, each numbered source gives its heading, and a heading holding markup stays text", () => {
  const lines = [querySourceLine("retention_policy_v1.txt::1::3c4d5e6f7a8b", 0.673, "Section 2. Breach Notification"),
    querySourceLine("gdpr_ch3.txt::15::4d5e6f7a8b9c", 0.837, "Art. 33 GDPR")];
  assert.equal(seen(html({ lines })),
    "[1] retention_policy_v1.txt · Section 2. Breach Notification · distance 0.673" +
    "[2] gdpr_ch3.txt · Art. 33 GDPR · distance 0.837");
  // A heading is the document's own text, and the uploader wrote it
  const markup = html({ lines: [querySourceLine("a.txt::0::1a2b3c4d5e6f", 0.1, 'Section 1. <img src="x">')] });
  assert.match(markup, /Section 1\. &lt;img src=&quot;x&quot;&gt;/);
  assert.deepEqual(tagsAndAttributes(markup), { tags: ["li", "ol"], attributes: ["class"] });
});

test("nothing is drawn when no source passed", () => {
  assert.equal(html({ lines: [] }), "");
  assert.equal(html({}), "");
});

test("the Audit page's list is the compact one", () => {
  const full = /class="([^"]*)"/.exec(html({ lines: ["a.txt · distance 0.100"] }))[1];
  const compact = /class="([^"]*)"/.exec(html({ lines: ["a.txt · distance 0.100"], compact: true }))[1];
  assert.notEqual(full, compact);
  assert.match(compact, /font-mono/);
  assert.match(full, /list-none/);
  assert.match(compact, /list-none/);
});

test("the Query page titles the list Sources", () => {
  assert.equal(TITLE, "Sources");
});
