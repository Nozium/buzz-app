import { assert, constantFrom, property, stringMatching } from "fast-check";
import { describe, expect, it } from "vitest";
import type { EventData } from "../relay/events";
import { foldMessages } from "../relay/fold";
import { profileTarget } from "../profiles/target";
import { messageEditText } from "./message-edit";

const author = "a".repeat(64);
const person = "b".repeat(64);
const profiles = new Map([[person, { id: person, name: "Sam" }]]);
const literalAround = [
  (name: string) => `[ref]: https://example.com "Ask @${name}"`,
  (name: string) => `<!-- @${name} -->`,
  (name: string) => `<span title="@${name}">Hi</span>`,
  (name: string) => `[ref]: <https://example.com/a @${name}>`,
] as const;

function edited(content: string) {
  const row = foldMessages("room", author, [
    {
      id: "c".repeat(64),
      pubkey: author,
      kind: 9,
      created_at: 1,
      content,
      tags: [
        ["h", "room"],
        ["p", person],
      ],
    } satisfies EventData,
  ])[0];
  if (!row) throw new Error("missing row");
  return messageEditText(row, profiles);
}

// Regression for a2bc47f5d. Edit linked every @name profileMentionParts
// found, including names inside reference titles and HTML, which the
// timeline leaves as written.
describe("edit leaves names inside literal Markdown unchanged", () => {
  it("replaces only the name outside the literal", () => {
    const linked = `[@Sam](${profileTarget(person)})`;
    assert(
      property(
        constantFrom(...literalAround),
        stringMatching(/^[A-Za-z]{1,12}$/),
        (template, prefix) => {
          const literal = template("Sam");
          const content = `<b>@Sam</b>\n\n${prefix}\n\n${literal}`;
          return (
            edited(content) === `<b>${linked}</b>\n\n${prefix}\n\n${literal}`
          );
        },
      ),
      { seed: 20261128, numRuns: 40 },
    );
    expect(edited(`<b>@Sam</b>\n\nHi\n\n<span title="@Sam">Hi</span>`)).toBe(
      `<b>${linked}</b>\n\nHi\n\n<span title="@Sam">Hi</span>`,
    );
  });
});
