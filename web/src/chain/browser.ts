// Browser wiring for the Sepolia mode: wallet, network switch, the Zama SDK.
import { BrowserProvider } from "ethers";
import { encrypt8s, publicDecrypt, userDecrypt, warmFhe } from "./fhe.ts";
import { LiveGame, type FheAdapter, type Store } from "./live.ts";
import { readSepolia } from "./rpc.ts";
import { switchToSepolia } from "./wallets.ts";

/** Solo (?live&solo): the BlendlingsSolo room, where the house hides and one player is enough. */
export const SOLO = typeof location !== "undefined" && new URLSearchParams(location.search).has("solo");
const KEY = SOLO ? "blendlings:solo" : "blendlings:contract";

/** Remembers a contract deployed from this browser (deploy page or a ?contract= link). */
export function saveContract(address: string, block: number, solo = SOLO) {
  try {
    localStorage.setItem(solo ? "blendlings:solo" : "blendlings:contract", JSON.stringify({ address, block }));
  } catch {
    /* private mode: the ?contract= link still works */
  }
}

type Picked = { address: string; block: number };
const isAddress = (a: unknown): a is string => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a);

/** A ?contract= link, such as the deploy page's Play button. */
function linkContract(): Picked | null {
  if (typeof location === "undefined") return null;
  const q = new URLSearchParams(location.search);
  const a = q.get("contract");
  if (!isAddress(a)) return null;
  const block = Number(q.get("block") || 0);
  saveContract(a, block);
  return { address: a, block };
}

/** The contract this browser deployed or was last linked to. */
function savedContract(): Picked | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return s && isAddress(s.address) ? { address: s.address, block: Number(s.block || 0) } : null;
  } catch {
    return null;
  }
}

// A ?contract= link wins, so a fresh deployment plays before the build knows it. Then the build's address
// (VITE_CONTRACT_ADDRESS; solo: VITE_SOLO_ADDRESS), then whatever this browser deployed.
const ENV_CONTRACT = ((SOLO ? import.meta.env.VITE_SOLO_ADDRESS : import.meta.env.VITE_CONTRACT_ADDRESS) as string | undefined) ?? "";
const ENV_BLOCK = Number((SOLO ? import.meta.env.VITE_SOLO_BLOCK : import.meta.env.VITE_DEPLOY_BLOCK) || 0);
const picked: Picked | null = linkContract() ?? (isAddress(ENV_CONTRACT) ? { address: ENV_CONTRACT, block: ENV_BLOCK } : savedContract());
export const CONTRACT = picked?.address ?? "";
const DEPLOY_BLOCK = picked?.block ?? 0;
const SEPOLIA = 11155111n;

/** localStorage, where there is one (a private window may refuse it: the history is then read again each visit). */
const browserStore: Store = {
  get: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => localStorage.setItem(key, value),
};

export const hasContract = () => /^0x[0-9a-fA-F]{40}$/.test(CONTRACT);

/** Connects the game to the wallet the player picked (an EIP-1193 provider: OKX, MetaMask, Rabby…). */
export async function connectLiveGame(eth: any): Promise<LiveGame> {
  if (!eth) throw new Error("No browser wallet found. Install OKX Wallet, MetaMask or Rabby.");
  await eth.request({ method: "eth_requestAccounts" });
  await switchToSepolia(eth);
  const provider = new BrowserProvider(eth);
  if ((await provider.getNetwork()).chainId !== SEPOLIA) throw new Error("Switch your wallet to the Sepolia network and try again.");
  const signer = await provider.getSigner();
  const account = await signer.getAddress();
  // Switching account or network in the wallet starts over cleanly as that account.
  if (!(window as any).__walletWatch) {
    (window as any).__walletWatch = true;
    eth.on?.("accountsChanged", () => location.reload());
    eth.on?.("chainChanged", () => location.reload());
  }
  const fhe: FheAdapter = {
    encrypt8s: (contract, user, values, key) => encrypt8s(eth, contract, user, values, key),
    publicDecrypt: (handles) => publicDecrypt(eth, handles),
    userDecrypt: (contract, user, handles) => userDecrypt(eth, contract, user, handles),
  };
  warmFhe(eth); // in the background, while the player reads the room
  // The public event history is kept in this browser, so a second visit reads only the blocks since the first; and
  // a wallet whose node refuses the log query gets it from a public node instead (a long first read gets more time).
  return new LiveGame(provider, signer, account, CONTRACT, fhe, DEPLOY_BLOCK, { store: browserStore, backup: (read) => readSepolia(read, 15_000), solo: SOLO });
}
