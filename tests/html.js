// What the tests check in the HTML a component draws (tests/markdown.test.js, tests/conflicts.test.js).

// The tags and attribute names in the HTML. React writes a "<" from the text as "&lt;", so every "<" here is a tag.
export function tagsAndAttributes(markup) {
  const tags = new Set();
  const attributes = new Set();
  for (const [, name, rest] of markup.matchAll(/<\/?([a-z0-9]+)([^>]*)>/g)) {
    tags.add(name);
    for (const [, attribute] of rest.matchAll(/([a-z-]+)="/g)) {
      attributes.add(attribute);
    }
  }
  return { tags: [...tags].sort(), attributes: [...attributes].sort() };
}
