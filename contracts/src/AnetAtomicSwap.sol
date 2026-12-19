// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * ╔═══════════════════════════════════════════════════════════════════════════╗
 * ║  AnetAtomicSwap — BNB Chain side of A Network's P2P ANET atomic swap      ║
 * ╠═══════════════════════════════════════════════════════════════════════════╣
 * ║  A hashed-timelock contract (HTLC) for three BEP-20 tokens fixed at       ║
 * ║  deployment: USDT, USDC and wANET. The Layer 1 side (AIP-5) locks ANET    ║
 * ║  to the buyer under the SAME sha256 hashlock.                             ║
 * ║                                                                           ║
 * ║  FLOW                                                                     ║
 * ║   1. Buyer picks a random 32-byte secret S, H = sha256(S), and calls      ║
 * ║      lock(token, seller, amount, H, timelock, ref) — long timeout. The    ║
 * ║      contract pulls amount + fee, fee = feeOf(amount) = amount * FEE_BPS  ║
 * ║      / 10_000 rounded down (FEE_BPS 25 = 0.25 % on BNB Chain).            ║
 * ║   2. Seller checks getLock(id), then locks L1 ANET to the buyer under H   ║
 * ║      with an L1 expiry well before `timelock` (see ATOMIC_SWAP.md).       ║
 * ║   3. Buyer claims the ANET on L1 by revealing S.                          ║
 * ║   4. Anyone (a keeper) calls claim(id, S) here: the seller is paid the    ║
 * ║      full `amount` and the fee is added to feesAccrued.                   ║
 * ║   5. Otherwise, from `timelock` on, anyone calls refund(id): the buyer    ║
 * ║      gets amount + fee back. Refunds are fee-free.                        ║
 * ║   6. Anyone calls sweepFees(token): the accrued fees go to TREASURY.      ║
 * ║                                                                           ║
 * ║  WHAT IT CAN NEVER DO                                                     ║
 * ║   • Pay anyone but the lock's recipient (claim), its sender (refund) or,  ║
 * ║     for accrued fees only, TREASURY (sweepFees).                          ║
 * ║   • Settle a lock twice, or both ways.                                    ║
 * ║   • Accept another token, BNB, or a token that delivers less (or more)    ║
 * ║     than amount + fee (fee-on-transfer tokens are refused).               ║
 * ║   • Charge a fee on a refund, or more than MAX_FEE_BPS (1 %).             ║
 * ║   • Let TREASURY block a claim: claim only accrues the fee; it is         ║
 * ║     transferred by sweepFees alone.                                       ║
 * ║   • Be paused, upgraded or re-pointed, or change its fee or treasury:     ║
 * ║     there is no owner, no admin and no privileged function. Tokens sent   ║
 * ║     here directly (not through lock) cannot be recovered by anyone.       ║
 * ║                                                                           ║
 * ║  Solidity 0.8.20, no external dependencies (vendored minimal SafeERC20    ║
 * ║  and ReentrancyGuard, same convention as the other A Network contracts,   ║
 * ║  so BscScan verification is a single file).                               ║
 * ╚═══════════════════════════════════════════════════════════════════════════╝
 */

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

library SafeERC20 {
    function safeTransfer(IERC20 token, address to, uint256 value) internal {
        _call(token, abi.encodeWithSelector(token.transfer.selector, to, value));
    }

    function safeTransferFrom(IERC20 token, address from, address to, uint256 value) internal {
        _call(token, abi.encodeWithSelector(token.transferFrom.selector, from, to, value));
    }

    /// @dev Accepts tokens that return `true` or nothing; a failing token's own
    ///      revert reason (e.g. "insufficient allowance") is passed through.
    function _call(IERC20 token, bytes memory data) private {
        (bool ok, bytes memory ret) = address(token).call(data);
        if (!ok) {
            if (ret.length > 0) {
                assembly ("memory-safe") {
                    revert(add(ret, 32), mload(ret))
                }
            }
            revert("SafeERC20: call failed");
        }
        require(ret.length == 0 || abi.decode(ret, (bool)), "SafeERC20: operation failed");
    }
}

abstract contract ReentrancyGuard {
    uint256 private constant _NOT_ENTERED = 1;
    uint256 private constant _ENTERED = 2;
    uint256 private _status = _NOT_ENTERED;

    modifier nonReentrant() {
        require(_status != _ENTERED, "AtomicSwap: reentrant");
        _status = _ENTERED;
        _;
        _status = _NOT_ENTERED;
    }
}

