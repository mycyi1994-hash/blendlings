// Browser wiring for the Sepolia mode: wallet, network switch, relayer SDK.
import { BrowserProvider } from "ethers";
import { encrypt8s, publicDecrypt, userDecrypt } from "./fhe.ts";
import { LiveGame, type FheAdapter } from "./live.ts";
import { switchToSepolia } from "./wallets.ts";

const KEY = "blendlings:contract";

/** Remembers a contract deployed from this browser (deploy page or a ?contract= link). */
export function saveContract(address: string, block: number) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ address, block }));
  } catch {
    /* private mode: the ?contract= link still works */
  }
}

/** A build with VITE_CONTRACT_ADDRESS always uses it. Otherwise a contract deployed from this browser. */
function localContract(): { address: string; block: number } | null {
  if (typeof location === "undefined") return null;
  const q = new URLSearchParams(location.search);
  const a = q.get("contract");
  if (a && /^0x[0-9a-fA-F]{40}$/.test(a)) {
    saveContract(a, Number(q.get("block") ?? 0));
    return { address: a, block: Number(q.get("block") ?? 0) };
  }
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return s && /^0x[0-9a-fA-F]{40}$/.test(s.address) ? s : null;
  } catch {
    return null;
  }
}

const ENV_CONTRACT = (import.meta.env.VITE_CONTRACT_ADDRESS as string | undefined) ?? "";
const local = ENV_CONTRACT ? null : localContract();
export const CONTRACT = ENV_CONTRACT || local?.address || "";
const DEPLOY_BLOCK = Number(import.meta.env.VITE_DEPLOY_BLOCK ?? local?.block ?? 0);
const SEPOLIA = 11155111n;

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
    encrypt8s: (contract, user, values) => encrypt8s(eth, contract, user, values),
    publicDecrypt: (handles) => publicDecrypt(eth, handles),
    userDecrypt: (contract, user, handles) => userDecrypt(eth, contract, user, handles),
  };
  return new LiveGame(provider, signer, account, CONTRACT, fhe, DEPLOY_BLOCK);
}
