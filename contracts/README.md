# Blendlings contracts

Hardhat project for `contracts/Blendlings.sol`, based on the official
[fhevm-hardhat-template](https://github.com/zama-ai/fhevm-hardhat-template).

```bash
npm ci
npm test                      # 36 tests against the FHEVM mock (contract + website live logic)
SOLCJS=1 npm test             # same, if your network blocks binaries.soliditylang.org

npx hardhat vars set MNEMONIC
npx hardhat vars set INFURA_API_KEY
npx hardhat deploy --network sepolia
npx hardhat test --network sepolia test/BlendlingsSepolia.ts   # one real round on Sepolia
npx hardhat --network sepolia blendlings:status
```

See the [project README](../README.md) for the game and the design.