contract AnetAtomicSwap is ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ─────────────────────────────────────────────────────────────────────────
    // Constants / immutables
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice A lock's timelock must be at least this far in the future.
    uint256 public constant MIN_TIMELOCK = 1 hours;

    /// @notice ... and at most this far.
    uint256 public constant MAX_TIMELOCK = 30 days;

    /// @notice The fee can never be more than 1 % of a lock's amount.
    uint256 public constant MAX_FEE_BPS = 100;
    uint256 public constant BPS_DENOMINATOR = 10_000;

    /// @notice The only three tokens this contract accepts (fixed forever).
    ///         BNB Chain: USDT 0x55d398326f99059fF775485246999027B3197955,
    ///         USDC 0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d,
    ///         wANET 0x791055A7d52AA392eaE8De04250497f33807E46A.
    address public immutable USDT;
    address public immutable USDC;
    address public immutable WANET;

    /// @notice The only address sweepFees pays (fixed forever). BNB Chain: the
    ///         EVM Reserve Treasury 0x9C7C1058fdc9b710f688ECb7562924D9AE771417.
    address public immutable TREASURY;

    /// @notice Fee in basis points of a lock's amount, paid by the sender on
    ///         top of it and kept only if the lock is claimed (fixed forever).
    ///         BNB Chain: 25 = 0.25 %.
    uint256 public immutable FEE_BPS;

    // ─────────────────────────────────────────────────────────────────────────
    // State
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice None = no such lock. Claimed and Refunded are final.
    enum State { None, Open, Claimed, Refunded }

    struct Lock {
        address sender;     // buyer: refund pays here
        uint64  timelock;   // unix seconds: claim strictly before, refund from then on
        State   state;
        address recipient;  // seller: claim pays here
        address token;
        uint256 amount;
        bytes32 hashlock;   // sha256(abi.encodePacked(bytes32 preimage))
        bytes32 ref;        // opaque; binds this lock to its L1 lock in the UI
    }

    mapping(bytes32 => Lock) private _locks;

    /// @notice Number of locks created so far. Each lock id commits to the
    ///         value at its creation, so identical locks get distinct ids.
    uint256 public nonce;

    /// @notice Fees of claimed locks, per token, not yet swept to TREASURY.
    mapping(address => uint256) public feesAccrued;

    // ─────────────────────────────────────────────────────────────────────────
    // Events
    // ─────────────────────────────────────────────────────────────────────────

    event Locked(
        bytes32 indexed id,
        address indexed sender,
        address indexed recipient,
        address token,
        uint256 amount,
        bytes32 hashlock,
        uint256 timelock,
        bytes32 ref
    );

    /// @notice `preimage` is the secret S; sha256(S) == the lock's hashlock.
    event Claimed(bytes32 indexed id, bytes32 preimage);

    event Refunded(bytes32 indexed id);

    event FeesSwept(address indexed token, uint256 amount);

    // ─────────────────────────────────────────────────────────────────────────
    // Constructor
    // ─────────────────────────────────────────────────────────────────────────

    constructor(address usdt_, address usdc_, address wanet_, address treasury_, uint256 feeBps_) {
        require(usdt_ != address(0) && usdc_ != address(0) && wanet_ != address(0), "AtomicSwap: token=0");
        require(usdt_ != usdc_ && usdt_ != wanet_ && usdc_ != wanet_, "AtomicSwap: duplicate token");
        require(
            usdt_.code.length > 0 && usdc_.code.length > 0 && wanet_.code.length > 0,
            "AtomicSwap: token is not a contract"
        );
        require(treasury_ != address(0), "AtomicSwap: treasury=0");
        require(treasury_ != usdt_ && treasury_ != usdc_ && treasury_ != wanet_, "AtomicSwap: treasury is a token");
        require(feeBps_ <= MAX_FEE_BPS, "AtomicSwap: fee too high");
        USDT = usdt_;
        USDC = usdc_;
        WANET = wanet_;
        TREASURY = treasury_;
        FEE_BPS = feeBps_;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Lock / claim / refund / sweepFees
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Lock `amount` of `token` for `recipient` under `hashlock` until
     *         `timelock`. The caller (sender) must have approved this contract
     *         for `amount + feeOf(amount)`: the fee is paid on top.
     * @param token     USDT, USDC or WANET.
     * @param recipient Paid on claim. Not zero, not the sender, not this contract.
     * @param amount    What the recipient receives on claim. Exactly
     *                  `amount + feeOf(amount)` must arrive (fee-on-transfer refused).
     * @param hashlock  sha256 of the 32-byte secret. Not zero.
     * @param timelock  Unix seconds, in [now + MIN_TIMELOCK, now + MAX_TIMELOCK].
     * @param ref       Opaque reference (e.g. the L1 lock binding); not checked.
     * @return id       keccak256 over the chain, this contract, every lock field
     *                  and `nonce`; also emitted in `Locked`.
     */
    function lock(
        address token,
        address recipient,
        uint256 amount,
        bytes32 hashlock,
        uint256 timelock,
        bytes32 ref
    ) external nonReentrant returns (bytes32 id) {
        require(isAllowedToken(token),                       "AtomicSwap: token not allowed");
        require(recipient != address(0),                     "AtomicSwap: recipient=0");
        require(recipient != msg.sender,                     "AtomicSwap: recipient=sender");
        require(recipient != address(this),                  "AtomicSwap: recipient=this");
        require(amount > 0,                                  "AtomicSwap: amount=0");
        require(hashlock != bytes32(0),                      "AtomicSwap: hashlock=0");
        require(timelock >= block.timestamp + MIN_TIMELOCK,  "AtomicSwap: timelock too soon");
        require(timelock <= block.timestamp + MAX_TIMELOCK,  "AtomicSwap: timelock too late");

        uint256 n = nonce;
        id = keccak256(abi.encode(
            block.chainid, address(this), msg.sender, recipient, token, amount, hashlock, timelock, ref, n
        ));
        require(_locks[id].state == State.None, "AtomicSwap: lock exists");

        // Effects.
        nonce = n + 1;
        _locks[id] = Lock({
            sender:    msg.sender,
            timelock:  uint64(timelock), // <= now + 30 days, fits
            state:     State.Open,
            recipient: recipient,
            token:     token,
            amount:    amount,
            hashlock:  hashlock,
            ref:       ref
        });
        emit Locked(id, msg.sender, recipient, token, amount, hashlock, timelock, ref);

        // Interaction: pull exactly amount + fee, measured by this contract's balance.
        uint256 total = amount + feeOf(amount);
        IERC20 t = IERC20(token);
        uint256 balanceBefore = t.balanceOf(address(this));
        t.safeTransferFrom(msg.sender, address(this), total);
        uint256 balanceAfter = t.balanceOf(address(this));
        require(
            balanceAfter >= balanceBefore && balanceAfter - balanceBefore == total,
            "AtomicSwap: received != amount"
        );
    }

    /**
     * @notice Pay an open lock to its recipient. Anyone may call: what matters
     *         is the preimage, and the funds can only go to the recipient.
     *         The fee is only accrued here (see sweepFees), so a token that
     *         refuses TREASURY can never block a claim.
     * @param preimage The 32-byte secret S with sha256(S) == hashlock.
     */
    function claim(bytes32 id, bytes32 preimage) external nonReentrant {
        Lock storage l = _locks[id];
        require(l.state == State.Open,                                "AtomicSwap: not open");
        require(block.timestamp < l.timelock,                         "AtomicSwap: expired");
        require(sha256(abi.encodePacked(preimage)) == l.hashlock,     "AtomicSwap: wrong preimage");

        l.state = State.Claimed;
        feesAccrued[l.token] += feeOf(l.amount);
        emit Claimed(id, preimage);

        IERC20(l.token).safeTransfer(l.recipient, l.amount);
    }

    /**
     * @notice From `timelock` on, return an open lock to its sender, fee
     *         included. Anyone may call; the funds can only go to the sender.
     */
    function refund(bytes32 id) external nonReentrant {
        Lock storage l = _locks[id];
        require(l.state == State.Open,          "AtomicSwap: not open");
        require(block.timestamp >= l.timelock,  "AtomicSwap: not expired");

        l.state = State.Refunded;
        emit Refunded(id);

        IERC20(l.token).safeTransfer(l.sender, l.amount + feeOf(l.amount));
    }

    /**
     * @notice Send the fees accrued in `token` to TREASURY. Anyone may call;
     *         the fees can only go to TREASURY.
     */
    function sweepFees(address token) external nonReentrant {
        uint256 amount = feesAccrued[token];
        require(amount > 0, "AtomicSwap: no fees");

        feesAccrued[token] = 0;
        emit FeesSwept(token, amount);

        IERC20(token).safeTransfer(TREASURY, amount);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Views
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice The lock `id` (all zero, state None, if it does not exist).
    function getLock(bytes32 id)
        external
        view
        returns (
            address sender,
            address recipient,
            address token,
            uint256 amount,
            bytes32 hashlock,
            uint256 timelock,
            bytes32 ref,
            State   state
        )
    {
        Lock storage l = _locks[id];
        return (l.sender, l.recipient, l.token, l.amount, l.hashlock, l.timelock, l.ref, l.state);
    }

    /// @notice The fee a lock of `amount` pays on top: amount * FEE_BPS / 10_000, rounded down.
    function feeOf(uint256 amount) public view returns (uint256) {
        return amount * FEE_BPS / BPS_DENOMINATOR;
    }

    function isAllowedToken(address token) public view returns (bool) {
        return token == USDT || token == USDC || token == WANET;
    }

    /// @notice [USDT, USDC, WANET].
    function allowedTokens() external view returns (address[3] memory) {
        return [USDT, USDC, WANET];
    }

    // No payable function, no `receive()` / `fallback()`: BNB sent here reverts.
}
