import { assert, constantFrom, property, stringMatching } from "fast-check";
import { expect, it } from "vitest";
import { parsePastedInvite } from "./invite-link";

// Regression for 58116b826. Join read a bare host through communityDestination,
// which requires an explicit wss:// or https:// scheme, so `secondary.example`
// was refused. The same host is a secure relay when typed.
it("reads every bare host as that community and an empty invite code", () => {
  assert(
    property(
      stringMatching(/^[a-z][a-z0-9]{0,12}$/),
      constantFrom("example", "test", "invalid"),
      (label, tld) => {
        const host = `${label}.${tld}`;
        const parsed = parsePastedInvite(` ${host}\n`);
        return parsed?.community === `https://${host}` && parsed.code === "";
      },
    ),
    { seed: 20261128, numRuns: 100 },
  );
  expect(parsePastedInvite("secondary.example")).toEqual({
    community: "https://secondary.example",
    code: "",
  });
});
