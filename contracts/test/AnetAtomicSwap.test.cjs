// SPDX-License-Identifier: MIT
//
// AnetAtomicSwap.test.cjs
// ─────────────────────────────────────────────────────────────────────────────
// BNB Chain side of the P2P ANET atomic swap (hashed timelock). Proves:
//   • lock() pulls exactly `amount` (+ the fee) of an allowlisted token under a
//     deterministic id, and refuses everything else (other tokens,
//     fee-on-transfer tokens, bad parameters, BNB);
//   • claim() with the sha256 preimage before the timelock pays the recipient,
//     whoever calls it, and publishes the preimage in the Claimed event;
//   • refund() from the timelock on pays the sender, whoever calls it;
//   • the fee (FEE_BPS on top of `amount`) is kept only on claim, accrued, and
//     swept by anyone to the immutable treasury; a token that refuses the
//     treasury never blocks a claim; refunds are fee-free;
//   • every lock settles exactly once, re-entrancy is blocked, and there is no
//     privileged function at all;
//   • the hashlock is sha256 over the 32-byte secret, byte-identical to Node's
//     crypto sha256 (the function the Layer 1 side uses).

const { expect } = require("chai");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const hre = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-network-helpers");

const { ethers } = hre;
const HOUR = 3600;
const DAY = 24 * HOUR;
const E = (n) => ethers.parseUnits(String(n), 18);
const State = { None: 0n, Open: 1n, Claimed: 2n, Refunded: 3n };
// A fixed gas limit skips eth_estimateGas, so a call that must revert is mined
// at exactly the timestamp set by time.setNextBlockTimestamp.
const GAS = { gasLimit: 500_000 };

/** sha256 exactly as the Layer 1 computes it (Node's crypto). */
const sha256 = (hex) => "0x" + crypto.createHash("sha256").update(Buffer.from(hex.slice(2), "hex")).digest("hex");
const secret = () => "0x" + crypto.randomBytes(32).toString("hex");
const REF = ethers.id("l1-lock:example");
const TREASURY = "0x4F7219FB43289DFB58CEe363DED15CeD19670A91"; // A Network company revenue treasury

// Fixed vector: S = 0x01 0x02 … 0x20, H = sha256(S) as computed by Node's crypto.
const VECTOR_S = "0x0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20";
const VECTOR_H = "0xae216c2ef5247a3782c135efa279a3e4cdc61094270f5d2be58c6204b7a612c9";

function revertReason(data) {
  expect(ethers.dataSlice(data, 0, 4)).to.equal("0x08c379a0"); // Error(string)
  return ethers.AbiCoder.defaultAbiCoder().decode(["string"], ethers.dataSlice(data, 4))[0];
}

/** Fee 0 by default, so the HTLC tests keep round numbers; the fee has its own section. */
async function deploySwap(tokens, feeBps = 0n) {
  const Swap = await ethers.getContractFactory("AnetAtomicSwap");
  const swap = await Swap.deploy(...tokens, TREASURY, feeBps);
  await swap.waitForDeployment();
  return swap;
}

async function baseFixture() {
  const [deployer, buyer, seller, keeper, other] = await ethers.getSigners();
  const Mock = await ethers.getContractFactory("MockERC20");
  const usdt = await Mock.deploy("Tether USD", "USDT", 18);
  const usdc = await Mock.deploy("USD Coin", "USDC", 18);
  const wanet = await Mock.deploy("A Network", "ANET", 18);
  const stranger = await Mock.deploy("Not Allowed", "NOPE", 18);
  const swap = await deploySwap([usdt, usdc, wanet]);
  for (const t of [usdt, usdc, wanet, stranger]) {
    await t.mint(buyer.address, E(10_000));
    await t.connect(buyer).approve(swap, ethers.MaxUint256);
  }
  return { swap, usdt, usdc, wanet, stranger, deployer, buyer, seller, keeper, other };
}

/** One open lock: the buyer pays 250 USDT to the seller for 48 h under H = sha256(S). */
async function openLockFixture() {
  const f = await baseFixture();
  const S = secret();
  const H = sha256(S);
  const amount = E(250);
  const timelock = BigInt(await time.latest()) + BigInt(48 * HOUR);
  const tx = await f.swap.connect(f.buyer).lock(f.usdt, f.seller.address, amount, H, timelock, REF);
  const id = await lockedId(f.swap, tx);
  return { ...f, S, H, amount, timelock, id };
}

