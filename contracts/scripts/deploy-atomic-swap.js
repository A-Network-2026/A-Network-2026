/**
 * deploy-atomic-swap.js — Deploy AnetAtomicSwap, the BNB Chain side of the P2P ANET atomic swap.
 *
 * The contract has no owner, admin, pause or upgrade. Its constructor arguments, fixed forever at
 * deployment, are the three BEP-20 tokens it will ever accept, the treasury its fees are swept to and
 * the fee in basis points (25 = 0.25 %, paid by the buyer on top, kept only when a lock is claimed):
 *
 *   bsc          USDT  0x55d398326f99059fF775485246999027B3197955   (fixed here; env overrides refused)
 *                USDC  0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d
 *                wANET 0x791055A7d52AA392eaE8De04250497f33807E46A
 *                treasury 0x4F7219FB43289DFB58CEe363DED15CeD19670A91 (company revenue treasury), fee 25
 *   bsc_testnet  ATOMIC_SWAP_USDT / ATOMIC_SWAP_USDC / ATOMIC_SWAP_WANET = three test BEP-20s, or
 *                ATOMIC_SWAP_DEPLOY_MOCKS=true to deploy three MockERC20 test tokens first;
 *                ATOMIC_SWAP_TREASURY optional (default: the same treasury), fee 25
 *   hardhat      local dry run (deploys mocks in memory; nothing leaves this machine)
 *
 * Deployer key: hardhat.config.cjs reads DEPLOYER_PRIVATE_KEY_BSC / DEPLOYER_PRIVATE_KEY_BSC_TESTNET
 * from contracts/.env (copy deploy.env.example). This script never reads or prints the key; it only
 * uses the signer Hardhat builds from it. No key on this machine? Deploy from your own MetaMask with
 * tools/deploy-atomic-swap.html instead (same bytecode, same constructor arguments).
 *
 * Usage:
 *   npx hardhat run scripts/deploy-atomic-swap.js        # local dry run
 *   npm run deploy:atomicswap:bsc-testnet
 *   npm run deploy:atomicswap:bsc
 * Optional: VERIFY_CONTRACT=true (+ BSCSCAN_API_KEY) verifies on BscScan after 5 confirmations.
 * Verification and the swap flow: contracts/ATOMIC_SWAP.md.
 */

const hre = require("hardhat");

const BSC_TOKENS = Object.freeze({
  USDT:  "0x55d398326f99059fF775485246999027B3197955",
  USDC:  "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
  WANET: "0x791055A7d52AA392eaE8De04250497f33807E46A",
});
const TREASURY = "0x4F7219FB43289DFB58CEe363DED15CeD19670A91"; // A Network company revenue treasury
const FEE_BPS = 25n; // 0.25 %
const NAMES = Object.keys(BSC_TOKENS);
const NETWORKS = { bsc: 56n, bsc_testnet: 97n, hardhat: 31337n, localhost: 31337n };
const EXPLORERS = { 56: "https://bscscan.com", 97: "https://testnet.bscscan.com" };

function envAddress(name) {
  const v = String(process.env[name] || "").trim();
  if (!v) return null;
  if (!hre.ethers.isAddress(v)) throw new Error(`${name} is not a valid address: ${v}`);
  return hre.ethers.getAddress(v);
}

async function deployMocks() {
  const Mock = await hre.ethers.getContractFactory("MockERC20");
  const out = {};
  for (const [name, symbol] of [["USDT", "tUSDT"], ["USDC", "tUSDC"], ["WANET", "tANET"]]) {
    const token = await Mock.deploy(`Test ${name} (atomic swap rehearsal)`, symbol, 18);
    await token.waitForDeployment();
    out[name] = await token.getAddress();
    console.log(`  mock ${name.padEnd(5)} : ${out[name]}  (MockERC20 ${symbol}, anyone can mint)`);
  }
  return out;
}

async function resolveTokens(chainId) {
  if (chainId === 56n) {
    for (const name of NAMES) {
      const v = envAddress(`ATOMIC_SWAP_${name}`);
      if (v && v !== BSC_TOKENS[name]) {
        throw new Error(`ATOMIC_SWAP_${name}=${v} differs from the mainnet ${name} ${BSC_TOKENS[name]}; refusing to deploy`);
      }
    }
    if (process.env.ATOMIC_SWAP_DEPLOY_MOCKS === "true") throw new Error("ATOMIC_SWAP_DEPLOY_MOCKS is for testnet only");
    return { ...BSC_TOKENS };
  }
  if (chainId === 31337n || process.env.ATOMIC_SWAP_DEPLOY_MOCKS === "true") {
    console.log("Deploying three MockERC20 test tokens first:");
    return deployMocks();
  }
  const tokens = {};
  for (const name of NAMES) {
    tokens[name] = envAddress(`ATOMIC_SWAP_${name}`);
    if (!tokens[name]) {
      throw new Error(
        `ATOMIC_SWAP_${name} is required on ${hre.network.name}: three distinct test BEP-20 addresses ` +
        `(ATOMIC_SWAP_USDT, ATOMIC_SWAP_USDC, ATOMIC_SWAP_WANET), or ATOMIC_SWAP_DEPLOY_MOCKS=true.`
      );
    }
  }
  return tokens;
}

