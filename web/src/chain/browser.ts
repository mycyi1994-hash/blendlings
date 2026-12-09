// Browser wiring for the Sepolia mode: wallet, network switch, relayer SDK.
import { BrowserProvider } from "ethers";
import { encrypt8s, publicDecrypt, userDecrypt } from "./fhe.ts";
import { LiveGame, type FheAdapter } from "./live.ts";

export const CONTRACT = (import.meta.env.VITE_CONTRACT_ADDRESS as string | undefined) ?? "";
const DEPLOY_BLOCK = Number(import.meta.env.VITE_DEPLOY_BLOCK ?? 0);
const SEPOLIA = 11155111n;

export const walletAvailable = () => Boolean((window as any).ethereum) && /^0x[0-9a-fA-F]{40}$/.test(CONTRACT);

export async function connectLiveGame(): Promise<LiveGame> {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error("No browser wallet found. Install MetaMask or Rabby.");
  let provider = new BrowserProvider(eth);
  await provider.send("eth_requestAccounts", []);
  if ((await provider.getNetwork()).chainId !== SEPOLIA) {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
    provider = new BrowserProvider(eth);
  }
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
