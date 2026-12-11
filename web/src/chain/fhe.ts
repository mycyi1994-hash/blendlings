// Browser side of the Zama Protocol: encrypted inputs, user decryption, public decryption.
import { getAddress } from "ethers";

type Instance = any; // relayer-sdk instance; typed loosely to keep the SDK lazily loaded
let instance: Promise<Instance> | null = null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex = (b: Uint8Array | string) =>
  typeof b === "string" ? b : "0x" + [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

export function getFhe(eip1193: unknown): Promise<Instance> {
  if (!instance) {
    instance = (async () => {
      const sdk: any = await import("@zama-fhe/relayer-sdk/web");
      const base = new URL(import.meta.env.BASE_URL, window.location.href);
      await sdk.initSDK({
        tfheParams: new URL("fhe/tfhe_bg.wasm", base).href,
        kmsParams: new URL("fhe/kms_lib_bg.wasm", base).href,
      });
      return sdk.createInstance({ ...sdk.SepoliaConfig, network: eip1193 });
    })().catch((e) => {
      instance = null;
      throw e;
    });
  }
  return instance;
}

/** Several euint8 values under one input proof, in order; with `key`, one euint128 after them. */
export async function encrypt8s(eip1193: unknown, contract: string, user: string, values: number[], key?: bigint) {
  const inst = await getFhe(eip1193);
  const input = inst.createEncryptedInput(getAddress(contract), getAddress(user));
  for (const v of values) input.add8(v);
  if (key !== undefined) input.add128(key);
  const { handles, inputProof } = await input.encrypt();
  return { handles: (handles as Uint8Array[]).map(hex), proof: hex(inputProof) };
}

/** Retries while the coprocessor finishes computing the ciphertext. */
async function retry<T>(fn: () => Promise<T>, attempts = 12): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await sleep(Math.min(2500 * (i + 1), 10_000));
    }
  }
  throw last;
}

export async function publicDecrypt(eip1193: unknown, handles: string[]) {
  const inst = await getFhe(eip1193);
  return retry(() => inst.publicDecrypt(handles)) as Promise<{
    clearValues: Record<string, bigint | boolean>;
    abiEncodedClearValues: string;
    decryptionProof: string;
  }>;
}

type Key = { publicKey: string; privateKey: string; signature: string; start: number; days: number };
const KEY = (contract: string, user: string) => `blendlings:key:${contract.toLowerCase()}:${user.toLowerCase()}`;

/** One wallet signature unlocks your private reads (skin, spot, rustles) for 7 days. */
async function decryptKey(eip1193: any, contract: string, user: string): Promise<Key> {
  try {
    const raw = localStorage.getItem(KEY(contract, user));
    if (raw) {
      const k = JSON.parse(raw) as Key;
      if (k.start + k.days * 86400 - 3600 > Date.now() / 1000) return k;
    }
  } catch {
    /* ignore */
  }
  const inst = await getFhe(eip1193);
  const kp = inst.generateKeypair();
  const start = Math.floor(Date.now() / 1000) - 60;
  const days = 7;
  const eip712 = inst.createEIP712(kp.publicKey, [contract], start, days);
  const payload = JSON.stringify(eip712, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  const signature = (await eip1193.request({ method: "eth_signTypedData_v4", params: [user, payload] })) as string;
  const key = { publicKey: kp.publicKey, privateKey: kp.privateKey, signature, start, days };
  try {
    localStorage.setItem(KEY(contract, user), JSON.stringify(key));
  } catch {
    /* ignore */
  }
  return key;
}

export async function userDecrypt(eip1193: unknown, contract: string, user: string, handles: string[]) {
  const live = handles.filter((h) => !/^0x0+$/.test(h));
  if (!live.length) return {} as Record<string, bigint | boolean>;
  const inst = await getFhe(eip1193);
  const k = await decryptKey(eip1193, contract, user);
  const pairs = live.map((handle) => ({ handle, contractAddress: contract }));
  const out = await retry(() =>
    inst.userDecrypt(pairs, k.privateKey, k.publicKey, k.signature.replace(/^0x/, ""), [contract], getAddress(user), k.start, k.days),
  );
  const norm: Record<string, bigint | boolean> = {};
  for (const [h, v] of Object.entries(out as Record<string, bigint | boolean>)) norm[h.toLowerCase()] = v;
  return norm;
}
