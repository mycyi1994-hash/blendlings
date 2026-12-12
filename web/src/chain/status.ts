// Is the Zama relayer answering? Every hide, look, scan and shot is encrypted with its key and decrypted through it,
// so the Online lobby says how it is doing before a player starts a move that would only wait.
// A plain request for the relayer's key list, a few hundred bytes: the SDK itself is not loaded for this.

/** The Sepolia relayer of the SDK's preset (@zama-fhe/sdk/chains: sepolia.relayerUrl; status.test.ts compares). */
export const RELAYER = "https://relayer.testnet.zama.org";

export type Health = "ok" | "slow" | "down";
/** An answer later than this counts as slow. */
const SLOW_MS = 4000;
const GIVE_UP_MS = 12_000;

export async function relayerHealth(get: typeof fetch = fetch, clock: () => number = () => performance.now()): Promise<Health> {
  const t0 = clock();
  try {
    const r = await get(`${RELAYER}/v2/keyurl`, { cache: "no-store", signal: AbortSignal.timeout(GIVE_UP_MS) });
    if (!r.ok) return "down";
    return clock() - t0 > SLOW_MS ? "slow" : "ok";
  } catch {
    return "down";
  }
}
