// Run with: npm test   (plain Node, no test framework)
// The sealed skin that rides along with an onchain hide: it opens with its key and with nothing else.
import assert from "node:assert/strict";
import { openSkin, sealSkin } from "./skinbox.ts";

let passed = 0;
const it = async (name: string, fn: () => Promise<void>) => {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
};

await it("a skin opens with its key: facing, spot, size and brush paint come back", async () => {
  const brush = Uint8Array.from({ length: 5000 }, (_, i) => (i * 31) & 255);
  const extra = { yaw: -2.5, ox: 0.2, oz: -0.25, mini: true, brush };
  const { key, blob } = await sealSkin(extra);
  assert.ok(key >= 0n && key < 1n << 128n, "the key fits an euint128");
  assert.ok((blob.length - 12 - 16) % 256 === 0 && blob.length < brush.length + 8 + 256 + 12 + 16, "sealing adds a header, padding to the next 256 bytes, a nonce and a tag");
  assert.deepEqual(await openSkin(key, blob), extra);
  assert.deepEqual(await openSkin(key, (await sealSkin()).blob), null, "another skin's bytes do not open with this key");
});

await it("no key, a wrong key or tampered bytes open nothing", async () => {
  const { key, blob } = await sealSkin({ yaw: 1, ox: 0, oz: 0, mini: false, brush: new Uint8Array([1, 2, 3]) });
  assert.equal(await openSkin(key ^ 1n, blob), null);
  assert.equal(await openSkin(0n, blob), null);
  const bent = blob.slice();
  bent[bent.length - 1] ^= 1;
  assert.equal(await openSkin(key, bent), null);
  assert.equal(await openSkin(key, new Uint8Array(0)), null);
});

await it("the sealed bytes say nothing about what is inside; wild values are clamped to the grid step", async () => {
  const a = await sealSkin({ yaw: 0, ox: 0, oz: 0, mini: false, brush: null });
  const b = await sealSkin({ yaw: 0, ox: 0, oz: 0, mini: false, brush: null });
  assert.notDeepEqual(a.blob, b.blob);
  assert.notEqual(a.key, b.key);
  const wild = await sealSkin({ yaw: 100, ox: 9, oz: -9, mini: false, brush: null });
  const back = (await openSkin(wild.key, wild.blob))!;
  assert.ok(Math.abs(back.ox) <= 0.25 && Math.abs(back.oz) <= 0.25 && Math.abs(back.yaw) <= Math.PI + 1e-3);
  assert.equal(back.brush, null);
  // a bare body and one with a little brush paint are the same size on the wire; the biggest paint still fits
  const some = await sealSkin({ yaw: 1, ox: 0.1, oz: 0, mini: true, brush: new Uint8Array(200).fill(7) });
  assert.equal(some.blob.length, a.blob.length);
  assert.deepEqual((await openSkin(some.key, some.blob))!.brush, new Uint8Array(200).fill(7));
  const most = await sealSkin({ yaw: 0, ox: 0, oz: 0, mini: false, brush: new Uint8Array(12_000).fill(3) });
  assert.ok(most.blob.length <= 12_288);
  assert.equal((await openSkin(most.key, most.blob))!.brush!.length, 12_000);
});

console.log(`\n${passed} passing (the skin)`);
