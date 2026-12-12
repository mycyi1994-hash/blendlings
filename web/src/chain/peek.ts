// A look at the room without a wallet: who hides there right now, read from a public Sepolia node (rpc.ts: several,
// one after another). The waiting room and the title screen show it before the player connects. Only what anyone can
// read: addresses and bounties.
import { Contract, ZeroAddress } from "ethers";
import abi from "./abi.json" with { type: "json" };
import { isHouse } from "./live.ts";
import { readSepolia } from "./rpc.ts";

export type Peek = { owner: string; name: string; bounty: number }[];

export async function peekRoom(contract: string): Promise<Peek> {
  const raw = await readSepolia((p) => new Contract(contract, abi, p).getSlots());
  const out: Peek = [];
  for (let i = 0; i < raw.owners.length; i++) {
    const owner = String(raw.owners[i]);
    if (owner !== ZeroAddress) out.push({ owner, name: isHouse(owner) ? "The house" : `${owner.slice(0, 6)}…${owner.slice(-4)}`, bounty: Number(raw.bounties[i]) });
  }
  return out;
}
