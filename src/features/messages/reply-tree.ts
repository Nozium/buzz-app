import type { ChannelMessage } from "../relay/contracts";

/**
 * A forest of the available history, never a claim that all parents were loaded.
 * Branches are one level deep: a reply to a nested reply joins its branch, in
 * order, so continuing a conversation never drifts further in.
 *
 * Each row has one parent link, so the cycle check and the lift to the branch
 * root are memoized. A chain of replies is linear in the row count and matches
 * walking every ancestor list from scratch.
 */
export function replyTree(rows: readonly ChannelMessage[], rootId?: string) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const parentOf = (row: ChannelMessage | undefined) => {
    const parent = row?.replyParentId;
    // Automatic failures are captions on their request's displayed level.
    // Keep signed ancestry intact for links, replies, and request attribution.
    if (
      row?.notice === "execution-failure" &&
      !row.edited &&
      !row.attachments.length
    ) {
      const request = byId.get(parent ?? "");
      return request ? request.replyParentId : parent;
    }
    return parent;
  };
  const nextOf = new Map<string, string | undefined>();
  for (const row of rows) {
    const next = parentOf(row);
    nextOf.set(row.id, next && byId.has(next) ? next : undefined);
  }
  const color = new Map<string, 0 | 1 | 2>();
  const onCycle = new Set<string>();
  for (const row of rows) {
    const stack: string[] = [];
    let id: string | undefined = row.id;
    while (id && (color.get(id) ?? 0) === 0) {
      color.set(id, 1);
      stack.push(id);
      id = nextOf.get(id);
    }
    if (id && color.get(id) === 1) {
      const at = stack.indexOf(id);
      for (let i = at < 0 ? 0 : at; i < stack.length; i++) {
        const node = stack[i];
        if (node) onCycle.add(node);
      }
    }
    for (const node of stack) color.set(node, 2);
  }
  const reaches = new Map<string, boolean>();
  const reachesCycle = (start: string) => {
    const known = reaches.get(start);
    if (known !== undefined) return known;
    const path: string[] = [];
    let id: string | undefined = start;
    while (id && !reaches.has(id) && !onCycle.has(id)) {
      path.push(id);
      id = nextOf.get(id);
    }
    const bad = Boolean(id && (onCycle.has(id) || reaches.get(id) === true));
    for (const node of path) reaches.set(node, bad);
    return bad;
  };
  const lifted = new Map<string, string>();
  const lift = (start: string) => {
    const known = lifted.get(start);
    if (known) return known;
    const path: string[] = [];
    const seen = new Set<string>();
    let id = start;
    let cyclic = false;
    for (;;) {
      const cached = lifted.get(id);
      if (cached) {
        id = cached;
        break;
      }
      if (seen.has(id)) {
        cyclic = true;
        break;
      }
      seen.add(id);
      path.push(id);
      const raw = parentOf(byId.get(id));
      if (!raw || raw === rootId || !byId.has(raw)) break;
      id = raw;
    }
    if (cyclic) return undefined;
    for (const node of path) lifted.set(node, id);
    return id;
  };
  const parents = new Map<string, string>();
  const children = new Map<string | undefined, ChannelMessage[]>();
  for (const row of rows) {
    const immediate = parentOf(row);
    const filtered =
      immediate && immediate !== rootId && byId.has(immediate)
        ? immediate
        : undefined;
    const parent =
      filtered && !reachesCycle(filtered) ? lift(filtered) : undefined;
    if (parent) parents.set(row.id, parent);
    const siblings = children.get(parent) ?? [];
    siblings.push(row);
    children.set(parent, siblings);
  }
  return {
    children,
    parents,
    ancestors(id: string) {
      const result: string[] = [];
      let parent = parents.get(id);
      while (parent) {
        result.push(parent);
        parent = parents.get(parent);
      }
      return result;
    },
  };
}