async function lockedId(swap, tx) {
  const receipt = await tx.wait();
  const swapAddress = await swap.getAddress();
  const ev = receipt.logs
    .filter((l) => l.address === swapAddress)
    .map((l) => swap.interface.parseLog(l))
    .find((e) => e && e.name === "Locked");
  expect(ev, "Locked event").to.not.be.undefined;
  return ev.args.id;
}

async function expectedId(swap, { sender, recipient, token, amount, hashlock, timelock, ref, nonce }) {
  const { chainId } = await ethers.provider.getNetwork();
  return ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
    ["uint256", "address", "address", "address", "address", "uint256", "bytes32", "uint256", "bytes32", "uint256"],
    [chainId, await swap.getAddress(), sender, recipient, await ethers.resolveAddress(token), amount, hashlock, timelock, ref, nonce]
  ));
}

describe("AnetAtomicSwap", () => {
  // ── Deployment ────────────────────────────────────────────────────────────

  describe("deployment", () => {
    it("fixes the three allowlisted tokens and the timelock bounds", async () => {
      const { swap, usdt, usdc, wanet, stranger } = await loadFixture(baseFixture);
      const addrs = await Promise.all([usdt, usdc, wanet].map((t) => t.getAddress()));
      expect(await swap.USDT()).to.equal(addrs[0]);
      expect(await swap.USDC()).to.equal(addrs[1]);
      expect(await swap.WANET()).to.equal(addrs[2]);
      expect(await swap.allowedTokens()).to.deep.equal(addrs);
      for (const a of addrs) expect(await swap.isAllowedToken(a)).to.equal(true);
      expect(await swap.isAllowedToken(stranger)).to.equal(false);
      expect(await swap.isAllowedToken(ethers.ZeroAddress)).to.equal(false);
      expect(await swap.MIN_TIMELOCK()).to.equal(BigInt(HOUR));
      expect(await swap.MAX_TIMELOCK()).to.equal(BigInt(30 * DAY));
      expect(await swap.nonce()).to.equal(0n);
    });

    it("rejects a zero, duplicate or code-less token", async () => {
      const { usdt, usdc, other } = await loadFixture(baseFixture);
      const Swap = await ethers.getContractFactory("AnetAtomicSwap");
      await expect(Swap.deploy(ethers.ZeroAddress, usdc, usdt, TREASURY, 0n)).to.be.revertedWith("AtomicSwap: token=0");
      await expect(Swap.deploy(usdt, usdc, usdt, TREASURY, 0n)).to.be.revertedWith("AtomicSwap: duplicate token");
      await expect(Swap.deploy(usdt, usdc, other.address, TREASURY, 0n)).to.be.revertedWith("AtomicSwap: token is not a contract");
    });

    it("rejects a zero treasury, a token as treasury and a fee above MAX_FEE_BPS (1 %)", async () => {
      const { usdt, usdc, wanet } = await loadFixture(baseFixture);
      const Swap = await ethers.getContractFactory("AnetAtomicSwap");
      await expect(Swap.deploy(usdt, usdc, wanet, ethers.ZeroAddress, 25n)).to.be.revertedWith("AtomicSwap: treasury=0");
      for (const t of [usdt, usdc, wanet]) {
        await expect(Swap.deploy(usdt, usdc, wanet, t, 25n)).to.be.revertedWith("AtomicSwap: treasury is a token");
      }
      await expect(Swap.deploy(usdt, usdc, wanet, TREASURY, 101n)).to.be.revertedWith("AtomicSwap: fee too high");
      const max = await Swap.deploy(usdt, usdc, wanet, TREASURY, 100n);
      expect(await max.TREASURY()).to.equal(TREASURY);
      expect(await max.FEE_BPS()).to.equal(100n);
    });

    it("has no owner, admin, pause, upgrade or withdraw function, and refuses BNB", async () => {
      const { swap, buyer, seller, usdt } = await loadFixture(baseFixture);
      const names = swap.interface.fragments.filter((f) => f.type === "function").map((f) => f.name).sort();
      expect(names).to.deep.equal([
        "BPS_DENOMINATOR", "FEE_BPS", "MAX_FEE_BPS", "MAX_TIMELOCK", "MIN_TIMELOCK", "TREASURY", "USDC", "USDT", "WANET",
        "allowedTokens", "claim", "feeOf", "feesAccrued", "getLock", "isAllowedToken", "lock", "nonce", "refund", "sweepFees",
      ]);
      const payable = swap.interface.fragments.filter((f) => f.payable);
      expect(payable, "payable functions").to.deep.equal([]);

      await expect(buyer.sendTransaction({ to: swap, value: 1n })).to.be.reverted;
      const timelock = BigInt(await time.latest()) + BigInt(48 * HOUR);
      const data = swap.interface.encodeFunctionData("lock", [await usdt.getAddress(), seller.address, E(1), sha256(secret()), timelock, REF]);
      await expect(buyer.sendTransaction({ to: swap, data, value: 1n })).to.be.reverted;
      expect(await ethers.provider.getBalance(swap)).to.equal(0n);
    });
  });

  // ── lock ──────────────────────────────────────────────────────────────────

  describe("lock", () => {
    it("pulls exactly the amount, stores the lock once under a deterministic id and emits Locked", async () => {
      const { swap, usdt, buyer, seller } = await loadFixture(baseFixture);
      const H = sha256(secret());
      const amount = E(250);
      const timelock = BigInt(await time.latest()) + BigInt(48 * HOUR);
      const params = { sender: buyer.address, recipient: seller.address, token: usdt, amount, hashlock: H, timelock, ref: REF };
      const id0 = await expectedId(swap, { ...params, nonce: 0n });

      expect(await swap.connect(buyer).lock.staticCall(usdt, seller.address, amount, H, timelock, REF)).to.equal(id0);
      const tx = swap.connect(buyer).lock(usdt, seller.address, amount, H, timelock, REF);
      await expect(tx)
        .to.emit(swap, "Locked")
        .withArgs(id0, buyer.address, seller.address, await usdt.getAddress(), amount, H, timelock, REF);
      await expect(tx).to.changeTokenBalances(usdt, [buyer, swap], [-amount, amount]);

      const l = await swap.getLock(id0);
      expect(l.sender).to.equal(buyer.address);
      expect(l.recipient).to.equal(seller.address);
      expect(l.token).to.equal(await usdt.getAddress());
      expect(l.amount).to.equal(amount);
      expect(l.hashlock).to.equal(H);
      expect(l.timelock).to.equal(timelock);
      expect(l.ref).to.equal(REF);
      expect(l.state).to.equal(State.Open);
      expect(await swap.nonce()).to.equal(1n);

      // The same parameters again make a second, distinct lock (the nonce is part of the id).
      const id1 = await expectedId(swap, { ...params, nonce: 1n });
      expect(id1).to.not.equal(id0);
      await expect(swap.connect(buyer).lock(usdt, seller.address, amount, H, timelock, REF))
        .to.emit(swap, "Locked").withArgs(id1, buyer.address, seller.address, await usdt.getAddress(), amount, H, timelock, REF);
      expect(await usdt.balanceOf(swap)).to.equal(2n * amount);

      // Unknown ids read as an empty lock.
      expect((await swap.getLock(ethers.ZeroHash)).state).to.equal(State.None);
    });

    it("accepts each of the three tokens", async () => {
      const { swap, usdt, usdc, wanet, buyer, seller } = await loadFixture(baseFixture);
      const timelock = BigInt(await time.latest()) + BigInt(48 * HOUR);
      for (const t of [usdt, usdc, wanet]) {
        await expect(swap.connect(buyer).lock(t, seller.address, E(1), sha256(secret()), timelock, REF)).to.emit(swap, "Locked");
        expect(await t.balanceOf(swap)).to.equal(E(1));
      }
    });

    it("rejects a token outside the allowlist", async () => {
      const { swap, stranger, buyer, seller } = await loadFixture(baseFixture);
      const timelock = BigInt(await time.latest()) + BigInt(48 * HOUR);
      await expect(swap.connect(buyer).lock(stranger, seller.address, E(1), sha256(secret()), timelock, REF))
        .to.be.revertedWith("AtomicSwap: token not allowed");
      await expect(swap.connect(buyer).lock(ethers.ZeroAddress, seller.address, E(1), sha256(secret()), timelock, REF))
        .to.be.revertedWith("AtomicSwap: token not allowed");
    });

    it("refuses a fee-on-transfer token even when it is allowlisted", async () => {
      const { usdc, wanet, buyer, seller } = await loadFixture(baseFixture);
      const FOT = await ethers.getContractFactory("MockFeeOnTransferToken");
      const fot = await FOT.deploy(100); // burns 1 % of every transfer
      const swap = await deploySwap([fot, usdc, wanet]);
      await fot.mint(buyer.address, E(1_000));
      await fot.connect(buyer).approve(swap, ethers.MaxUint256);
      const timelock = BigInt(await time.latest()) + BigInt(48 * HOUR);

      await expect(swap.connect(buyer).lock(fot, seller.address, E(100), sha256(secret()), timelock, REF))
        .to.be.revertedWith("AtomicSwap: received != amount");
      expect(await fot.balanceOf(buyer.address)).to.equal(E(1_000));
      expect(await swap.nonce()).to.equal(0n);
    });

    it("rejects zero and invalid parameters", async () => {
      const { swap, usdt, buyer, seller } = await loadFixture(baseFixture);
      const H = sha256(secret());
      const timelock = BigInt(await time.latest()) + BigInt(48 * HOUR);
      const lock = (recipient, amount, hashlock) => swap.connect(buyer).lock(usdt, recipient, amount, hashlock, timelock, REF);

      await expect(lock(ethers.ZeroAddress, E(1), H)).to.be.revertedWith("AtomicSwap: recipient=0");
      await expect(lock(buyer.address, E(1), H)).to.be.revertedWith("AtomicSwap: recipient=sender");
      await expect(lock(await swap.getAddress(), E(1), H)).to.be.revertedWith("AtomicSwap: recipient=this");
      await expect(lock(seller.address, 0n, H)).to.be.revertedWith("AtomicSwap: amount=0");
      await expect(lock(seller.address, E(1), ethers.ZeroHash)).to.be.revertedWith("AtomicSwap: hashlock=0");
      expect(await swap.nonce()).to.equal(0n);
    });

    it("accepts a timelock from now + 1 hour to now + 30 days, inclusive, and nothing outside", async () => {
      const { swap, usdt, buyer, seller } = await loadFixture(baseFixture);
      const lockAt = async (now, timelock) => {
        await time.setNextBlockTimestamp(now);
        return swap.connect(buyer).lock(usdt, seller.address, E(1), sha256(secret()), timelock, REF, GAS);
      };
      const t = (await time.latest()) + 100;
      await expect(lockAt(t, t + HOUR - 1)).to.be.revertedWith("AtomicSwap: timelock too soon");
      await expect(lockAt(t + 1, t + 1 + HOUR)).to.emit(swap, "Locked");
      await expect(lockAt(t + 2, t + 2 + 30 * DAY + 1)).to.be.revertedWith("AtomicSwap: timelock too late");
      await expect(lockAt(t + 3, t + 3 + 30 * DAY)).to.emit(swap, "Locked");
      await expect(lockAt(t + 4, t + 3)).to.be.revertedWith("AtomicSwap: timelock too soon"); // in the past
      expect(await swap.nonce()).to.equal(2n);
    });

    it("passes the token's own revert reason through (allowance, balance)", async () => {
      const { swap, usdt, buyer, seller, other } = await loadFixture(baseFixture);
      const timelock = BigInt(await time.latest()) + BigInt(48 * HOUR);
      await expect(swap.connect(other).lock(usdt, seller.address, E(1), sha256(secret()), timelock, REF))
        .to.be.revertedWith("insufficient balance");
      await usdt.mint(other.address, E(1));
      await expect(swap.connect(other).lock(usdt, seller.address, E(1), sha256(secret()), timelock, REF))
        .to.be.revertedWith("insufficient allowance");
      await expect(swap.connect(buyer).lock(usdt, seller.address, E(10_001), sha256(secret()), timelock, REF))
        .to.be.revertedWith("insufficient balance");
    });
  });

  // ── claim ─────────────────────────────────────────────────────────────────

  describe("claim", () => {
    it("pays the recipient with the preimage before the timelock and publishes the preimage", async () => {
      const { swap, usdt, seller, buyer, id, S, amount } = await loadFixture(openLockFixture);
      const tx = swap.connect(seller).claim(id, S);
      await expect(tx).to.emit(swap, "Claimed").withArgs(id, S);
      await expect(tx).to.changeTokenBalances(usdt, [seller, swap, buyer], [amount, -amount, 0n]);
      expect((await swap.getLock(id)).state).to.equal(State.Claimed);
    });

    it("can be called by a third party (keeper): the recipient is paid, never the caller", async () => {
      const { swap, usdt, seller, buyer, keeper, id, S, amount } = await loadFixture(openLockFixture);
      await expect(swap.connect(keeper).claim(id, S))
        .to.changeTokenBalances(usdt, [seller, keeper, buyer, swap], [amount, 0n, 0n, -amount]);
    });

    it("rejects a wrong preimage, including keccak256 in place of sha256", async () => {
      const { swap, usdt, buyer, seller, keeper, id, S, H } = await loadFixture(openLockFixture);
      await expect(swap.connect(keeper).claim(id, secret())).to.be.revertedWith("AtomicSwap: wrong preimage");
      await expect(swap.connect(keeper).claim(id, H)).to.be.revertedWith("AtomicSwap: wrong preimage");
      await expect(swap.connect(keeper).claim(id, ethers.ZeroHash)).to.be.revertedWith("AtomicSwap: wrong preimage");

      // A lock under keccak256(S) cannot be claimed with S: the hash is sha256 only.
      const timelock = BigInt(await time.latest()) + BigInt(48 * HOUR);
      const kId = await lockedId(swap, await swap.connect(buyer).lock(usdt, seller.address, E(1), ethers.keccak256(S), timelock, REF));
      await expect(swap.connect(keeper).claim(kId, S)).to.be.revertedWith("AtomicSwap: wrong preimage");
    });

    it("still works one second before the timelock", async () => {
      const { swap, keeper, id, S, timelock } = await loadFixture(openLockFixture);
      await time.setNextBlockTimestamp(timelock - 1n);
      await expect(swap.connect(keeper).claim(id, S, GAS)).to.emit(swap, "Claimed");
    });

    it("is refused at and after the timelock, when only a refund is possible", async () => {
      const { swap, seller, keeper, id, S, timelock } = await loadFixture(openLockFixture);
      await time.setNextBlockTimestamp(timelock);
      await expect(swap.connect(seller).claim(id, S, GAS)).to.be.revertedWith("AtomicSwap: expired");
      await time.increase(10 * DAY);
      await expect(swap.connect(seller).claim(id, S, GAS)).to.be.revertedWith("AtomicSwap: expired");
      await expect(swap.connect(keeper).refund(id)).to.emit(swap, "Refunded");
    });

    it("settles once: no second claim, no refund after a claim", async () => {
      const { swap, usdt, seller, keeper, id, S, amount, timelock } = await loadFixture(openLockFixture);
      await swap.connect(keeper).claim(id, S);
      await expect(swap.connect(keeper).claim(id, S)).to.be.revertedWith("AtomicSwap: not open");
      await time.increaseTo(timelock);
      await expect(swap.connect(keeper).refund(id)).to.be.revertedWith("AtomicSwap: not open");
      expect(await usdt.balanceOf(seller.address)).to.equal(amount);
      expect(await usdt.balanceOf(swap)).to.equal(0n);
    });

    it("rejects an unknown id", async () => {
      const { swap, keeper, S } = await loadFixture(openLockFixture);
      await expect(swap.connect(keeper).claim(ethers.id("nope"), S)).to.be.revertedWith("AtomicSwap: not open");
    });

    it("keeps concurrent locks in the same token apart", async () => {
      const { swap, usdt, buyer, seller, other, keeper, id, S, amount } = await loadFixture(openLockFixture);
      const S2 = secret();
      const timelock2 = BigInt(await time.latest()) + BigInt(2 * DAY);
      const id2 = await lockedId(swap, await swap.connect(buyer).lock(usdt, other.address, E(40), sha256(S2), timelock2, REF));
      await expect(swap.connect(keeper).claim(id2, S)).to.be.revertedWith("AtomicSwap: wrong preimage");
      await expect(swap.connect(keeper).claim(id2, S2)).to.changeTokenBalances(usdt, [other, seller], [E(40), 0n]);
      expect((await swap.getLock(id)).state).to.equal(State.Open);
      expect(await usdt.balanceOf(swap)).to.equal(amount);
    });
  });

  // ── refund ────────────────────────────────────────────────────────────────

  describe("refund", () => {
    it("is refused before the timelock, down to the last second", async () => {
      const { swap, buyer, id, timelock } = await loadFixture(openLockFixture);
      await expect(swap.connect(buyer).refund(id)).to.be.revertedWith("AtomicSwap: not expired");
      await time.setNextBlockTimestamp(timelock - 1n);
      await expect(swap.connect(buyer).refund(id, GAS)).to.be.revertedWith("AtomicSwap: not expired");
    });

    it("from the timelock on, anyone can refund and the sender is paid", async () => {
      const { swap, usdt, buyer, seller, keeper, id, amount, timelock } = await loadFixture(openLockFixture);
      await time.setNextBlockTimestamp(timelock);
      const tx = swap.connect(keeper).refund(id, GAS);
      await expect(tx).to.emit(swap, "Refunded").withArgs(id);
      await expect(tx).to.changeTokenBalances(usdt, [buyer, keeper, seller, swap], [amount, 0n, 0n, -amount]);
      expect((await swap.getLock(id)).state).to.equal(State.Refunded);
    });

    it("settles once: no second refund, no claim after a refund", async () => {
      const { swap, usdt, buyer, keeper, id, S, timelock } = await loadFixture(openLockFixture);
      await time.increaseTo(timelock);
      await swap.connect(keeper).refund(id);
      await expect(swap.connect(keeper).refund(id)).to.be.revertedWith("AtomicSwap: not open");
      await expect(swap.connect(keeper).claim(id, S)).to.be.revertedWith("AtomicSwap: not open");
      expect(await usdt.balanceOf(buyer.address)).to.equal(E(10_000));
    });

    it("rejects an unknown id", async () => {
      const { swap, keeper } = await loadFixture(openLockFixture);
      await expect(swap.connect(keeper).refund(ethers.id("nope"))).to.be.revertedWith("AtomicSwap: not open");
    });
  });

  // ── Fee ───────────────────────────────────────────────────────────────────

  describe("fee (25 bps on top of the amount, kept only on claim)", () => {
    async function feeFixture() {
      const f = await baseFixture();
      const swap = await deploySwap([f.usdt, f.usdc, f.wanet], 25n);
      await f.usdt.connect(f.buyer).approve(swap, ethers.MaxUint256);
      return { ...f, swap };
    }

    /** The buyer locks `amount` of `token` for the seller for 48 h. */
    async function lockFor(f, token, amount, swap = f.swap) {
      const S = secret();
      const timelock = BigInt(await time.latest()) + BigInt(48 * HOUR);
      const tx = await swap.connect(f.buyer).lock(token, f.seller.address, amount, sha256(S), timelock, REF);
      return { tx, S, timelock, id: await lockedId(swap, tx) };
    }

    it("lock pulls amount + fee; claim pays the recipient exactly amount and accrues the fee; anyone sweeps it to the treasury, once", async () => {
      const f = await loadFixture(feeFixture);
      const { swap, usdt, buyer, seller, keeper, other } = f;
      const amount = E(250);
      const fee = E("0.625"); // 250 * 25 / 10_000
      expect(await swap.feeOf(amount)).to.equal(fee);

      const { tx, S, timelock, id } = await lockFor(f, usdt, amount);
      await expect(tx).to.changeTokenBalances(usdt, [buyer, swap], [-(amount + fee), amount + fee]);
      await expect(tx).to.emit(swap, "Locked")
        .withArgs(id, buyer.address, seller.address, await usdt.getAddress(), amount, sha256(S), timelock, REF);
      expect((await swap.getLock(id)).amount).to.equal(amount);

      await expect(swap.connect(keeper).claim(id, S))
        .to.changeTokenBalances(usdt, [seller, swap, TREASURY], [amount, -amount, 0n]);
      expect(await swap.feesAccrued(usdt)).to.equal(fee);

      const sweep = swap.connect(other).sweepFees(usdt);
      await expect(sweep).to.emit(swap, "FeesSwept").withArgs(await usdt.getAddress(), fee);
      await expect(sweep).to.changeTokenBalances(usdt, [TREASURY, swap, other], [fee, -fee, 0n]);
      expect(await swap.feesAccrued(usdt)).to.equal(0n);
      await expect(swap.connect(other).sweepFees(usdt)).to.be.revertedWith("AtomicSwap: no fees");
    });

    it("a refund returns amount + fee, and a sweep never touches an open lock", async () => {
      const f = await loadFixture(feeFixture);
      const { swap, usdt, buyer, keeper } = f;
      const claimed = await lockFor(f, usdt, E(250));
      const open = await lockFor(f, usdt, E(40));
      await swap.connect(keeper).claim(claimed.id, claimed.S);
      await swap.sweepFees(usdt);
      const total = E(40) + E("0.1"); // amount + fee of the open lock
      expect(await usdt.balanceOf(swap)).to.equal(total);

      await time.increaseTo(open.timelock);
      await expect(swap.connect(keeper).refund(open.id))
        .to.changeTokenBalances(usdt, [buyer, swap, TREASURY], [total, -total, 0n]);
      expect(await swap.feesAccrued(usdt)).to.equal(0n);
    });

    it("a token that refuses the treasury never blocks a claim; the fee stays accrued until a sweep can pay it", async () => {
      const f = await loadFixture(feeFixture);
      const bl = await (await ethers.getContractFactory("MockSwapBlacklistToken")).deploy();
      const swap = await deploySwap([bl, f.usdc, f.wanet], 25n);
      await bl.mint(f.buyer.address, E(1_000));
      await bl.connect(f.buyer).approve(swap, ethers.MaxUint256);
      const { S, id } = await lockFor(f, bl, E(100), swap);
      await bl.setBlocked(TREASURY);

      await expect(swap.connect(f.keeper).claim(id, S)).to.changeTokenBalances(bl, [f.seller], [E(100)]);
      await expect(swap.sweepFees(bl)).to.be.revertedWith("blacklisted");
      expect(await swap.feesAccrued(bl)).to.equal(E("0.25"));

      await bl.setBlocked(ethers.ZeroAddress);
      await expect(swap.sweepFees(bl)).to.changeTokenBalances(bl, [TREASURY, swap], [E("0.25"), -E("0.25")]);
    });

    it("rounds the fee down: below 400 base units it is zero and nothing accrues", async () => {
      const f = await loadFixture(feeFixture);
      const { swap, usdt, buyer, seller, keeper } = f;
      expect(await swap.feeOf(399n)).to.equal(0n);
      expect(await swap.feeOf(400n)).to.equal(1n);
      expect(await swap.feeOf(799n)).to.equal(1n);

      const { tx, S, id } = await lockFor(f, usdt, 399n);
      await expect(tx).to.changeTokenBalances(usdt, [buyer, swap], [-399n, 399n]);
      await expect(swap.connect(keeper).claim(id, S)).to.changeTokenBalances(usdt, [seller, swap], [399n, -399n]);
      expect(await swap.feesAccrued(usdt)).to.equal(0n);
    });
  });

  // ── sha256 compatibility with the Layer 1 ─────────────────────────────────

  describe("sha256 hashlock (Layer 1 compatibility)", () => {
    it("fixed vector: S = 0x01..0x20 gives H = sha256(S) as computed by Node's crypto", async () => {
      expect(ethers.getBytes(VECTOR_S)).to.deep.equal(Uint8Array.from({ length: 32 }, (_, i) => i + 1));
      expect(sha256(VECTOR_S)).to.equal(VECTOR_H);
      expect(ethers.sha256(VECTOR_S)).to.equal(VECTOR_H);

      const { swap, usdt, buyer, seller, keeper } = await loadFixture(baseFixture);
      const timelock = BigInt(await time.latest()) + BigInt(48 * HOUR);
      const id = await lockedId(swap, await swap.connect(buyer).lock(usdt, seller.address, E(5), VECTOR_H, timelock, REF));
      await expect(swap.connect(keeper).claim(id, VECTOR_S)).to.emit(swap, "Claimed").withArgs(id, VECTOR_S);
      expect(await usdt.balanceOf(seller.address)).to.equal(E(5));
    });

    it("the Claimed event carries the preimage, so anyone can read S from the chain", async () => {
      const { swap, keeper, id, S, H } = await loadFixture(openLockFixture);
      const receipt = await (await swap.connect(keeper).claim(id, S)).wait();
      const ev = receipt.logs.map((l) => swap.interface.parseLog(l)).find((e) => e && e.name === "Claimed");
      expect(ev.args.id).to.equal(id);
      expect(ev.args.preimage).to.equal(S);
      expect(sha256(ev.args.preimage)).to.equal(H);

      const [logged] = await swap.queryFilter(swap.filters.Claimed(id));
      expect(logged.args.preimage).to.equal(S);
    });
  });

  // ── Re-entrancy ───────────────────────────────────────────────────────────

  describe("re-entrancy (malicious allowlisted token)", () => {
    async function reentrantFixture() {
      const f = await baseFixture();
      const REE = await ethers.getContractFactory("MockSwapReentrantToken");
      const ree = await REE.deploy();
      const swap = await deploySwap([ree, f.usdc, f.wanet]);
      await ree.mint(f.buyer.address, E(1_000));
      await ree.connect(f.buyer).approve(swap, ethers.MaxUint256);
      const S = secret();
      const timelock = BigInt(await time.latest()) + BigInt(48 * HOUR);
      const id = await lockedId(swap, await swap.connect(f.buyer).lock(ree, f.seller.address, E(100), sha256(S), timelock, REF));
      return { ...f, ree, swap, S, timelock, id };
    }

    async function expectBlocked(ree) {
      expect(await ree.attempted()).to.equal(true);
      expect(await ree.innerSucceeded()).to.equal(false);
      expect(revertReason(await ree.innerRevertData())).to.equal("AtomicSwap: reentrant");
    }

    it("blocks re-entering claim from the claim payout: the recipient is paid exactly once", async () => {
      const { swap, ree, seller, keeper, id, S } = await loadFixture(reentrantFixture);
      await ree.arm(swap, swap.interface.encodeFunctionData("claim", [id, S]), false);
      await swap.connect(keeper).claim(id, S);
      await expectBlocked(ree);
      expect(await ree.balanceOf(seller.address)).to.equal(E(100));
      expect(await ree.balanceOf(swap)).to.equal(0n);
      expect((await swap.getLock(id)).state).to.equal(State.Claimed);
    });

    it("blocks re-entering refund from the refund payout", async () => {
      const { swap, ree, buyer, keeper, id, timelock } = await loadFixture(reentrantFixture);
      await ree.arm(swap, swap.interface.encodeFunctionData("refund", [id]), false);
      await time.increaseTo(timelock);
      await swap.connect(keeper).refund(id);
      await expectBlocked(ree);
      expect(await ree.balanceOf(buyer.address)).to.equal(E(1_000));
      expect(await ree.balanceOf(swap)).to.equal(0n);
    });

    it("blocks re-entering claim or lock from the lock's token pull", async () => {
      const { swap, ree, buyer, seller, id, S, timelock } = await loadFixture(reentrantFixture);
      await ree.arm(swap, swap.interface.encodeFunctionData("claim", [id, S]), false);
      await swap.connect(buyer).lock(ree, seller.address, E(1), sha256(secret()), timelock, REF);
      await expectBlocked(ree);
      expect((await swap.getLock(id)).state).to.equal(State.Open);

      const lockCall = swap.interface.encodeFunctionData("lock", [await ree.getAddress(), seller.address, E(1), sha256(secret()), timelock, REF]);
      await ree.arm(swap, lockCall, false);
      await swap.connect(buyer).lock(ree, seller.address, E(1), sha256(secret()), timelock, REF);
      await expectBlocked(ree);
      expect(await swap.nonce()).to.equal(3n);
      expect(await ree.balanceOf(swap)).to.equal(E(102));
    });

    it("a token that lets the blocked call revert aborts the whole claim, leaving the lock open", async () => {
      const { swap, ree, seller, keeper, id, S } = await loadFixture(reentrantFixture);
      await ree.arm(swap, swap.interface.encodeFunctionData("claim", [id, S]), true);
      await expect(swap.connect(keeper).claim(id, S)).to.be.revertedWith("AtomicSwap: reentrant");
      expect((await swap.getLock(id)).state).to.equal(State.Open);
      expect(await ree.balanceOf(seller.address)).to.equal(0n);
      expect(await ree.balanceOf(swap)).to.equal(E(100));
    });
  });

  // ── Deploy path ───────────────────────────────────────────────────────────

  describe("deploy path", () => {
    it("the MetaMask deploy page embeds exactly this compiled bytecode, the mainnet tokens and the treasury", async () => {
      const artifact = await hre.artifacts.readArtifact("AnetAtomicSwap");
      const html = fs.readFileSync(path.join(__dirname, "..", "..", "tools", "deploy-atomic-swap.html"), "utf8");
      const m = html.match(/<script type="application\/json" id="contract">([\s\S]*?)<\/script>/);
      expect(m, "embedded contract JSON").to.not.equal(null);
      const embedded = JSON.parse(m[1]);
      expect(embedded.bytecode, "run: npm run build:deploy-pages").to.equal(artifact.bytecode);

      const { BSC_TOKENS, TREASURY: BSC_TREASURY, FEE_BPS } = require("../scripts/deploy-atomic-swap.js");
      expect(Object.keys(BSC_TOKENS)).to.deep.equal(["USDT", "USDC", "WANET"]);
      for (const [name, address] of Object.entries({ ...BSC_TOKENS, TREASURY: BSC_TREASURY })) {
        expect(ethers.getAddress(address)).to.equal(address);
        expect(html, name).to.include(address);
      }
      expect(BSC_TOKENS).to.deep.equal({
        USDT: "0x55d398326f99059fF775485246999027B3197955",
        USDC: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
        WANET: "0x791055A7d52AA392eaE8De04250497f33807E46A",
      });
      expect(BSC_TREASURY).to.equal(TREASURY);
      expect(FEE_BPS).to.equal(25n);
    });
  });
});
