// SPDX-License-Identifier: MIT
//
// AnetVaultGovernor.test.cjs: the vault's admin without a key. Admin actions run only when the
// vault's current signers reach the threshold, anyone may submit them, and a signer rotation
// hands control to the new set.

const { expect } = require("chai");
const hre = require("hardhat");

const ETH = (n) => hre.ethers.parseEther(String(n));
const ACTION_TYPES = {
  Action: [
    { name: "data", type: "bytes" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
};
const byAddress = (a, b) => (BigInt(a.address) < BigInt(b.address) ? -1 : 1);

describe("AnetVaultGovernor", function () {
  let vault, governor, chainId, deadline;
  let admin, pauser, outsider, s1, s2, s3, n1, n2, n3;

  async function sign(signers, data, nonce = undefined) {
    const n = nonce === undefined ? await governor.nonce() : nonce;
    const domain = { name: "AnetVaultGovernor", version: "1", chainId, verifyingContract: await governor.getAddress() };
    const sigs = [];
    for (const s of [...signers].sort(byAddress)) sigs.push(await s.signTypedData(domain, ACTION_TYPES, { data, nonce: n, deadline }));
    return sigs;
  }
  const call = (fn, args = []) => vault.interface.encodeFunctionData(fn, args);

  beforeEach(async function () {
    [admin, pauser, outsider, s1, s2, s3, n1, n2, n3] = await hre.ethers.getSigners();
    const token = await (await hre.ethers.getContractFactory("MockERC20")).deploy("A Network", "ANET", 18);
    const signers = [s1, s2, s3].sort(byAddress).map((s) => s.address);
    vault = await (await hre.ethers.getContractFactory("AnetBridgeVault")).deploy(
      await token.getAddress(), admin.address, pauser.address, signers, 2, ETH(10_000), ETH(50_000), ETH(250_000));
    governor = await (await hre.ethers.getContractFactory("AnetVaultGovernor")).deploy(await vault.getAddress());
    chainId = Number((await hre.ethers.provider.getNetwork()).chainId);
    deadline = (await hre.ethers.provider.getBlock("latest")).timestamp + 3600;

    await vault.connect(pauser).pause();
    await vault.connect(admin).transferAdmin(await governor.getAddress());
    await governor.connect(outsider).acceptAdmin();
  });

  it("takes the admin role from the key through the two-step hand-over", async function () {
    expect(await vault.admin()).to.equal(await governor.getAddress());
    await expect(vault.connect(admin).unpause()).to.be.revertedWith("Vault: not admin");
  });

  it("runs an action signed by 2 of the 3 current signers, submitted by anyone", async function () {
    const data = call("unpause");
    await expect(governor.connect(outsider).execute(data, deadline, await sign([s1, s3], data)))
      .to.emit(governor, "Executed");
    expect(await vault.paused()).to.equal(false);
    expect(await governor.nonce()).to.equal(1n);
  });

  it("refuses too few, unsorted, repeated, outside, replayed and expired signatures", async function () {
    const data = call("unpause");
    const [a, b] = await sign([s1, s2], data);
    await expect(governor.execute(data, deadline, [a])).to.be.revertedWith("Governor: not enough signatures");
    await expect(governor.execute(data, deadline, [b, a])).to.be.revertedWith("Governor: sigs not sorted/unique");
    await expect(governor.execute(data, deadline, [a, a])).to.be.revertedWith("Governor: sigs not sorted/unique");
    await expect(governor.execute(data, deadline, await sign([s1, outsider], data))).to.be.revertedWith("Governor: not a signer");
    await expect(governor.execute(data, deadline - 7200, await sign([s1, s2], data))).to.be.reverted;

    await governor.execute(data, deadline, [a, b]);
    await expect(governor.execute(data, deadline, [a, b])).to.be.reverted;

    await hre.network.provider.send("evm_increaseTime", [7200]);
    await hre.network.provider.send("evm_mine");
    const pause = call("pause");
    await expect(governor.execute(pause, deadline, await sign([s1, s2], pause))).to.be.revertedWith("Governor: expired");
  });

  it("lets the signers rotate themselves; afterwards only the new set governs", async function () {
    const next = [n1, n2, n3].sort(byAddress).map((s) => s.address);
    const schedule = call("scheduleSignerSet", [next, 2]);
    const receipt = await (await governor.execute(schedule, deadline, await sign([s1, s2], schedule))).wait();
    const id = receipt.logs.map((l) => { try { return vault.interface.parseLog(l); } catch { return null; } })
      .find((e) => e && e.name === "ChangeScheduled").args.id;

    const execute = call("executeSignerSet", [next, 2, id]);
    await expect(governor.execute(execute, deadline, await sign([s2, s3], execute))).to.be.revertedWith("Vault: timelock");

    await hre.network.provider.send("evm_increaseTime", [48 * 3600 + 1]);
    await hre.network.provider.send("evm_mine");
    deadline = (await hre.ethers.provider.getBlock("latest")).timestamp + 3600;
    await governor.execute(execute, deadline, await sign([s2, s3], execute));
    expect(await vault.signers()).to.deep.equal(next);

    const unpause = call("unpause");
    await expect(governor.execute(unpause, deadline, await sign([s1, s2], unpause))).to.be.revertedWith("Governor: not a signer");
    await governor.execute(unpause, deadline, await sign([n1, n3], unpause));
    expect(await vault.paused()).to.equal(false);
  });
});
