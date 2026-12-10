// Finds every browser wallet the player has (EIP-6963), so someone with several extensions (OKX, Binance,
// MetaMask, Rabby…) picks the one they use instead of whichever grabbed window.ethereum last.
export type WalletInfo = { uuid: string; name: string; icon: string; rdns: string };
export type Wallet = { info: WalletInfo; provider: any };

const KEY = "blendlings:wallet";

export async function findWallets(waitMs = 400): Promise<Wallet[]> {
  if (typeof window === "undefined") return [];
  const found = new Map<string, Wallet>();
  const onAnnounce = (e: Event) => {
    const d = (e as CustomEvent).detail;
    if (d?.info?.uuid && d.provider) found.set(d.info.rdns || d.info.uuid, { info: d.info, provider: d.provider });
  };
  window.addEventListener("eip6963:announceProvider", onAnnounce);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  await new Promise((r) => setTimeout(r, waitMs));
  window.removeEventListener("eip6963:announceProvider", onAnnounce);
  const w = window as any;
  // wallets that do not announce themselves
  const has = (re: RegExp) => [...found.values()].some((x) => re.test(`${x.info.rdns} ${x.info.name}`));
  if (w.okxwallet && !has(/okx|okex/i)) found.set("com.okex.wallet", { info: { uuid: "okx", name: "OKX Wallet", icon: "", rdns: "com.okex.wallet" }, provider: w.okxwallet });
  if (!found.size && w.ethereum) found.set("injected", { info: { uuid: "injected", name: "Browser wallet", icon: "", rdns: "injected" }, provider: w.ethereum });
  // the wallet used last time comes first
  const last = rememberedWallet();
  return [...found.values()].sort((a, b) => Number(b.info.rdns === last) - Number(a.info.rdns === last));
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
          rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
          blockExplorerUrls: ["https://sepolia.etherscan.io"],
        },
      ],
    });
  }
}
