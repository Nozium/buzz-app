import { expect, it } from "vitest";
import type { ChannelMessage } from "../relay/contracts";
import { replyTree } from "./reply-tree";

function row(
  id: string,
  replyParentId: string | undefined,
  failure: "no" | "caption" | "edited",
): ChannelMessage {
  const message: ChannelMessage = {
    id,
    replyParentId,
    channelId: "c",
    authorId: "author",
    content: id,
    createdAt: 1,
    mentions: [],
    attachments:
      failure === "edited"
        ? [
            {
              url: "https://example.com/a.png",
              kind: "image",
              mime: "image/png",
            },
          ]
        : [],
    reactions: [],
    participants: [],
    replyCount: 0,
  };
  if (failure === "no") return message;
  return {
    ...message,
    notice: "execution-failure",
    ...(failure === "edited" ? { edited: true } : {}),
  };
}

function expectForest(rows: readonly ChannelMessage[]) {
  const tree = replyTree(rows, "root");
  const seen = new Set<ChannelMessage>();
  for (const group of tree.children.values()) {
    let previous = -1;
    for (const entry of group) {
      expect(seen.has(entry)).toBe(false);
      seen.add(entry);
      const index = rows.indexOf(entry);
      expect(index).toBeGreaterThan(previous);
      previous = index;
    }
  }
  expect(seen.size).toBe(rows.length);
  for (const [id, parent] of tree.parents) {
    expect(tree.parents.has(parent)).toBe(false);
    expect(tree.ancestors(id)).toEqual([parent]);
  }
}

function everyParentMap(
  ids: readonly string[],
  failures: readonly ("no" | "caption" | "edited")[],
) {
  const parents = ["", "root", ...ids];
  const maps = parents.length ** ids.length;
  const masks = failures.length ** ids.length;
  for (let mask = 0; mask < masks; mask++) {
    const kind: ("no" | "caption" | "edited")[] = [];
    let mode = mask;
    for (let i = 0; i < ids.length; i++) {
      kind.push(failures[mode % failures.length] ?? "no");
      mode = Math.floor(mode / failures.length);
    }
    for (let i = 0; i < maps; i++) {
      const rows: ChannelMessage[] = [];
      let value = i;
      for (let n = 0; n < ids.length; n++) {
        const id = ids[n];
        if (!id) continue;
        const parent = parents[value % parents.length];
        value = Math.floor(value / parents.length);
        rows.push(row(id, parent === "" ? undefined : parent, kind[n] ?? "no"));
      }
      expectForest(rows);
    }
  }
}

it("places every 3-row forest once, in order, at most one level deep", () => {
  everyParentMap(["a", "b", "c"], ["no", "caption", "edited"]);
});

it("places every 4-row ordinary forest once, in order, at most one level deep", () => {
  everyParentMap(["a", "b", "c", "d"], ["no"]);
});
