import { assert, property, stringMatching } from "fast-check";
import { EditorState, TextSelection } from "prosemirror-state";
import { expect, it } from "vitest";
import { composerSchema as schema } from "./composer-document";
import { applyComposerInlineInput } from "./composer-inline-input";

function typeClosing(source: string) {
  const typed = source[source.length - 1] ?? "";
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, schema.text(source)),
  ]);
  const tr = EditorState.create({
    doc,
    selection: TextSelection.create(doc, source.length + 1),
  }).tr;
  const converted = applyComposerInlineInput(tr, typed);
  return { converted, text: tr.doc.textContent };
}

// Regression for 3b98f2bdf. A code span's delimiter was measured with /^[`~]+/,
// so a `~` after the opening backtick was deleted along with the last
// character: `~/Foo/bar` became `/Foo/ba`.
it("keeps every character of a code span whose content starts with ~", () => {
  assert(
    property(stringMatching(/^[A-Za-z0-9]{0,24}$/), (body) => {
      const inner = `~${body}`;
      const result = typeClosing(`\`${inner}\``);
      return result.converted && result.text === inner;
    }),
    { seed: 20261128, numRuns: 80 },
  );
  expect(typeClosing("`~/Foo/bar`").text).toBe("~/Foo/bar");
});

it("still converts strikethrough without eating the word", () => {
  assert(
    property(stringMatching(/^[A-Za-z0-9]{1,24}$/), (body) => {
      const result = typeClosing(`~~${body}~~`);
      return result.converted && result.text === body;
    }),
    { seed: 20261128, numRuns: 40 },
  );
});
