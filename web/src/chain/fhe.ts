// Browser side of the Zama Protocol, through the Zama SDK (@zama-fhe/sdk): encrypted inputs, user decryption,
// public decryption. The SDK is loaded on first use, so the bot match never downloads it.
import { getAddress } from "ethers";
import type { ZamaSDK } from "@zama-fhe/sdk";

type Hex = `0x${string}`;
type Clear = bigint | boolean | string;

/** Days one wallet signature keeps unlocking your private reads. */
const PERMIT_DAYS = 7;

let sdk: Promise<ZamaSDK> | null = null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function getFhe(eip1193: unknown): Promise<ZamaSDK> {
  if (!sdk) {
    sdk = (async () => {
      const [core, { web }, { createConfig }, { sepolia }] = await Promise.all([
        import("@zama-fhe/sdk"),
        import("@zama-fhe/sdk/web"),
        import("@zama-fhe/sdk/ethers"),
        import("@zama-fhe/sdk/chains"),
      ]);
      // The SDK's encrypt worker, served by this site (scripts/copy-fhe-worker.mjs puts it in public/fhe), so the
      // zero-knowledge proof never freezes the room. If it cannot start, the SDK encrypts on the page instead.
      const worker = new URL("fhe/encrypt.worker.js", new URL(import.meta.env.BASE_URL, window.location.href)).href;
      const config = createConfig({
        // Sepolia's protocol addresses and relayer come from the SDK's preset; chain reads go through the wallet.
        chains: [{ ...sepolia, network: eip1193 as any }],
        ethereum: eip1193 as any,
        relayers: { [sepolia.id]: web({ offloadWorker: worker }) },
        // The site sends no cross-origin-isolation headers (wallets need ordinary pages), so no WebAssembly threads.
        runtime: { singleThread: true },
        permitTTL: PERMIT_DAYS,
        transportKeyPairTTL: PERMIT_DAYS * 86400,
      });
      return new core.ZamaSDK(config);
    })().catch((e) => {
      sdk = null;
      throw e;
    });
  }
  return sdk;
}

/** Loads the SDK, the network's FHE public key and its proof parameters (4 MB) ahead of the first encryption, so the
 *  first Hide or Look does not wait for the download. Best effort: the first encryption fetches whatever is missing. */
export function warmFhe(eip1193: unknown) {
  getFhe(eip1193)
    .then((fhe) => fhe.relayer.fetchFheEncryptionKeyBytes())
    .catch(() => {});
}

/** Several euint8 values under one input proof, in order; with `key`, one euint128 after them. */
export async function encrypt8s(eip1193: unknown, contract: string, user: string, values: number[], key?: bigint) {
  const fhe = await getFhe(eip1193);
  const { encryptedValues, inputProof } = await fhe.encrypt({
    values: [
      ...values.map((v) => ({ type: "euint8" as const, value: BigInt(v) })),
      ...(key !== undefined ? [{ type: "euint128" as const, value: key }] : []),
    ],
    contractAddress: getAddress(contract) as Hex,
    userAddress: getAddress(user) as Hex,
  });
  return { handles: [...encryptedValues] as string[], proof: inputProof as string };
}

/** The player said no in the wallet, or the wallet is on another account or network: asking again cannot help. */
const final = (e: any) =>
  e?.code === 4001 ||
  e?.code === "ACTION_REJECTED" ||
  /Rejected|NotConfigured|NotConnected|ChainMismatch/.test(String(e?.name ?? "") + String(e?.code ?? ""));

/** Retries while the coprocessor finishes computing the ciphertext. */
async function retry<T>(fn: () => Promise<T>, attempts = 12): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      if (final(e)) throw e;
      last = e;
      await sleep(Math.min(2500 * (i + 1), 10_000));
    }
  }
  throw last;
}

export async function publicDecrypt(eip1193: unknown, handles: string[]) {
  const fhe = await getFhe(eip1193);
  return retry(() => fhe.decryption.decryptPublicValues(handles as Hex[])) as Promise<{
    clearValues: Record<string, Clear>;
    abiEncodedClearValues: string;
    decryptionProof: string;
  }>;
}

/** Your private reads (skin, spot, rustles). One wallet signature, kept by the SDK, covers them for 7 days. */
export async function userDecrypt(eip1193: unknown, contract: string, _user: string, handles: string[]) {
  const live = handles.filter((h) => !/^0x0+$/.test(h));
  if (!live.length) return {} as Record<string, Clear>;
  const fhe = await getFhe(eip1193);
  const at = getAddress(contract) as Hex;
  // Signs once (no prompt while a permit for this contract is stored); a refusal is not asked again.
  await fhe.permits.grantPermit([at]);
  const pairs = live.map((h) => ({ encryptedValue: h as Hex, contractAddress: at }));
  const out = await retry(() => fhe.decryption.decryptValues(pairs));
  const norm: Record<string, Clear> = {};
  for (const [h, v] of Object.entries(out)) norm[h.toLowerCase()] = v as Clear;
  return norm;
}
