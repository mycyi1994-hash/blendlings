// Public Sepolia nodes for what the site reads without a wallet (who hides right now) and as a second way to the
// event log when the wallet's own node refuses it. One slow or silent node must not empty the room, so each read
// goes down the list until a node answers.
import { JsonRpcProvider } from "ethers";

/** Checked 2026-12-12 from a browser origin: each allows cross-origin reads and a log query over 50,000 blocks. */
export const SEPOLIA_RPCS = [
  "https://ethereum-sepolia-rpc.publicnode.com",
  "https://sepolia.gateway.tenderly.co",
  "https://rpc.sepolia.ethpandaops.io",
];

/** How long one node gets before the next one is asked. */
const PATIENCE_MS = 6000;

/** Runs `read` on one node after another, starting at `start`, until one answers within `ms`. Resolves to the answer
 *  and the index of the node that gave it; rejects with the last failure when none did. */
export async function firstToAnswer<N, T>(nodes: N[], read: (node: N) => Promise<T>, ms = PATIENCE_MS, start = 0): Promise<{ value: T; at: number }> {
  let last: unknown = new Error("No Sepolia node to ask.");
  for (let k = 0; k < nodes.length; k++) {
    const at = (start + k) % nodes.length;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const value = await Promise.race([
        read(nodes[at]),
        new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("That Sepolia node took too long to answer.")), ms))),
      ]);
      return { value, at };
    } catch (e) {
      last = e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw last;
}

let providers: JsonRpcProvider[] | null = null;
/** The node that answered last: the next read starts there. */
let good = 0;

/** A read from a public Sepolia node, with the others as backup. */
export async function readSepolia<T>(read: (p: JsonRpcProvider) => Promise<T>, ms = PATIENCE_MS): Promise<T> {
  // one request per call (no batches): public nodes differ in how they take a batch
  providers ??= SEPOLIA_RPCS.map((url) => new JsonRpcProvider(url, 11155111, { staticNetwork: true, batchMaxCount: 1 }));
  const r = await firstToAnswer(providers, read, ms, good);
  good = r.at;
  return r.value;
}
