// The deploy page: puts Blendlings on Sepolia from the player's own wallet, then hands the address to the game.
import { BrowserProvider, Contract, ContractFactory, formatEther, isAddress, type Signer } from "ethers";
import abi from "./chain/abi.json" with { type: "json" };
import code from "./chain/bytecode.json" with { type: "json" };
import { saveContract } from "./chain/browser.ts";

const SEPOLIA = 11155111n;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const say = (id: string, text: string, tone: "" | "ok" | "err" = "") => {
  const el = $(id);
  el.textContent = text;
  el.className = `status ${tone}`;
};
const errText = (e: any) => {
  const m = e?.shortMessage ?? e?.info?.error?.message ?? e?.message ?? String(e);
  if (/user rejected|denied/i.test(m)) return "You cancelled in the wallet.";
  if (/insufficient funds/i.test(m)) return "Not enough Sepolia ETH in this account.";
  return m.length > 220 ? m.slice(0, 220) + "…" : m;
};

let signer: Signer | null = null;
let provider: BrowserProvider | null = null;

async function connect() {
  const eth = (window as any).ethereum;
  if (!eth) return say("s1", "No browser wallet found. Install MetaMask, then reload this page.", "err");
  try {
    say("s1", "Waiting for the wallet…");
    await eth.request({ method: "eth_requestAccounts" });
    provider = new BrowserProvider(eth);
    if ((await provider.getNetwork()).chainId !== SEPOLIA) {
      say("s1", "Switching the wallet to Sepolia…");
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
      provider = new BrowserProvider(eth);
    }
    signer = await provider.getSigner();
    const account = await signer.getAddress();
    const balance = await provider.getBalance(account);
    $("acct").textContent = account;
    $("net").textContent = "Sepolia (11155111)";
    $("bal").textContent = `${Number(formatEther(balance)).toFixed(4)} ETH`;
    $("who").hidden = false;
    $("step1").classList.add("done");
    $("step2").classList.remove("off");
    say("s1", balance === 0n ? "This account has no Sepolia ETH yet. Get some from a Sepolia faucet first." : "Connected.", balance === 0n ? "err" : "ok");
    eth.on?.("accountsChanged", () => location.reload());
    eth.on?.("chainChanged", () => location.reload());
  } catch (e) {
    say("s1", errText(e), "err");
  }
}

/** Confirms that an address holds this game's contract before the game uses it. */
async function check(address: string) {
  const c = new Contract(address, abi, provider!);
  const [patches, spots] = await Promise.all([c.PATCHES(), c.SPOTS()]);
  if (Number(patches) !== 64 || (spots as string).length !== 2 + 64 * 8) throw new Error("That address is not a Blendlings contract.");
}

function done(address: string, block: number) {
  saveContract(address, block);
  $("addr").textContent = address;
  $("block").textContent = String(block);
  ($("share") as HTMLInputElement).value = `VITE_CONTRACT_ADDRESS=${address}\nVITE_DEPLOY_BLOCK=${block}`.replace("\n", "  ");
  ($("play") as HTMLAnchorElement).href = `./?live&contract=${address}&block=${block}`;
  $("step2").classList.add("done");
  $("step3").classList.remove("off");
  $("step3").scrollIntoView({ behavior: "smooth" });
}

async function deploy() {
  if (!signer || !provider) return;
  const btn = $("deploy") as HTMLButtonElement;
  btn.disabled = true;
  try {
    const factory = new ContractFactory(abi, code.bytecode, signer);
    say("s2", "Estimating the cost…");
    const tx = await factory.getDeployTransaction();
    const gas = await provider.estimateGas({ ...tx, from: await signer.getAddress() });
    const fee = await provider.getFeeData();
    const cost = gas * (fee.maxFeePerGas ?? fee.gasPrice ?? 0n);
    say("s2", `About ${Number(formatEther(cost)).toFixed(4)} test ETH at most. Confirm in your wallet…`);
    const contract = await factory.deploy();
    const sent = contract.deploymentTransaction()!;
    say("s2", `Sent. Waiting for Sepolia to include it (about 15 s)… tx ${sent.hash.slice(0, 12)}…`);
    const receipt = await sent.wait();
    const address = await contract.getAddress();
    await check(address);
    say("s2", `Deployed at ${address}.`, "ok");
    const link = document.createElement("a");
    link.href = `https://sepolia.etherscan.io/address/${address}`;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = " View on Etherscan";
    $("s2").append(link);
    done(address, receipt!.blockNumber);
  } catch (e) {
    say("s2", errText(e), "err");
    btn.disabled = false;
  }
}

async function useExisting() {
  const address = ($("existing") as HTMLInputElement).value.trim();
  if (!isAddress(address)) return say("s2", "That is not an address.", "err");
  if (!provider) return say("s2", "Connect your wallet first.", "err");
  try {
    say("s2", "Checking the contract…");
    await check(address);
    // find the creation block so the game can read the history from there
    let lo = 0;
    let hi = await provider.getBlockNumber();
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if ((await provider.getCode(address, mid)) === "0x") lo = mid + 1;
      else hi = mid;
    }
    say("s2", "Found it.", "ok");
    done(address, lo);
  } catch (e) {
    say("s2", errText(e), "err");
  }
}

$("connect").addEventListener("click", connect);
$("deploy").addEventListener("click", deploy);
$("use").addEventListener("click", useExisting);
$("copy").addEventListener("click", async () => {
  const v = ($("share") as HTMLInputElement).value;
  try {
    await navigator.clipboard.writeText(v);
    $("copy").textContent = "Copied";
  } catch {
    ($("share") as HTMLInputElement).select();
  }
});
