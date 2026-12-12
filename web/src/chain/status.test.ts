// node --experimental-strip-types src/chain/status.test.ts
// The relayer status line: which relayer it asks, and what counts as fine, slow and down.
import assert from "node:assert/strict";
import { sepolia } from "@zama-fhe/sdk/chains";
import { RELAYER, relayerHealth } from "./status.ts";

// the status line asks the same relayer the SDK encrypts and decrypts through
assert.equal(RELAYER, sepolia.relayerUrl);

const answer = (ok: boolean) => (async () => ({ ok })) as unknown as typeof fetch;
const clock = (...ticks: number[]) => () => ticks.shift()!;
let asked = "";
const noting = (async (url: string) => ((asked = url), { ok: true })) as unknown as typeof fetch;

assert.equal(await relayerHealth(noting, clock(0, 900)), "ok");
assert.equal(asked, "https://relayer.testnet.zama.org/v2/keyurl");
assert.equal(await relayerHealth(answer(true), clock(0, 4001)), "slow");
assert.equal(await relayerHealth(answer(false), clock(0, 100)), "down"); // an error page
assert.equal(await relayerHealth((async () => Promise.reject(new Error("offline"))) as unknown as typeof fetch, clock(0)), "down");

console.log("status: 6 checks passed");
