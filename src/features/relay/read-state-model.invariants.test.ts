import { assert, property, stringMatching, uniqueArray } from "fast-check";
import { expect, it } from "vitest";
import {
  EMPTY_READ_STATE,
  READ_STATE_KEYS,
  READ_STATE_MAX,
  READ_STATE_PLAINTEXT_BYTES,
  changeOverride,
  mergeReadStates,
  overrideActive,
  packReadState,
  readVersion,
  uint32,
  type ReadState,
} from "./read-state-model";

function state(
  frontiers: Readonly<Record<string, number>>,
  overrides: ReadState["overrides"] = {},
): ReadState {
  return { frontiers, overrides };
}

it("merge is pointwise max: commutative, idempotent, and not a rewind", () => {
  const frontierValues = [0, 1, 2, 3];
  const keys = ["a", "b"] as const;
  const frontiers: Record<string, number>[] = [];
  const total = frontierValues.length ** keys.length;
  for (let i = 0; i < total; i++) {
    const next: Record<string, number> = {};
    let value = i;
    for (const key of keys) {
      const choice = frontierValues[value % frontierValues.length] ?? 0;
      value = Math.floor(value / frontierValues.length);
      if (choice !== 0) next[key] = choice;
    }
    frontiers.push(next);
  }
  const overrideFields = [0, 1, 2];
  const overrides = overrideFields.flatMap((set) =>
    overrideFields.flatMap((clear) =>
      overrideFields.map((baseline) => ({ m: { set, clear, baseline } })),
    ),
  );
  const specMax = (left: number | undefined, right: number | undefined) => {
    if (left === undefined) return right;
    if (right === undefined) return left;
    return Math.max(left, right);
  };
  for (const left of frontiers) {
    for (const right of frontiers) {
      const forward = mergeReadStates(state(left), state(right));
      const backward = mergeReadStates(state(right), state(left));
      expect(forward.frontiers).toEqual(backward.frontiers);
      expect(mergeReadStates(state(left), state(left)).frontiers).toEqual(left);
      for (const key of keys) {
        const merged = forward.frontiers[key];
        const expected = specMax(left[key], right[key]);
        expect(merged).toBe(expected);
      }
    }
  }
  for (const left of overrides) {
    for (const right of overrides) {
      const forward = mergeReadStates(state({}, left), state({}, right))
        .overrides.m;
      const backward = mergeReadStates(state({}, right), state({}, left))
        .overrides.m;
      expect(forward).toEqual(backward);
      expect(forward).toEqual({
        set: Math.max(left.m?.set ?? 0, right.m?.set ?? 0),
        clear: Math.max(left.m?.clear ?? 0, right.m?.clear ?? 0),
        baseline: Math.max(left.m?.baseline ?? 0, right.m?.baseline ?? 0),
      });
    }
  }
  const many = Object.fromEntries(
    Array.from({ length: READ_STATE_KEYS + 1 }, (_, index) => [`k${index}`, 1]),
  );
  expect(() => mergeReadStates(state(many))).toThrow(/capacity/);
});

it("a later unread mark does not rewind an already merged baseline", () => {
  const marked = changeOverride(EMPTY_READ_STATE, "channel", true, 10);
  const later = changeOverride(marked, "channel", true, 4);
  expect(later.overrides.channel?.baseline).toBe(10);
  expect(later.overrides.channel?.set).toBeGreaterThan(
    marked.overrides.channel?.set ?? 0,
  );
  expect(overrideActive(later.overrides.channel, 10)).toBe(true);
  const cleared = changeOverride(later, "channel", false, 10);
  expect(overrideActive(cleared.overrides.channel, 10)).toBe(false);
});

it("readVersion is max(now, previous + 1) exactly inside the 60s uint32 window", () => {
  const spec = (now: number, previous: number) => {
    const next = Math.max(now, previous + 1);
    if (!uint32(next) || next > now + 60) return undefined;
    return next;
  };
  for (let now = 0; now <= 80; now++) {
    for (let previous = 0; previous <= 160; previous++) {
      const expected = spec(now, previous);
      if (expected === undefined) {
        expect(() => readVersion(now, previous)).toThrow(/clock/);
      } else {
        expect(readVersion(now, previous)).toBe(expected);
      }
    }
  }
  expect(readVersion(READ_STATE_MAX, READ_STATE_MAX - 1)).toBe(READ_STATE_MAX);
  expect(() => readVersion(READ_STATE_MAX, READ_STATE_MAX)).toThrow(/clock/);
  expect(() => readVersion(0, READ_STATE_MAX)).toThrow(/clock/);
});

it("packs every frontier into some slot without exceeding the plaintext budget", () => {
  const encoder = new TextEncoder();
  assert(
    property(
      stringMatching(/^[a-z]{1,8}$/),
      uniqueArray(stringMatching(/^[a-z]{1,6}$/), {
        minLength: 1,
        maxLength: 6,
      }),
      (clientId, keys) => {
        const frontiers = Object.fromEntries(
          keys.map((key, index) => [key, index + 1]),
        );
        let minted = 0;
        const plans = packReadState(clientId, frontiers, [], () => {
          minted += 1;
          return `slot${minted}`;
        });
        const packed = plans.flatMap((plan) => Object.keys(plan.frontiers));
        if (packed.length !== keys.length) return false;
        if (new Set(packed).size !== keys.length) return false;
        return plans.every((plan) => {
          const contexts = Object.fromEntries(
            Object.entries(plan.frontiers).sort(([left], [right]) =>
              left < right ? -1 : left > right ? 1 : 0,
            ),
          );
          const bytes = encoder.encode(
            JSON.stringify({ v: 1, client_id: clientId, contexts }),
          ).byteLength;
          return bytes <= READ_STATE_PLAINTEXT_BYTES;
        });
      },
    ),
    { seed: 20261128, numRuns: 50 },
  );
});
