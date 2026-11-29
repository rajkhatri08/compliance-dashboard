// Answers come back from the model in Markdown. This draws the parts of it the answers use (measured on the
// evaluation's 105 distinct answers): paragraphs, line breaks, bullet and numbered lists, lists inside lists, **bold**,
// *italics* and `code`. Everything else is shown exactly as typed, as text: HTML, images, links, headings and
// _underscores_ (so that names like retention_policy_v1.txt stay whole).
//
// An answer can repeat text planted in an uploaded document. An image would make the browser fetch its address, which
// can carry data away, and a link can be clicked. So nothing here builds HTML from an answer: it makes only the elements
// p, br, ul, ol, li, strong, em and code, with no attribute taken from the answer, and React escapes every piece of text.
//
// Written with createElement rather than JSX, so that Node's test runner can load it (tests/markdown.test.js).

import { Fragment, createElement } from "react";

// A list item's line: its indent, its marker (*, - or +, or a number and . or )), at least one space, then its text
const LIST_ITEM = /^( *)([*+-]|(\d{1,9})[.)]) +(.*)$/;

const CODE_CLASS = "rounded bg-gray-100 px-1 font-mono text-sm dark:bg-gray-800";

// The answer as blocks, in order: {type: "paragraph", lines} or {type: "list", ordered, start, items}. Each item is
// {lines, lists}: its own lines of text, then the lists inside it. Lines are kept as written, one per line break.
function markdownBlocks(text) {
  const blocks = [];
  let paragraph = null; // the paragraph being read, if any
  let open = []; // the lists open at this line, outermost first, each with the indent of its items
  let afterBlank = false;

  for (const line of text.replace(/\r\n?/g, "\n").split("\n").map((each) => each.trimEnd())) {
    if (line === "") {
      paragraph = null; // a blank line ends a paragraph; a list goes on if its next item follows
      afterBlank = true;
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      paragraph = null; // a list may follow a line of text with no blank line between ("…as follows:\n* …")
      const ordered = item[3] !== undefined;
      addItem(blocks, open, { indent: item[1].length, ordered, number: ordered ? Number(item[3]) : null, text: item[4] });
    } else if (open.length > 0 && (!afterBlank || line.startsWith(" "))) {
      open.at(-1).list.items.at(-1).lines.push(line.trim()); // a line that goes on from the item above it
    } else {
      open = []; // a line of text after a blank line ends every open list
      if (paragraph === null) {
        paragraph = { type: "paragraph", lines: [] };
        blocks.push(paragraph);
      }
      paragraph.lines.push(line.trim());
    }
    afterBlank = false;
  }
  return blocks;
}

// Puts a list item where its indent says: in the open list at its indent, or in a new list, inside the item above it
// when it is indented further than that item, or on its own.
function addItem(blocks, open, { indent, ordered, number, text }) {
  while (open.length > 0 && open.at(-1).indent > indent) {
    open.pop(); // a list nested deeper than this item ends before it
  }
  if (open.length > 0 && open.at(-1).indent === indent && open.at(-1).list.ordered !== ordered) {
    open.pop(); // the other kind of list at the same indent: this item starts a new one
  }
  if (open.length === 0 || open.at(-1).indent < indent) {
    const list = { type: "list", ordered, start: number, items: [] };
    if (open.length > 0) {
      open.at(-1).list.items.at(-1).lists.push(list);
    } else {
      blocks.push(list);
    }
    open.push({ indent, list });
  }
  open.at(-1).list.items.push({ lines: [text], lists: [] });
}

// One line of text as parts: {text}, {code}, {strong: parts} and {em: parts}. A ** or * must touch the words it
// surrounds, with no space just inside it, so that "2 * 3 * 4" stays as it is.
function inlineParts(line) {
  const parts = [];
  let plain = "";
  let i = 0;
  while (i < line.length) {
    const found = codeAt(line, i) ?? emphasisAt(line, i, "***") ?? emphasisAt(line, i, "**") ?? emphasisAt(line, i, "*");
    if (found === null) {
      plain += line[i];
      i += 1;
      continue;
    }
    if (plain !== "") {
      parts.push({ text: plain });
      plain = "";
    }
    parts.push(found.part);
    i = found.end;
  }
  if (plain !== "") {
    parts.push({ text: plain });
  }
  return parts;
}

// `code` starting at position i, its content exactly as typed; or null
function codeAt(line, i) {
  if (line[i] !== "`") {
    return null;
  }
  const end = line.indexOf("`", i + 1);
  return end > i + 1 ? { part: { code: line.slice(i + 1, end) }, end: end + 1 } : null;
}

// Italics (*), bold (**) or both (***) opening at position i; or null if nothing there opens them, or nothing closes them
function emphasisAt(line, i, marker) {
  const start = i + marker.length;
  // The opener is a whole run of stars, and the text after it doesn't start with a space
  if (!line.startsWith(marker, i) || start >= line.length || line[start] === "*" || /\s/.test(line[start])) {
    return null;
  }
  for (let end = line.indexOf(marker, start); end !== -1; end = line.indexOf(marker, end + 1)) {
    // A closer has no space before it, and a single * must stand alone, not be part of a ** or a ***
    const alone = marker !== "*" || (line[end - 1] !== "*" && line[end + 1] !== "*");
    if (!/\s/.test(line[end - 1]) && alone) {
      const inner = inlineParts(line.slice(start, end));
      const part = marker === "*" ? { em: inner } : marker === "**" ? { strong: inner } : { strong: [{ em: inner }] };
      return { part, end: end + marker.length };
    }
  }
  return null;
}

function drawParts(parts) {
  return parts.map((part, i) => {
    if (part.strong) {
      return createElement("strong", { key: i }, drawParts(part.strong));
    }
    if (part.em) {
      return createElement("em", { key: i }, drawParts(part.em));
    }
    if (part.code !== undefined) {
      return createElement("code", { key: i, className: CODE_CLASS }, part.code);
    }
    return part.text; // text: React escapes it, so "<script>" is shown, never run
  });
}

// A paragraph's or a list item's lines, with a line break between each
function drawLines(lines) {
  return lines.flatMap((line, i) => {
    const drawn = createElement(Fragment, { key: i }, drawParts(inlineParts(line)));
    return i === 0 ? [drawn] : [createElement("br", { key: "br" + i }), drawn];
  });
}

function drawBlock(block, key) {
  if (block.type === "paragraph") {
    return createElement("p", { key }, drawLines(block.lines));
  }
  // Tailwind's reset removes list markers, so lists get them back here
  const items = block.items.map((item, i) =>
    createElement("li", { key: i }, drawLines(item.lines), item.lists.map((list, j) => drawBlock(list, j))));
  if (block.ordered) {
    // Its first number when it isn't 1, as the answer wrote it
    const start = block.start === 1 ? undefined : block.start;
    return createElement("ol", { key, className: "list-decimal space-y-1 pl-6", start }, items);
  }
  return createElement("ul", { key, className: "list-disc space-y-1 pl-6" }, items);
}

// An answer, drawn: <Markdown text={answer} />
export function Markdown({ text }) {
  return createElement("div", { className: "space-y-2" }, markdownBlocks(text).map((block, i) => drawBlock(block, i)));
}
