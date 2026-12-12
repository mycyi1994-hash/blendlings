// Getting a wallet in: the wallet picker, the phone way in, the room link, and the note for a wallet with no test ETH.
import { useEffect, useState } from "react";
import { askWallets, watchWallets, type Wallet } from "../chain/wallets.ts";
import { type View } from "./useGame.ts";
import { Icon } from "./icons.tsx";
import { L } from "../i18n.ts";

/** The link to this room in Online mode: this page with ?live, keeping a contract given in the address. */
export function roomLink(): string {
  const q = new URLSearchParams(location.search);
  const u = new URL(location.origin + location.pathname);
  u.searchParams.set("live", "");
  if (q.has("solo")) u.searchParams.set("solo", "");
  for (const k of ["contract", "block"]) if (q.get(k)) u.searchParams.set(k, q.get(k)!);
  return u.toString().replace("live=", "live").replace("solo=", "solo");
}

/** A phone browser has no wallet extension: the way in is the browser inside a wallet app. */
export function PhoneWallet() {
  const [copied, setCopied] = useState(false);
  const url = roomLink();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt(L("Copy this link and open it in your wallet app's browser", "이 링크를 복사해서 지갑 앱의 브라우저에서 여세요"), url);
    }
  };
  return (
    <div className="wallets">
      <p className="muted">{L("A phone browser has no wallet. Open this page in the browser inside your wallet app (MetaMask, OKX Wallet), or play the bot match.", "폰 브라우저에는 지갑이 없어요. 지갑 앱(MetaMask, OKX Wallet) 안에 있는 브라우저로 이 페이지를 열거나, 봇전으로 플레이하세요.")}</p>
      <a className="btn big ghost wallet" href={`https://metamask.app.link/dapp/${url.replace(/^https?:\/\//, "")}`}>
        <Icon name="wallet" /> {L("Open in the MetaMask app", "MetaMask 앱에서 열기")}
      </a>
      <button className="btn ghost wallet" onClick={copy}>
        <Icon name={copied ? "check" : "chain"} /> {copied ? L("Link copied", "링크를 복사했어요") : L("Copy this page's link", "이 페이지 링크 복사")}
      </button>
    </div>
  );
}

const FAUCETS = [
  { name: "Google Cloud faucet", url: "https://cloud.google.com/application/web3/faucet/ethereum/sepolia" },
  { name: "PoW faucet", url: "https://sepolia-faucet.pk910.de/" },
];

/** Sepolia only: every move is a transaction, so a wallet with no test ETH cannot even join. Says so before the wallet
 *  shows an error of its own, and where to get some. The balance is read again every beat and on coming back to the tab. */
export function GasNote({ gas, account }: { gas: View["gas"]; account?: string }) {
  const [copied, setCopied] = useState(false);
  if (gas === "ok" || !account) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(account);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* no clipboard: the address is on screen */
    }
  };
  return (
    <div className={`gas-note ${gas}`} role="status">
      <b>
        <Icon name="wallet" size={16} /> {gas === "none" ? L("This wallet has no Sepolia ETH", "이 지갑에 Sepolia ETH가 없어요") : L("Your Sepolia ETH is running low", "Sepolia ETH가 얼마 남지 않았어요")}
      </b>
      <p>
        {L(
          "Every move is a transaction, so it needs a little test ETH for gas. It is free: paste your address into a faucet.",
          "모든 동작이 거래라서 가스로 쓸 테스트용 ETH가 조금 필요해요. 무료예요: faucet(테스트 ETH를 무료로 주는 곳)에 내 주소를 붙여 넣으세요.",
        )}
      </p>
      <code className="gas-address">{account}</code>
      <div className="gas-links">
        <button className="link-btn" onClick={copy}>
          {copied ? L("Copied", "복사했어요") : L("Copy my address", "내 주소 복사")}
        </button>
        {FAUCETS.map((f) => (
          <a key={f.url} href={f.url} target="_blank" rel="noreferrer">
            {f.name}
          </a>
        ))}
      </div>
      {gas === "none" && <small>{L("This page sees it by itself once the ETH arrives.", "ETH가 들어오면 이 화면이 알아서 바뀌어요.")}</small>}
    </div>
  );
}

/** One button per wallet the browser has, so players with several extensions pick theirs. The list fills in live:
 *  on this heavy page a wallet's script can load a few seconds after the game. */
export function WalletPicker({ busy, onPick }: { busy: boolean; onPick: (w: Wallet) => void }) {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const stop = watchWallets(setWallets);
    const t = setTimeout(() => setWaited(true), 1500);
    return () => {
      stop();
      clearTimeout(t);
    };
  }, []);
  if (!wallets.length) {
    if (!waited) return <p className="muted">{L("Looking for your wallets…", "지갑을 찾는 중…")}</p>;
    if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) return <PhoneWallet />;
    return <p className="muted">{L("No browser wallet found. Install OKX Wallet, MetaMask or Rabby, or play the bot match.", "브라우저 지갑을 찾지 못했어요. OKX Wallet, MetaMask, Rabby 중 하나를 설치하거나 봇전으로 플레이하세요.")}</p>;
  }
  return (
    <div className="wallets">
      <p className="muted small">{wallets.length > 1 ? L("Pick the wallet you use:", "쓰는 지갑을 고르세요:") : L("Wallet found:", "찾은 지갑:")}</p>
      {wallets.map((w) => (
        <button key={w.info.rdns || w.info.uuid} className="btn big ghost wallet" disabled={busy} onClick={() => onPick(w)}>
          {w.info.icon ? <img src={w.info.icon} alt="" /> : <Icon name="wallet" />} {w.info.name}
        </button>
      ))}
      <p className="muted small">
        {L("Not your wallet? Unlock it, then", "내 지갑이 아닌가요? 지갑 잠금을 풀고")}{" "}
        <button className="linkish" onClick={askWallets}>
          {L("look again", "다시 찾기")}
        </button>
        .
      </p>
    </div>
  );
}
