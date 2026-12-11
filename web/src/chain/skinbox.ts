// The "skin" that travels with an onchain hide: everything about a hider that is only for the eye (exact stance,
// size, free-hand brush paint). The contract never reads it, so it is not FHE data: it is sealed here with a fresh
// AES-GCM key, the sealed bytes ride in the Hid event, and the key itself goes onchain FHE-encrypted. Whoever the
// contract lets decrypt the key (the hider, seekers who paid to look, everyone after a catch) can open the skin.
import { NO_EXTRA, type Extra } from "../game/kit.ts";

const VERSION = 2;
const HEADER = 8;
/** Skins are padded to a multiple of this, so the sealed bytes (public, in the Hid event) say little about how much
 *  brush paint a hider used. */
const BUCKET = 256;
const IV = 12;
const subtle = () => globalThis.crypto.subtle;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : 0));

/** 16 key bytes as the number the contract stores (big-endian), and back. */
const toBig = (b: Uint8Array) => b.reduce((n, x) => (n << 8n) | BigInt(x), 0n);
const fromBig = (n: bigint) => Uint8Array.from({ length: 16 }, (_, i) => Number((n >> BigInt(8 * (15 - i))) & 0xffn));
const aes = (key: bigint, use: KeyUsage) => subtle().importKey("raw", fromBig(key), "AES-GCM", false, [use]);

/** version, flags (bit 0: mini), facing (radians * 10000, int16), offset inside the grid step (metres * 400, int8
 *  each), the brush paint's length (uint16), the packed brush paint, then zeros up to the next bucket. */
function encode(e: Extra): Uint8Array {
  const brush = e.brush && e.brush.length <= 0xffff ? e.brush : new Uint8Array(0);
  const out = new Uint8Array(Math.ceil((HEADER + brush.length) / BUCKET) * BUCKET);
  const v = new DataView(out.buffer);
  out[0] = VERSION;
  out[1] = e.mini ? 1 : 0;
  v.setInt16(2, Math.round(clamp(Math.atan2(Math.sin(e.yaw), Math.cos(e.yaw)), -Math.PI, Math.PI) * 10000), true);
  v.setInt8(4, Math.round(clamp(e.ox, -0.25, 0.25) * 400));
  v.setInt8(5, Math.round(clamp(e.oz, -0.25, 0.25) * 400));
  v.setUint16(6, brush.length, true);
  out.set(brush, HEADER);
  return out;
}

function decode(b: Uint8Array): Extra | null {
  if (b.length < HEADER || b[0] !== VERSION) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = v.getUint16(6, true);
  if (HEADER + n > b.length) return null;
  return { yaw: v.getInt16(2, true) / 10000, ox: v.getInt8(4) / 400, oz: v.getInt8(5) / 400, mini: (b[1] & 1) === 1, brush: n ? b.slice(HEADER, HEADER + n) : null };
}

/** Seals a hider's extras under a fresh key. key: 128 bits, to be FHE-encrypted; blob: iv + ciphertext, for the event. */
export async function sealSkin(extra: Extra = NO_EXTRA): Promise<{ key: bigint; blob: Uint8Array }> {
  const raw = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV));
  const key = toBig(raw);
  const sealed = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv }, await aes(key, "encrypt"), encode(extra) as BufferSource));
  const blob = new Uint8Array(IV + sealed.length);
  blob.set(iv);
  blob.set(sealed, IV);
  return { key, blob };
}

/** Opens a skin with its key. Null when the key is wrong or the bytes are not a skin (the hider then just stands
 *  plainly on their grid step). */
export async function openSkin(key: bigint, blob: Uint8Array): Promise<Extra | null> {
  if (blob.length <= IV) return null;
  try {
    const plain = await subtle().decrypt({ name: "AES-GCM", iv: blob.subarray(0, IV) as BufferSource }, await aes(key, "decrypt"), blob.subarray(IV) as BufferSource);
    return decode(new Uint8Array(plain));
  } catch {
    return null;
  }
}
