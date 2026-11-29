import { assert, constantFrom, property, stringMatching } from "fast-check";
import { expect, it } from "vitest";
import { parseInviteLink, parsePastedInvite } from "./invite-link";

const host = stringMatching(/^[a-z][a-z0-9]{0,12}$/).map(
  (label) => `${label}.example`,
);

it("a parsed buzz link is an https origin and a bounded code, never credentials", () => {
  assert(
    property(
      constantFrom("join", "connect", "add-community"),
      host,
      constantFrom(
        "wss://relay.example",
        "https://relay.example/",
        "wss://user:secret@relay.example",
        "ws://relay.example",
        "https://relay.example/extra",
      ),
      stringMatching(/^[A-Za-z0-9._-]{0,40}$/),
      constantFrom("", "&extra=1", "#frag"),
      (form, _host, relay, code, tail) => {
        const parsed = parseInviteLink(
          `buzz://${form}?relay=${encodeURIComponent(relay)}&code=${encodeURIComponent(code)}${tail}`,
        );
        if (!parsed) return true;
        return (
          parsed.community === "https://relay.example" &&
          parsed.code.length <= 256 &&
          !parsed.community.includes("@") &&
          !parsed.community.startsWith("ws")
        );
      },
    ),
    { seed: 20261128, numRuns: 200 },
  );
  expect(
    parseInviteLink(
      "buzz://join?relay=wss%3A%2F%2Fuser%3Asecret%40relay.example&code=abc",
    ),
  ).toBeNull();
});

it("a pasted invite page or hostile URL cannot smuggle credentials or a non-https origin", () => {
  assert(
    property(
      host,
      stringMatching(/^[A-Za-z][A-Za-z0-9]{0,20}$/),
      (name, code) => {
        const page = parsePastedInvite(`https://${name}/invite/${code}`);
        const credential = parsePastedInvite(
          `https://user:secret@${name}/invite/${code}`,
        );
        const insecure = parsePastedInvite(`http://${name}`);
        const cleartextRelay = parsePastedInvite(`ws://${name}`);
        return (
          page?.community === `https://${name}` &&
          page.code === code &&
          credential === null &&
          insecure === null &&
          cleartextRelay === null
        );
      },
    ),
    { seed: 20261128, numRuns: 80 },
  );
});