function resolveTreasury(chainId) {
  const v = envAddress("ATOMIC_SWAP_TREASURY");
  if (chainId === 56n && v && v !== TREASURY) {
    throw new Error(`ATOMIC_SWAP_TREASURY=${v} differs from the company revenue treasury ${TREASURY}; refusing to deploy`);
  }
  return v || TREASURY;
}

async function describeToken(address) {
  const code = await hre.ethers.provider.getCode(address);
  if (code === "0x") throw new Error(`${address} has no contract code on ${hre.network.name}`);
  const t = new hre.ethers.Contract(address, [
    "function symbol() view returns (string)",
    "function decimals() view returns (uint8)",
  ], hre.ethers.provider);
  try {
    return `${await t.symbol()}, ${await t.decimals()} decimals`;
  } catch {
    return "no symbol()/decimals()";
  }
}

async function main() {
  const expected = NETWORKS[hre.network.name];
  if (expected === undefined) {
    throw new Error(`deploy-atomic-swap.js targets bsc or bsc_testnet (or hardhat for a dry run), not ${hre.network.name}`);
  }
  const signers = await hre.ethers.getSigners();
  if (signers.length === 0) {
    throw new Error(
      `No deployer for ${hre.network.name}: set DEPLOYER_PRIVATE_KEY_${hre.network.name.toUpperCase()} in contracts/.env ` +
      `(see deploy.env.example), or deploy from MetaMask with tools/deploy-atomic-swap.html.`
    );
  }
  const [deployer] = signers;
  const { chainId } = await hre.ethers.provider.getNetwork();
  if (chainId !== expected) throw new Error(`RPC for ${hre.network.name} answered chainId ${chainId}, expected ${expected}`);

  console.log(`\n─── AnetAtomicSwap Deployment ─────────────────────────`);
  console.log(`Network     : ${hre.network.name} (chainId ${chainId})`);
  console.log(`Deployer    : ${deployer.address}`);
  console.log(`Balance     : ${hre.ethers.formatEther(await hre.ethers.provider.getBalance(deployer.address))} BNB`);

  const tokens = await resolveTokens(chainId);
  const treasury = resolveTreasury(chainId);
  const args = [...NAMES.map((n) => tokens[n]), treasury, FEE_BPS];
  if (new Set(args.slice(0, 4).map((a) => a.toLowerCase())).size !== 4) throw new Error("the three tokens and the treasury must be distinct");
  for (const name of NAMES) console.log(`${name.padEnd(12)}: ${tokens[name]}  (${await describeToken(tokens[name])})`);
  console.log(`TREASURY    : ${treasury}`);
  console.log(`FEE_BPS     : ${FEE_BPS} (${Number(FEE_BPS) / 100} %, paid by the buyer on top, only on claim)`);
  const encoded = hre.ethers.AbiCoder.defaultAbiCoder().encode(["address", "address", "address", "address", "uint256"], args);
  console.log(`Constructor : (${args.join(", ")})`);
  console.log(`ABI-encoded : ${encoded.slice(2)}`);
  console.log(`───────────────────────────────────────────────────────\n`);

  const Swap = await hre.ethers.getContractFactory("AnetAtomicSwap");
  const swap = await Swap.deploy(...args);
  await swap.waitForDeployment();
  const address = await swap.getAddress();
  console.log(`✓ AnetAtomicSwap deployed: ${address}`);
  console.log(`  Tx hash               : ${swap.deploymentTransaction()?.hash}`);

  const readBack = [await swap.USDT(), await swap.USDC(), await swap.WANET(), await swap.TREASURY(), await swap.FEE_BPS()];
  if (readBack.some((a, i) => a !== args[i])) throw new Error(`read-back mismatch: ${readBack.join(", ")}`);
  console.log(`  USDT/USDC/WANET/TREASURY/FEE_BPS(): match the constructor arguments`);

  const explorer = EXPLORERS[Number(chainId)];
  if (explorer) console.log(`  Explorer              : ${explorer}/address/${address}`);

  if (process.env.VERIFY_CONTRACT === "true" && explorer) {
    console.log("\nWaiting for 5 confirmations before verifying…");
    await swap.deploymentTransaction()?.wait(5);
    try {
      await hre.run("verify:verify", { address, constructorArguments: args });
      console.log("✓ Verified on BscScan.");
    } catch (e) {
      console.warn("Verification failed (may already be verified):", e.message);
    }
  }

  if (!explorer) {
    console.log(`\nDry run on ${hre.network.name}: nothing left this machine.\n`);
    return address;
  }
  console.log(`\nNEXT STEPS:`);
  console.log(`  1. Verify: npx hardhat verify --network ${hre.network.name} ${address} ${args.join(" ")}`);
  console.log(`  2. Publish the address only after BscScan shows the verified source (ATOMIC_SWAP.md).`);
  console.log(`  3. Point the swap UI and the keepers at ${address}.\n`);

  return address;
}

module.exports = { BSC_TOKENS, TREASURY, FEE_BPS };

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
