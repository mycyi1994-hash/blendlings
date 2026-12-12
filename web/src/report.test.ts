// node --experimental-strip-types src/report.test.ts
// The anonymous error report: what goes in it, what is cut out, and what the server keeps of it.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, scrub } from "./report.ts";

const ADDRESS = "0x98f9f7c8Bfe087B28a7E84701E6e774941f65De0";
const HANDLE = "0x" + "ab".repeat(32);

// no address, handle, hash or long number survives
assert.equal(scrub(`insufficient funds for ${ADDRESS} (tx ${HANDLE})`), "insufficient funds for 0x… (tx 0x…)");
assert.equal(scrub("key 340282366920938463463374607431768211455 is wrong"), "key … is wrong");
assert.equal(scrub("short 0x1234 and 255 stay"), "short 0x1234 and 255 stay");
assert.equal(scrub("a\n  b\tc"), "a b c");
assert.equal(scrub("x".repeat(900)).length, 300);

// a wallet refusal is the player's choice: nothing to report
assert.equal(describe("sepolia:Hide", { code: "ACTION_REJECTED", message: "user rejected action" }), null);
assert.equal(describe("sepolia:Hide", { code: 4001, message: "User denied transaction signature" }), null);
assert.equal(describe("sepolia:Look", { code: "SIGNING_REJECTED" }), null);
assert.equal(describe("page", null), null);

// a contract refusal goes by its name, with the sentence the player saw
assert.deepEqual(describe("sepolia:Hide", { code: "CALL_EXCEPTION", revert: { name: "RoomFull" }, message: `execution reverted (from ${ADDRESS})` }, "The house is full right now."), {
  at: "sepolia:Hide",
  name: "RoomFull",
  code: "CALL_EXCEPTION",
  message: "The house is full right now.",
});
// anything else: its own words, scrubbed
const plain = describe("promise", new TypeError(`cannot read ${HANDLE}`))!;
assert.deepEqual(plain, { at: "promise", name: "TypeError", code: "", message: "cannot read 0x…" });
assert.equal(describe("page", "Script error.")!.message, "Script error.");

// the server keeps only the known fields, cut to size, and cuts hex once more
const { read } = createRequire(import.meta.url)("../../api/report.js");
const kept = read(JSON.stringify({ ...plain, message: `late ${ADDRESS}\nline two`, build: "abc1234", lang: "en", screen: "390x844", ua: "u".repeat(500), extra: "dropped" }));
assert.deepEqual(Object.keys(kept), ["at", "name", "code", "message", "build", "lang", "screen", "ua"]);
assert.equal(kept.message, "late 0x… line two");
assert.equal(kept.ua.length, 160);
assert.equal(read("not json"), null);
assert.equal(read(JSON.stringify({ at: "x" })), null); // no message
assert.equal(read("x".repeat(3000)), null);
assert.equal(read(JSON.stringify([1, 2])), null);
assert.deepEqual(read({ message: "already parsed" }).message, "already parsed");

console.log("report: 21 checks passed");
