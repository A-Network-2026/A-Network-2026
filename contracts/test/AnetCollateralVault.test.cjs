// SPDX-License-Identifier: MIT
//
// AnetCollateralVault.test.cjs — the Universal Bridge's collateral vault (rmp-site/engineering/BRIDGE_ARCHITECTURE.md,
// BRIDGE_THREAT_MODEL.md): deposits arrive in full and pay their fee to the treasury; collateral leaves only for an
// attested redemption, once, within caps and never beyond what is outstanding; signatures are bound to this chain,
// this vault and the A Network chain id; nobody can withdraw the collateral.

const { expect } = require("chai");
const hre = require("hardhat");

const ETH = (n) => hre.ethers.parseEther(String(n));
const ANET_TESTNET = "anet-testnet-1";
const RECIPIENT_L1 = "ANETE53B24FD164529753D5B2CEA1251D616C923";
const REDEEM_TYPES = {
  Redeem: [
    { name: "anetChain", type: "bytes32" },
    { name: "redeemId", type: "bytes32" },
    { name: "recipient", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
};
const byAddress = (a, b) => (BigInt(a.address) < BigInt(b.address) ? -1 : 1);

async function deadline(seconds = 3600) {
  return BigInt((await hre.ethers.provider.getBlock("latest")).timestamp + seconds);
}

describe("AnetCollateralVault", () => {
  let vault, usdt, admin, pauser, user, payee, treasury, s1, s2, s3, chainId;

  const config = (token, over = {}) => ({
    token, anetChainId: ANET_TESTNET, treasury: treasury.address, depositFeeBps: 10, releaseFeeBps: 10,
    admin: admin.address, pauser: pauser.address, signers: [s1, s2, s3].sort(byAddress).map((s) => s.address), threshold: 2,
    maxPerTx: ETH(1000), maxPerRecipient24h: ETH(5000), maxGlobal24h: ETH(20000), ...over,
  });

  // Signatures of `signers` (sorted by address) over redemption `r`, for `v` (default: the vault) and `chain`.
  async function sign(r, signers, { v = vault, chain = ANET_TESTNET, onChainId = chainId } = {}) {
    const domain = { name: "AnetCollateralVault", version: "1", chainId: onChainId, verifyingContract: await v.getAddress() };
    const message = { anetChain: hre.ethers.id(chain), ...r };
    return Promise.all([...signers].sort(byAddress).map((s) => s.signTypedData(domain, REDEEM_TYPES, message)));
  }
  const redemption = async (over = {}) => ({ redeemId: hre.ethers.id("block 1200 record 0"), recipient: payee.address, amount: ETH(100), deadline: await deadline(), ...over });

  beforeEach(async () => {
    [admin, pauser, user, payee, treasury, s1, s2, s3] = await hre.ethers.getSigners();
    chainId = Number((await hre.ethers.provider.getNetwork()).chainId);
    usdt = await (await hre.ethers.getContractFactory("MockERC20")).deploy("Test USDT", "tUSDT", 18);
    vault = await (await hre.ethers.getContractFactory("AnetCollateralVault")).deploy(config(await usdt.getAddress()));
    await usdt.mint(user.address, ETH(10000));
    await usdt.connect(user).approve(await vault.getAddress(), ETH(10000));
  });

  it("deposit: locks the full amount, pays the 0.10 % fee to the treasury, credits the rest and emits its id", async () => {
    const id = hre.ethers.keccak256(hre.ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "address", "uint256"], [chainId, await vault.getAddress(), 1]));
    await expect(vault.connect(user).deposit(ETH(1000), RECIPIENT_L1))
      .to.emit(vault, "Deposited").withArgs(id, 1, user.address, RECIPIENT_L1, ETH(999), ETH(1));
    expect(await usdt.balanceOf(await vault.getAddress())).to.equal(ETH(999));
    expect(await usdt.balanceOf(treasury.address)).to.equal(ETH(1));
    expect(await vault.outstanding()).to.equal(ETH(999));
    expect(await vault.collateral()).to.equal(await vault.outstanding());
  });

  it("deposit: refuses nothing, a malformed A Network address and a token that arrives short", async () => {
    await expect(vault.connect(user).deposit(0, RECIPIENT_L1)).to.be.revertedWith("Vault: amount=0");
    for (const bad of [RECIPIENT_L1.toLowerCase(), RECIPIENT_L1.slice(0, -1), `BNET${RECIPIENT_L1.slice(4)}`, `${RECIPIENT_L1.slice(0, -1)}G`, "0x" + "12".repeat(20)]) {
      await expect(vault.connect(user).deposit(ETH(1), bad)).to.be.revertedWith("Vault: not an A Network address");
    }
    const fot = await (await hre.ethers.getContractFactory("MockFeeOnTransferToken")).deploy(100);
    const v2 = await (await hre.ethers.getContractFactory("AnetCollateralVault")).deploy(config(await fot.getAddress()));
    await fot.mint(user.address, ETH(10));
    await fot.connect(user).approve(await v2.getAddress(), ETH(10));
    await expect(v2.connect(user).deposit(ETH(10), RECIPIENT_L1)).to.be.revertedWith("Vault: transfer amount mismatch");
  });

  it("release: 2 of 3 attesters pay the redeemer (less the 0.10 % fee) exactly once", async () => {
    await vault.connect(user).deposit(ETH(1000), RECIPIENT_L1);
    const r = await redemption();
    const sigs = await sign(r, [s1, s3]);
    await expect(vault.release(r, sigs)).to.emit(vault, "Released").withArgs(r.redeemId, payee.address, ETH(100), ETH("99.9"), ETH("0.1"), 2);
    expect(await usdt.balanceOf(payee.address)).to.equal(ETH("99.9"));
    expect(await usdt.balanceOf(treasury.address)).to.equal(ETH("1.1"));
    expect(await vault.outstanding()).to.equal(ETH(899));
    expect(await vault.collateral()).to.equal(ETH(899), "collateral = outstanding after fees");
    await expect(vault.release(r, sigs)).to.be.revertedWith("Vault: redemption used");
  });

  it("release: refuses one signature, a stranger's, unsorted ones, another A Network chain's, another vault's or another chain's", async () => {
    await vault.connect(user).deposit(ETH(1000), RECIPIENT_L1);
    const r = await redemption();
    await expect(vault.release(r, await sign(r, [s1]))).to.be.revertedWith("Vault: not enough signatures");
    await expect(vault.release(r, await sign(r, [s1, user]))).to.be.revertedWith("Vault: not a signer");
    await expect(vault.release(r, (await sign(r, [s1, s2])).reverse())).to.be.revertedWith("Vault: sigs not sorted/unique");
    await expect(vault.release(r, await sign(r, [s1, s2], { chain: "anet-private-mainnet-1" }))).to.be.reverted;
    const other = await (await hre.ethers.getContractFactory("AnetCollateralVault")).deploy(config(await usdt.getAddress()));
    await expect(vault.release(r, await sign(r, [s1, s2], { v: other }))).to.be.reverted;
    await expect(vault.release(r, await sign(r, [s1, s2], { onChainId: 56 }))).to.be.reverted;
    await expect(vault.release({ ...r, amount: ETH(101) }, await sign(r, [s1, s2]))).to.be.reverted;
    // The same signature's high-s twin (it recovers the same signer) is refused.
    const [a, b] = await sign(r, [s1, s2]);
    const sig = hre.ethers.Signature.from(a);
    const N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
    const twin = hre.ethers.concat([sig.r, hre.ethers.toBeHex(N - BigInt(sig.s), 32), sig.v === 27 ? "0x1c" : "0x1b"]);
    await expect(vault.release(r, [twin, b])).to.be.revertedWith("Vault: bad sig");
    await vault.release(r, [a, b]);
  });

  it("release: never after its deadline, above the caps or beyond what is outstanding", async () => {
    await vault.connect(user).deposit(ETH(3000), RECIPIENT_L1);
    const late = await redemption({ deadline: (await deadline()) - 7200n });
    await expect(vault.release(late, await sign(late, [s1, s2]))).to.be.revertedWith("Vault: expired");
    const big = await redemption({ amount: ETH(1001) });
    await expect(vault.release(big, await sign(big, [s1, s2]))).to.be.revertedWith("Vault: > per-tx cap");
    const empty = await (await hre.ethers.getContractFactory("AnetCollateralVault")).deploy(config(await usdt.getAddress()));
    const r = await redemption();
    await expect(empty.release(r, await sign(r, [s1, s2], { v: empty }))).to.be.revertedWith("Vault: more than outstanding");
  });

  it("pause stops deposits and releases; only the admin lifts it; nobody can take the collateral", async () => {
    await vault.connect(user).deposit(ETH(1000), RECIPIENT_L1);
    await vault.connect(pauser).pause();
    await expect(vault.connect(user).deposit(ETH(1), RECIPIENT_L1)).to.be.revertedWith("Vault: paused");
    const r = await redemption();
    await expect(vault.release(r, await sign(r, [s1, s2]))).to.be.revertedWith("Vault: paused");
    await expect(vault.connect(pauser).unpause()).to.be.revertedWith("Vault: not admin");
    await vault.connect(admin).unpause();
    await expect(vault.connect(admin).rescueOtherToken(await usdt.getAddress(), admin.address, 1)).to.be.revertedWith("Vault: cannot rescue the collateral");
    const abi = vault.interface.fragments.filter((f) => f.type === "function").map((f) => f.name);
    expect(abi.filter((n) => /withdraw|sweep|mint|upgrade/i.test(n))).to.deep.equal([]);
  });

  it("the signer set changes only after the 48 h timelock; fees above 1 % cannot be deployed", async () => {
    const next = [s1, s2].sort(byAddress).map((s) => s.address);
    const tx = await vault.connect(admin).scheduleSignerSet(next, 2);
    const id = (await tx.wait()).logs.map((l) => vault.interface.parseLog(l)).find((e) => e && e.name === "ChangeScheduled").args.id;
    await expect(vault.connect(admin).executeSignerSet(next, 2, id)).to.be.revertedWith("Vault: timelock");
    await hre.network.provider.send("evm_increaseTime", [48 * 3600]);
    await hre.network.provider.send("evm_mine");
    await vault.connect(admin).executeSignerSet(next, 2, id);
    expect(await vault.isSigner(s3.address)).to.equal(false);
    const Vault = await hre.ethers.getContractFactory("AnetCollateralVault");
    await expect(Vault.deploy(config(await usdt.getAddress(), { depositFeeBps: 101 }))).to.be.revertedWith("Vault: fee > 1%");
  });
});
