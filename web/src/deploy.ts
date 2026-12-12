// The deploy page: puts Blendlings on Sepolia from the player's own wallet, then hands the address to the game.
import { BrowserProvider, Contract, ContractFactory, formatEther, isAddress, type Signer } from "ethers";
import multiAbi from "./chain/abi.json" with { type: "json" };
import multiCode from "./chain/bytecode.json" with { type: "json" };
import soloAbi from "./chain/solo-abi.json" with { type: "json" };
import soloCode from "./chain/solo-bytecode.json" with { type: "json" };
import { saveContract } from "./chain/browser.ts";
import { askWallets, rememberWallet, switchToSepolia, watchWallets, type Wallet } from "./chain/wallets.ts";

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

// Two rooms: Blendlings (online, players against each other) and BlendlingsSolo (the house hides too). ?solo picks
// the solo one first.
const radios = () => [...document.querySelectorAll<HTMLInputElement>('input[name="room"]')];
const SOLO_LINK = new URLSearchParams(location.search).has("solo");
const isSolo = () => SOLO_LINK || radios().some((r) => r.checked && r.value === "solo");
/** The button names the room it deploys, so nobody deploys the other one by mistake. */
const label = () => {
  ($("deploy") as HTMLButtonElement).textContent = isSolo() ? "Deploy the SOLO room (BlendlingsSolo)" : "Deploy the ONLINE room (Blendlings)";
};
if (SOLO_LINK) {
  // a ?solo link deploys the solo room only: no choice to get wrong
  ($("rooms") as HTMLElement).hidden = true;
  document.querySelector("h1")!.textContent = "Deploy the Blendlings solo room";
}
radios().forEach((r) => r.addEventListener("change", label));
label();
const room = () => (isSolo() ? { abi: soloAbi, code: soloCode, name: "BlendlingsSolo" } : { abi: multiAbi, code: multiCode, name: "Blendlings" });

let signer: Signer | null = null;
let provider: BrowserProvider | null = null;

async function connect(w: Wallet) {
  const eth = w.provider;
  try {
    say("s1", `Waiting for ${w.info.name}…`);
    await eth.request({ method: "eth_requestAccounts" });
    say("s1", "Switching the wallet to Sepolia…");
    await switchToSepolia(eth);
    provider = new BrowserProvider(eth);
    if ((await provider.getNetwork()).chainId !== SEPOLIA) throw new Error("Switch your wallet to the Sepolia network and try again.");
    rememberWallet(w.info.rdns);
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
  const c = new Contract(address, soloAbi, provider!);
  // hides(): the counter the current rules added, so an older deployment is told apart
  const ok = await Promise.all([c.REGIONS(), c.REGION_TABLE(), c.hides()]).then(
    ([regions, table]) => Number(regions) === 128 && (table as string).length === 2 + 128 * 16,
    () => false,
  );
  if (!ok) throw new Error("That address is not a Blendlings contract (or an older version of it).");
  // only the solo room has the house's spots
  const solo = await c.SPOT_TABLE().then(
    () => true,
    () => false,
  );
  if (solo !== isSolo()) throw new Error(solo ? "That is a solo room. Pick Solo room above and try again." : "That is an online room, not a solo one. Pick Online room above and try again.");
}

function done(address: string, block: number) {
  const solo = isSolo();
  saveContract(address, block, solo);
  $("addr").textContent = address;
  $("block").textContent = String(block);
  ($("share") as HTMLInputElement).value = solo ? `VITE_SOLO_ADDRESS=${address}  VITE_SOLO_BLOCK=${block}` : `VITE_CONTRACT_ADDRESS=${address}  VITE_DEPLOY_BLOCK=${block}`;
  ($("play") as HTMLAnchorElement).href = `./?live${solo ? "&solo" : ""}&contract=${address}&block=${block}`;
  $("step2").classList.add("done");
  $("step3").classList.remove("off");
  $("step3").scrollIntoView({ behavior: "smooth" });
}

async function deploy() {
  if (!signer || !provider) return;
  const btn = $("deploy") as HTMLButtonElement;
  btn.disabled = true;
  try {
    const r = room();
    const factory = new ContractFactory(r.abi, r.code.bytecode, signer);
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
    say("s2", `${r.name} deployed at ${address}.`, "ok");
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

// The list fills in live: some wallets load a moment after the page.
let waited = false;
let lastKeys = "";
function showWallets(ws: Wallet[]) {
  const keys = ws.map((w) => w.info.rdns || w.info.uuid).join("|") + (waited ? "!" : "");
  if (keys === lastKeys) return;
  lastKeys = keys;
  const box = $("wallets");
  box.textContent = "";
  if (!ws.length) {
    box.innerHTML = waited
      ? '<span class="note">No browser wallet found. Install OKX Wallet or MetaMask, then reload this page.</span>'
      : '<span class="note">Looking for your wallets…</span>';
    return;
  }
  for (const w of ws) {
    const b = document.createElement("button");
    if (w.info.icon) {
      const i = document.createElement("img");
      i.src = w.info.icon;
      i.alt = "";
      b.append(i);
    }
    b.append(w.info.name);
    b.addEventListener("click", () => connect(w));
    box.append(b);
  }
  const again = document.createElement("button");
  again.className = "linkish";
  again.textContent = "Not your wallet? Unlock it, then look again";
  again.addEventListener("click", askWallets);
  box.append(again);
}
watchWallets(showWallets);
setTimeout(() => {
  waited = true;
  askWallets();
}, 1500);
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
