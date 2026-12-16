/**
 * build-atomic-swap-page.js — Embed the compiled AnetAtomicSwap creation bytecode (and the compiler
 * settings BscScan verification needs) in tools/deploy-atomic-swap.html, the MetaMask deploy page.
 *
 * Run after any change to src/AnetAtomicSwap.sol; test/AnetAtomicSwap.test.cjs fails until you do:
 *   npm run build:atomicswap-page
 * Compiles, then rewrites only the <script type="application/json" id="contract"> block. Deploys
 * nothing and contacts no network.
 */

const fs = require("node:fs");
const path = require("node:path");
const hre = require("hardhat");

const PAGE = path.join(__dirname, "..", "..", "tools", "deploy-atomic-swap.html");
const BLOCK = /(<script type="application\/json" id="contract">)[\s\S]*?(<\/script>)/;
const FQN = "src/AnetAtomicSwap.sol:AnetAtomicSwap";

async function main() {
  await hre.run("compile", { quiet: true });
  const artifact = await hre.artifacts.readArtifact(FQN);
  const buildInfo = await hre.artifacts.getBuildInfo(FQN);
  if (!buildInfo) throw new Error(`no build info for ${FQN}`);
  const { optimizer, evmVersion } = buildInfo.input.settings;
  const iface = new hre.ethers.Interface(artifact.abi);

  const payload = {
    contractName: artifact.contractName,
    sourceName: artifact.sourceName,
    compiler: `v${buildInfo.solcLongVersion}`,
    optimizer,
    evmVersion,
    license: "MIT",
    constructor: iface.deploy.inputs.map((p) => `${p.type} ${p.name}`),
    selectors: Object.fromEntries(["USDT", "USDC", "WANET"].map((n) => [n, iface.getFunction(n).selector])),
    bytecode: artifact.bytecode,
  };
  const json = JSON.stringify(payload, null, 2).replace(/</g, "\\u003c");

  const html = fs.readFileSync(PAGE, "utf8");
  if (!BLOCK.test(html)) throw new Error(`${PAGE}: <script type="application/json" id="contract"> block not found`);
  const next = html.replace(BLOCK, (_, open, close) => `${open}\n${json}\n${close}`);
  if (next === html) {
    console.log(`${path.relative(process.cwd(), PAGE)} is up to date.`);
  } else {
    fs.writeFileSync(PAGE, next);
    console.log(`Wrote ${path.relative(process.cwd(), PAGE)}.`);
  }
  console.log(`  ${payload.contractName}: ${(artifact.bytecode.length - 2) / 2} bytes of creation code, ` +
    `${(artifact.deployedBytecode.length - 2) / 2} bytes deployed; ${payload.compiler}, ` +
    `optimizer ${optimizer.enabled ? `on (${optimizer.runs} runs)` : "off"}, EVM ${evmVersion}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
