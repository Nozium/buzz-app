/**
 * Hot-path benchmark for replyTree: a thread whose replies form one chain.
 * ThreadPanel rebuilds this forest when reply history changes. The chain is
 * the expensive shape (each row walks its ancestors). Flat history is the
 * control. Not a test: it prints one JSON line and does not assert a budget.
 */
import { replyTree } from "../src/features/messages/reply-tree.ts";
import type { ChannelMessage } from "../src/features/relay/contracts.ts";

function row(id: string, replyParentId?: string): ChannelMessage {
  return {
    id,
    replyParentId,
    channelId: "c",
    authorId: "author",
    content: id,
    createdAt: 1,
    mentions: [],
    attachments: [],
    reactions: [],
    participants: [],
    replyCount: 0,
  };
}

function chain(n: number): ChannelMessage[] {
  const rows: ChannelMessage[] = [row("m0", "root")];
  for (let i = 1; i < n; i++) rows.push(row(`m${i}`, `m${i - 1}`));
  return rows;
}

function flat(n: number): ChannelMessage[] {
  return Array.from({ length: n }, (_, i) => row(`m${i}`, "root"));
}

function time(rows: ChannelMessage[]) {
  const start = performance.now();
  const tree = replyTree(rows, "root");
  const ms = performance.now() - start;
  // Touch the result so a future optimizer cannot delete the call.
  let nodes = 0;
  for (const group of tree.children.values()) nodes += group.length;
  if (nodes !== rows.length) throw new Error(`lost rows: ${nodes}`);
  return ms;
}

const n = Number(process.argv[2] ?? 4000);
const repeats = Number(process.argv[3] ?? 3);
const samples = {
  chain: Array.from({ length: repeats }, () => time(chain(n))),
  flat: Array.from({ length: repeats }, () => time(flat(n))),
};
const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
console.log(
  JSON.stringify({
    n,
    repeats,
    samples,
    medianMs: { chain: median(samples.chain), flat: median(samples.flat) },
  }),
);
