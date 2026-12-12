// node --experimental-strip-types src/chain/rpc.test.ts
// The backup order for reads from public nodes: the next node is asked when one fails or stays silent.
import assert from "node:assert/strict";
import { firstToAnswer } from "./rpc.ts";

const never = () => new Promise<string>(() => {});
const fail = (why: string) => () => Promise.reject(new Error(why));
const say = (s: string) => () => Promise.resolve(s);
const run = <T>(nodes: (() => Promise<T>)[], ms = 30, start = 0) => firstToAnswer(nodes, (n) => n(), ms, start);

// the first node answers: nobody else is asked
let asked = 0;
const counted = (s: string) => () => (asked++, Promise.resolve(s));
assert.deepEqual(await run([counted("a"), counted("b")]), { value: "a", at: 0 });
assert.equal(asked, 1);

// a node that fails, then one that stays silent: the third answers
assert.deepEqual(await run([fail("down"), never, say("c")]), { value: "c", at: 2 });

// the read starts at the node that answered last time, and wraps around
assert.deepEqual(await run([say("a"), fail("down"), fail("down")], 30, 1), { value: "a", at: 0 });
assert.deepEqual(await run([say("a"), say("b"), say("c")], 30, 2), { value: "c", at: 2 });

// nobody answers: the last failure comes out
await assert.rejects(run([fail("one"), fail("two")]), /two/);
await assert.rejects(run([fail("one"), never]), /too long/);
await assert.rejects(run([]), /No Sepolia node/);

// a slow answer inside the patience still counts
const slow = () => new Promise<string>((ok) => setTimeout(() => ok("late"), 20));
assert.deepEqual(await run([slow, say("b")], 200), { value: "late", at: 0 });

console.log("rpc: 9 checks passed");
