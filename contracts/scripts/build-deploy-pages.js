/**
 * build-deploy-pages.js — Embed the compiled creation bytecode (and the compiler settings BscScan
 * verification needs) in the MetaMask deploy pages:
 *   tools/deploy-atomic-swap.html   AnetAtomicSwap
 *   tools/deploy-fee-router.html    AnetFeeRouter
 *
 * Run after any change to either contract; test/AnetAtomicSwap.test.cjs and test/AnetFeeRouter.test.cjs
 * fail until you do:
 *   npm run build:deploy-pages          (npm run build:atomicswap-page is the same command)
 * Compiles, then rewrites only each page's <script type="application/json" id="contract"> block.
 * Deploys nothing and contacts no network.
 */

const fs = require("node:fs");
const path = require("node:path");
const hre = require("hardhat");

const TOOLS = path.join(__dirname, "..", "..", "tools");
const BLOCK = /(<script type="application\/json" id="contract">)[\s\S]*?(<\/script>)/;
// `getters`: what the page reads back after deploying, one per constructor argument, in order.
const PAGES = [
  { page: "deploy-atomic-swap.html", fqn: "src/AnetAtomicSwap.sol:AnetAtomicSwap", getters: ["USDT", "USDC", "WANET", "TREASURY", "FEE_BPS"] },
  { page: "deploy-fee-router.html", fqn: "src/AnetFeeRouter.sol:AnetFeeRouter", getters: ["router", "treasury", "feeNumerator"] },
];

async function build({ page, fqn, getters }) {
  const file = path.join(TOOLS, page);
  const artifact = await hre.artifacts.readArtifact(fqn);
  const buildInfo = await hre.artifacts.getBuildInfo(fqn);
  if (!buildInfo) throw new Error(`no build info for ${fqn}`);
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
    selectors: Object.fromEntries(getters.map((n) => [n, iface.getFunction(n).selector])),
    bytecode: artifact.bytecode,
  };
  const json = JSON.stringify(payload, null, 2).replace(/</g, "\\u003c");

  const html = fs.readFileSync(file, "utf8");
  if (!BLOCK.test(html)) throw new Error(`${file}: <script type="application/json" id="contract"> block not found`);
  const next = html.replace(BLOCK, (_, open, close) => `${open}\n${json}\n${close}`);
  if (next === html) {
    console.log(`${path.relative(process.cwd(), file)} is up to date.`);
  } else {
    fs.writeFileSync(file, next);
    console.log(`Wrote ${path.relative(process.cwd(), file)}.`);
  }
  console.log(`  ${payload.contractName}: ${(artifact.bytecode.length - 2) / 2} bytes of creation code, ` +
    `${(artifact.deployedBytecode.length - 2) / 2} bytes deployed; ${payload.compiler}, ` +
    `optimizer ${optimizer.enabled ? `on (${optimizer.runs} runs)` : "off"}, EVM ${evmVersion}.`);
}

async function main() {
  await hre.run("compile", { quiet: true });
  for (const page of PAGES) await build(page);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
