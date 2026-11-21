import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const deployed = await hre.deployments.deploy("Blendlings", { from: deployer, log: true });
  console.log(`Blendlings contract: ${deployed.address}`);
};
export default func;
func.id = "deploy_blendlings";
func.tags = ["Blendlings"];
