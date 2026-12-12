// A look at the room without a wallet: who hides there right now, read from a public Sepolia node. The waiting room
// and the title screen show it before the player connects. Only what anyone can read: addresses and bounties.
import { Contract, JsonRpcProvider, ZeroAddress } from "ethers";
import abi from "./abi.json" with { type: "json" };

const RPC = "https://ethereum-sepolia-rpc.publicnode.com";
export type Peek = { owner: string; name: string; bounty: number }[];

let provider: JsonRpcProvider | null = null;

export async function peekRoom(contract: string): Promise<Peek> {
  provider ??= new JsonRpcProvider(RPC, 11155111, { staticNetwork: true });
  const raw = await new Contract(contract, abi, provider).getSlots();
  const out: Peek = [];
  for (let i = 0; i < raw.owners.length; i++) {
    const owner = String(raw.owners[i]);
    if (owner !== ZeroAddress) out.push({ owner, name: `${owner.slice(0, 6)}…${owner.slice(-4)}`, bounty: Number(raw.bounties[i]) });
  }
  return out;
}
