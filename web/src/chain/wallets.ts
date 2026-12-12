// Finds every browser wallet the player has (EIP-6963), so someone with several extensions (OKX, Binance,
// MetaMask, Rabby…) picks the one they use instead of whichever grabbed window.ethereum last.
//
// Discovery starts when this module loads and never stops listening: on a heavy page (the 3D game) a wallet's
// script can run seconds after ours, and a short one-off listen window then sees only the fastest extension.
import { SEPOLIA_RPCS } from "./rpc.ts";

export type WalletInfo = { uuid: string; name: string; icon: string; rdns: string };
export type Wallet = { info: WalletInfo; provider: any };

const KEY = "blendlings:wallet";
const announced = new Map<string, Wallet>();
const subscribers = new Set<(ws: Wallet[]) => void>();
let started = false;

function notify() {
  const ws = currentWallets();
  for (const cb of subscribers) cb(ws);
}

/** Asks every installed wallet to announce itself (again). Wallets answer at once if their script is loaded. */
export function askWallets() {
  if (typeof window === "undefined") return;
  start();
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  notify();
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("eip6963:announceProvider", (e: Event) => {
    const d = (e as CustomEvent).detail;
    if (!d?.info?.uuid || !d.provider) return;
    const key = d.info.rdns || d.info.uuid;
    if (announced.get(key)?.provider === d.provider) return;
    announced.set(key, { info: d.info, provider: d.provider });
    notify();
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  // Late wallets: ask again once the page has loaded, and keep looking for ones that never announce.
  if (document.readyState !== "complete") window.addEventListener("load", () => askWallets(), { once: true });
  let n = 0;
  const t = setInterval(() => {
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    notify();
    if (++n >= 12) clearInterval(t);
  }, 500);
}
start();

/** Every wallet found so far: announced ones, OKX via window.okxwallet if it stayed quiet, else window.ethereum. */
export function currentWallets(): Wallet[] {
  if (typeof window === "undefined") return [];
  const w = window as any;
  const list = [...announced.values()];
  const has = (re: RegExp) => list.some((x) => re.test(`${x.info.rdns} ${x.info.name}`));
  if (w.okxwallet && !has(/okx|okex/i)) list.push({ info: { uuid: "okx", name: "OKX Wallet", icon: "", rdns: "com.okex.wallet" }, provider: w.okxwallet });
  if (!list.length && w.ethereum) list.push({ info: { uuid: "injected", name: "Browser wallet", icon: "", rdns: "injected" }, provider: w.ethereum });
  // the wallet used last time comes first
  const last = rememberedWallet();
  return list.sort((a, b) => Number(b.info.rdns === last) - Number(a.info.rdns === last));
}

/** Calls back with the wallet list now and whenever another wallet shows up. Returns an unsubscribe function. */
export function watchWallets(cb: (ws: Wallet[]) => void): () => void {
  start();
  subscribers.add(cb);
  cb(currentWallets());
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  return () => void subscribers.delete(cb);
}

/** One-shot lookup (waits a moment for wallets to answer). */
export async function findWallets(waitMs = 400): Promise<Wallet[]> {
  askWallets();
  await new Promise((r) => setTimeout(r, waitMs));
  return currentWallets();
}

export function rememberWallet(rdns: string) {
  try {
    localStorage.setItem(KEY, rdns);
  } catch {
    /* private mode */
  }
}
export function rememberedWallet() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

const SEPOLIA = "0xaa36a7";

/** Puts the wallet on Sepolia, adding the network first if this wallet does not know it yet. */
export async function switchToSepolia(eth: any) {
  if ((await eth.request({ method: "eth_chainId" })) === SEPOLIA) return;
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: SEPOLIA }] });
  } catch (e: any) {
    const unknown = e?.code === 4902 || e?.data?.originalError?.code === 4902 || /unrecognized|not added|unknown chain|not support/i.test(e?.message ?? "");
    if (!unknown) throw e;
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: SEPOLIA,
          chainName: "Sepolia",
          nativeCurrency: { name: "Sepolia ETH", symbol: "ETH", decimals: 18 },
          rpcUrls: SEPOLIA_RPCS,
          blockExplorerUrls: ["https://sepolia.etherscan.io"],
        },
      ],
    });
  }
}
