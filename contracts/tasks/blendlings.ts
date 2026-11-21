import { task } from "hardhat/config";

// npx hardhat --network sepolia blendlings:status
task("blendlings:status", "Prints the public state of the deployed Blendlings garden").setAction(async (_args, hre) => {
  const { address } = await hre.deployments.get("Blendlings");
  const game = await hre.ethers.getContractAt("Blendlings", address);
  const [slots, pending, probes] = await Promise.all([game.getSlots(), game.pendingProbes(), game.probeCount()]);
  console.log(`Blendlings at ${address}`);
  console.log(`probes: ${probes}, pending: ${pending}`);
  slots.owners.forEach((o, i) => {
    if (!/^0x0+$/.test(o)) console.log(`  slot ${i}: ${o} bounty ${slots.bounties[i]}`);
  });
});
