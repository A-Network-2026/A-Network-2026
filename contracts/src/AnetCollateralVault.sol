// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title  AnetCollateralVault
 * @notice Collateral vault of the A Network Universal Bridge (rmp-site/engineering/BRIDGE_ARCHITECTURE.md): users lock
 *         one ERC-20 (USDT first) here and receive the bridged ANRC-20 asset (aUSDT) on A Network; the collateral leaves
 *         only to a user whose redemption (a `bridge_redeem` burn sealed on A Network) M of N attesters have signed.
 *         - One immutable token per vault; deposits must arrive in full (no fee-on-transfer or rebasing tokens).
 *         - No admin withdrawal of the collateral, no mint, no upgrade. Fees (immutable, at most 1 %) go to the
 *           immutable treasury in the same transaction, so `outstanding()` is exactly what the bridge must back.
 *         - Signer set, caps and pauser change only after a 48 h timelock, through the admin (a keyless governor in
 *           production). Pause stops deposits and releases (an emergency stop against compromised attester keys); it
 *           never moves funds, and only the admin can lift it.
 *         - Attestations are EIP-712 signatures bound to this chain, this vault and the A Network chain id.
 *         Not trustless: see BRIDGE_TRUST_ASSUMPTIONS.md.
 */
interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

library SafeERC20 {
    function safeTransfer(IERC20 token, address to, uint256 value) internal {
        (bool ok, bytes memory data) = address(token).call(
            abi.encodeWithSelector(token.transfer.selector, to, value)
        );
        require(ok && (data.length == 0 || abi.decode(data, (bool))), "SafeERC20: transfer failed");
    }

    function safeTransferFrom(IERC20 token, address from, address to, uint256 value) internal {
        (bool ok, bytes memory data) = address(token).call(
            abi.encodeWithSelector(token.transferFrom.selector, from, to, value)
        );
        require(ok && (data.length == 0 || abi.decode(data, (bool))), "SafeERC20: transferFrom failed");
    }
}

abstract contract ReentrancyGuard {
    uint256 private constant _NOT_ENTERED = 1;
    uint256 private constant _ENTERED = 2;
    uint256 private _status = _NOT_ENTERED;
    modifier nonReentrant() {
        require(_status != _ENTERED, "Vault: reentrant");
        _status = _ENTERED;
        _;
        _status = _NOT_ENTERED;
    }
}


contract AnetCollateralVault is ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice The collateral token (e.g. USDT on BNB Smart Chain). Never changes.
    IERC20 public immutable TOKEN;
    /// @notice keccak256 of the A Network chain id this vault serves ("anet-private-mainnet-1" or "anet-testnet-1").
    bytes32 public immutable ANET_CHAIN;
    /// @notice Where the deposit and release fees go. Never changes.
    address public immutable TREASURY;
    /// @notice Fees in basis points (1/10,000), fixed at deployment, each at most MAX_FEE_BPS.
    uint256 public immutable DEPOSIT_FEE_BPS;
    uint256 public immutable RELEASE_FEE_BPS;
    uint256 public constant MAX_FEE_BPS = 100;

    uint256 public constant MAX_SIGNERS = 16;
    uint256 public constant TIMELOCK_DELAY = 48 hours;
    uint256 public constant EXECUTION_GRACE = 14 days;
    /// @notice Length of an A Network address: "ANET" + 36 upper-case hex characters.
    uint256 private constant _ANET_ADDRESS_LENGTH = 40;

    bytes32 public immutable DOMAIN_SEPARATOR;
    bytes32 private constant _REDEEM_TYPEHASH = keccak256(
        "Redeem(bytes32 anetChain,bytes32 redeemId,address recipient,uint256 amount,uint256 deadline)"
    );

    /// @notice A redemption attested by M of N signers: `redeemId` names the `bridge_redeem` record on A Network
    ///         (block position and record index) and is released at most once; `amount` is what was burned there.
    struct Redemption {
        bytes32 redeemId;
        address recipient;
        uint256 amount;
        uint256 deadline;
    }

    /// @notice The A Network chain id as text, for tools (its hash is ANET_CHAIN).
    string public anetChainId;

    address public admin;
    address public pendingAdmin;
    address public pauser;
    bool    public paused;

    mapping(address => bool) public isSigner;
    address[] private _signerList;
    uint256 public threshold;

    uint256 public maxPerTx;
    uint256 public maxPerRecipient24h;
    uint256 public maxGlobal24h;

    /// @notice Deposits so far; each deposit's id is keccak256(chain id, this vault, its number).
    uint256 public depositCount;
    /// @notice Collateral credited to A Network (after the deposit fee) and released back (before the release fee).
    uint256 public totalCredited;
    uint256 public totalRedeemed;
    mapping(bytes32 => bool) public redeemConsumed;

    uint256 private constant _WINDOW_HOURS = 24;
    struct HourSlot { uint64 hour; uint192 amount; }
    HourSlot[24] private _globalSlots;
    mapping(address => HourSlot[24]) private _recipientSlots;

    struct PendingChange {
        bytes32 paramKey;
        bytes32 valueHash;
        uint64  eta;
        bool    exists;
    }
    mapping(bytes32 => PendingChange) public pending;

    event Deposited(bytes32 indexed depositId, uint256 indexed number, address indexed from, string anetRecipient, uint256 credited, uint256 fee);
    event Released(bytes32 indexed redeemId, address indexed recipient, uint256 amount, uint256 paid, uint256 fee, uint256 signatures);
    event SignerSetUpdated(address[] signers, uint256 threshold);
    event CapsUpdated(uint256 maxPerTx, uint256 maxPerRecipient24h, uint256 maxGlobal24h);
    event PauserUpdated(address indexed oldPauser, address indexed newPauser);
    event PausedBy(address indexed who);
    event UnpausedBy(address indexed who);
    event AdminTransferStarted(address indexed currentAdmin, address indexed pendingAdmin);
    event AdminTransferAccepted(address indexed oldAdmin, address indexed newAdmin);
    event ChangeScheduled(bytes32 indexed id, bytes32 paramKey, uint64 eta);
    event ChangeExecuted(bytes32 indexed id, bytes32 paramKey);
    event ChangeCancelled(bytes32 indexed id, bytes32 paramKey);
    event OtherTokenRescued(address indexed token, address indexed to, uint256 amount);

    modifier onlyAdmin() {
        require(msg.sender == admin, "Vault: not admin");
        _;
    }

    modifier whenNotPaused() {
        require(!paused, "Vault: paused");
        _;
    }

    /// @notice Deployment settings (one struct keeps the constructor under the EVM stack limit).
    struct Config {
        IERC20 token;
        string anetChainId;
        address treasury;
        uint256 depositFeeBps;
        uint256 releaseFeeBps;
        address admin;
        address pauser;
        address[] signers;
        uint256 threshold;
        uint256 maxPerTx;
        uint256 maxPerRecipient24h;
        uint256 maxGlobal24h;
    }

    constructor(Config memory c) {
        require(address(c.token) != address(0),  "Vault: token=0");
        require(bytes(c.anetChainId).length > 0,  "Vault: chain id empty");
        require(c.treasury != address(0),         "Vault: treasury=0");
        require(c.depositFeeBps <= MAX_FEE_BPS && c.releaseFeeBps <= MAX_FEE_BPS, "Vault: fee > 1%");
        require(c.admin  != address(0),           "Vault: admin=0");
        require(c.pauser != address(0),           "Vault: pauser=0");

        TOKEN           = c.token;
        ANET_CHAIN      = keccak256(bytes(c.anetChainId));
        anetChainId     = c.anetChainId;
        TREASURY        = c.treasury;
        DEPOSIT_FEE_BPS = c.depositFeeBps;
        RELEASE_FEE_BPS = c.releaseFeeBps;
        admin           = c.admin;
        pauser          = c.pauser;

        _setSignerSet(c.signers, c.threshold);
        _setCaps(c.maxPerTx, c.maxPerRecipient24h, c.maxGlobal24h);

        DOMAIN_SEPARATOR = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes("AnetCollateralVault")),
                keccak256(bytes("1")),
                block.chainid,
                address(this)
            )
        );
    }

    // ── Deposit: lock the token; attesters sign the mint of the bridged asset on A Network ──

    /**
     * @notice Lock `amount` of TOKEN for `anetRecipient` on A Network. The deposit fee goes to the treasury now;
     *         the rest (`credited`) is what the bridged asset is minted for.
     * @return depositId The id A Network mints against, once only.
     */
    function deposit(uint256 amount, string calldata anetRecipient)
        external
        nonReentrant
        whenNotPaused
        returns (bytes32 depositId)
    {
        require(amount > 0, "Vault: amount=0");
        require(_isAnetAddress(bytes(anetRecipient)), "Vault: not an A Network address");

        uint256 before = TOKEN.balanceOf(address(this));
        TOKEN.safeTransferFrom(msg.sender, address(this), amount);
        require(TOKEN.balanceOf(address(this)) - before == amount, "Vault: transfer amount mismatch");

        uint256 fee = (amount * DEPOSIT_FEE_BPS) / 10_000;
        uint256 credited = amount - fee;
        require(credited > 0, "Vault: amount too small");
        if (fee > 0) TOKEN.safeTransfer(TREASURY, fee);

        uint256 number = ++depositCount;
        depositId = keccak256(abi.encode(block.chainid, address(this), number));
        totalCredited += credited;

        emit Deposited(depositId, number, msg.sender, anetRecipient, credited, fee);
    }

    // ── Release: the only way collateral leaves, against a redemption M of N attesters signed ──

    /**
     * @notice Pay `r.amount` (less the release fee) to `r.recipient` for the A Network redemption `r.redeemId`.
     *         Anyone may submit; only the signatures matter.
     * @param signatures at least `threshold` EIP-712 signatures, ordered by signer address (ascending, unique).
     */
    function release(Redemption calldata r, bytes[] calldata signatures) external nonReentrant whenNotPaused {
        require(r.recipient != address(0),     "Vault: recipient=0");
        require(r.amount > 0,                  "Vault: amount=0");
        require(block.timestamp <= r.deadline, "Vault: expired");
        require(!redeemConsumed[r.redeemId],   "Vault: redemption used");
        require(r.amount <= maxPerTx,          "Vault: > per-tx cap");
        require(r.amount <= outstanding(),     "Vault: more than outstanding");

        _accrueAndCheck(_globalSlots, r.amount, maxGlobal24h);
        _accrueAndCheck(_recipientSlots[r.recipient], r.amount, maxPerRecipient24h);

        uint256 used = _verifySignatures(_redeemDigest(r), signatures);
        require(used >= threshold, "Vault: not enough signatures");

        redeemConsumed[r.redeemId] = true;
        totalRedeemed += r.amount;

        uint256 fee = (r.amount * RELEASE_FEE_BPS) / 10_000;
        uint256 paid = r.amount - fee;
        if (fee > 0) TOKEN.safeTransfer(TREASURY, fee);
        TOKEN.safeTransfer(r.recipient, paid);

        emit Released(r.redeemId, r.recipient, r.amount, paid, fee, used);
    }

    /// @notice The EIP-712 digest attesters sign for a redemption.
    function redeemDigest(Redemption calldata r) external view returns (bytes32) {
        return _redeemDigest(r);
    }

    function _redeemDigest(Redemption calldata r) internal view returns (bytes32) {
        bytes32 structHash = keccak256(abi.encode(_REDEEM_TYPEHASH, ANET_CHAIN, r.redeemId, r.recipient, r.amount, r.deadline));
        return keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
    }

    /// @dev Same rule as the chain's `is_valid_anet_wallet` (src/transaction.rs): "ANET" + 36 upper-case hex = 40 bytes.
    function _isAnetAddress(bytes memory a) internal pure returns (bool) {
        if (a.length != _ANET_ADDRESS_LENGTH || a[0] != "A" || a[1] != "N" || a[2] != "E" || a[3] != "T") return false;
        for (uint256 i = 4; i < _ANET_ADDRESS_LENGTH; i++) {
            bytes1 c = a[i];
            if (!((c >= "0" && c <= "9") || (c >= "A" && c <= "F"))) return false;
        }
        return true;
    }

    function _verifySignatures(bytes32 digest, bytes[] calldata signatures)
        internal
        view
        returns (uint256 uniqueValid)
    {
        address last = address(0);
        for (uint256 i = 0; i < signatures.length; i++) {
            address recovered = _recover(digest, signatures[i]);
            require(recovered != address(0), "Vault: bad sig");
            require(isSigner[recovered],     "Vault: not a signer");
            require(recovered > last,        "Vault: sigs not sorted/unique");
            last = recovered;
            unchecked { uniqueValid++; }
        }
    }

    function _recover(bytes32 digest, bytes calldata sig) internal pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(sig.offset)
            s := calldataload(add(sig.offset, 32))
            v := byte(0, calldataload(add(sig.offset, 64)))
        }
        // EIP-2 — reject high-s malleable signatures.
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) {
            return address(0);
        }
        if (v != 27 && v != 28) return address(0);
        return ecrecover(digest, v, r, s);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Cap accounting (true rolling 24h, 24× 1-hour circular slots).
    // ─────────────────────────────────────────────────────────────────────────

    function _windowSum(HourSlot[24] storage slots, uint64 currentHour)
        internal
        view
        returns (uint256 sum)
    {
        uint64 cutoff = currentHour >= 23 ? currentHour - 23 : 0;
        for (uint256 i = 0; i < _WINDOW_HOURS; i++) {
            HourSlot storage s = slots[i];
            if (s.hour >= cutoff && s.hour <= currentHour) {
                sum += uint256(s.amount);
            }
        }
    }

    function _accrueAndCheck(HourSlot[24] storage slots, uint256 amount, uint256 cap) internal {
        uint64 currentHour = uint64(block.timestamp / 1 hours);
        uint256 running = _windowSum(slots, currentHour) + amount;
        require(running <= cap, "Vault: > 24h cap");

        uint256 idx = currentHour % _WINDOW_HOURS;
        HourSlot storage slot = slots[idx];
        if (slot.hour == currentHour) {
            slot.amount = uint192(uint256(slot.amount) + amount);
        } else {
            slot.hour = currentHour;
            slot.amount = uint192(amount);
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Pauser (separate cold key).
    // ─────────────────────────────────────────────────────────────────────────

    function pause() external {
        require(msg.sender == pauser || msg.sender == admin, "Vault: not pauser");
        paused = true;
        emit PausedBy(msg.sender);
    }

    function unpause() external onlyAdmin {
        paused = false;
        emit UnpausedBy(msg.sender);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Admin transfer (2-step).
    // ─────────────────────────────────────────────────────────────────────────

    function transferAdmin(address newAdmin) external onlyAdmin {
        require(newAdmin != address(0), "Vault: zero admin");
        pendingAdmin = newAdmin;
        emit AdminTransferStarted(admin, newAdmin);
    }

    function acceptAdmin() external {
        require(msg.sender == pendingAdmin, "Vault: not pending admin");
        emit AdminTransferAccepted(admin, pendingAdmin);
        admin = pendingAdmin;
        pendingAdmin = address(0);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Timelocked parameter changes.
    // ─────────────────────────────────────────────────────────────────────────

    bytes32 public constant PARAM_SIGNERS      = keccak256("SIGNERS");
    bytes32 public constant PARAM_CAPS         = keccak256("CAPS");
    bytes32 public constant PARAM_PAUSER       = keccak256("PAUSER");

    function scheduleSignerSet(address[] calldata newSigners, uint256 newThreshold)
        external onlyAdmin returns (bytes32 id)
    {
        bytes32 valueHash = keccak256(abi.encode(newSigners, newThreshold));
        id = _schedule(PARAM_SIGNERS, valueHash);
    }

    function executeSignerSet(address[] calldata newSigners, uint256 newThreshold, bytes32 id)
        external onlyAdmin
    {
        bytes32 valueHash = keccak256(abi.encode(newSigners, newThreshold));
        _consume(id, PARAM_SIGNERS, valueHash);
        _setSignerSet(newSigners, newThreshold);
    }

    function scheduleCaps(uint256 mTx, uint256 mRecip24h, uint256 mGlobal24h)
        external onlyAdmin returns (bytes32 id)
    {
        bytes32 valueHash = keccak256(abi.encode(mTx, mRecip24h, mGlobal24h));
        id = _schedule(PARAM_CAPS, valueHash);
    }

    function executeCaps(uint256 mTx, uint256 mRecip24h, uint256 mGlobal24h, bytes32 id)
        external onlyAdmin
    {
        bytes32 valueHash = keccak256(abi.encode(mTx, mRecip24h, mGlobal24h));
        _consume(id, PARAM_CAPS, valueHash);
        _setCaps(mTx, mRecip24h, mGlobal24h);
    }

    function schedulePauser(address newPauser) external onlyAdmin returns (bytes32 id) {
        require(newPauser != address(0), "Vault: pauser=0");
        bytes32 valueHash = keccak256(abi.encode(newPauser));
        id = _schedule(PARAM_PAUSER, valueHash);
    }

    function executePauser(address newPauser, bytes32 id) external onlyAdmin {
        bytes32 valueHash = keccak256(abi.encode(newPauser));
        _consume(id, PARAM_PAUSER, valueHash);
        emit PauserUpdated(pauser, newPauser);
        pauser = newPauser;
    }

    /// @notice Update the human-readable transparency pointers (explorer base
    ///         URLs + backing statement). These are INFORMATIONAL only — they do
    ///         not affect funds, the 1:1 peg, signatures, or caps — so they are
    ///         admin-settable without a timelock. The authoritative data (events,
    ///         balances, the backing invariant) lives immutably on-chain.
    function cancelChange(bytes32 id) external onlyAdmin {
        PendingChange memory p = pending[id];
        require(p.exists, "Vault: no such change");
        delete pending[id];
        emit ChangeCancelled(id, p.paramKey);
    }

    function _schedule(bytes32 paramKey, bytes32 valueHash) internal returns (bytes32 id) {
        uint64 eta = uint64(block.timestamp + TIMELOCK_DELAY);
        id = keccak256(abi.encode(paramKey, valueHash, eta, block.number));
        require(!pending[id].exists, "Vault: dup schedule");
        pending[id] = PendingChange({paramKey: paramKey, valueHash: valueHash, eta: eta, exists: true});
        emit ChangeScheduled(id, paramKey, eta);
    }

    function _consume(bytes32 id, bytes32 expectedKey, bytes32 expectedValueHash) internal {
        PendingChange memory p = pending[id];
        require(p.exists,                              "Vault: no such change");
        require(p.paramKey  == expectedKey,            "Vault: wrong param");
        require(p.valueHash == expectedValueHash,      "Vault: value mismatch");
        require(block.timestamp >= p.eta,              "Vault: timelock");
        require(block.timestamp <= uint256(p.eta) + EXECUTION_GRACE, "Vault: change expired");
        delete pending[id];
        emit ChangeExecuted(id, expectedKey);
    }

    // ── Internal setters ─────────────────────────────────────────────────────
    function _setSignerSet(address[] memory signers_, uint256 threshold_) internal {
        require(signers_.length > 0,            "Vault: no signers");
        require(signers_.length <= MAX_SIGNERS, "Vault: too many signers");
        require(threshold_ > 0,                 "Vault: threshold=0");
        require(threshold_ <= signers_.length,  "Vault: threshold>N");

        for (uint256 i = 0; i < _signerList.length; i++) {
            isSigner[_signerList[i]] = false;
        }
        delete _signerList;

        address last = address(0);
        for (uint256 i = 0; i < signers_.length; i++) {
            address s = signers_[i];
            require(s != address(0), "Vault: signer=0");
            require(s > last,        "Vault: signers not sorted/unique");
            last = s;
            isSigner[s] = true;
            _signerList.push(s);
        }
        threshold = threshold_;
        emit SignerSetUpdated(signers_, threshold_);
    }

    function _setCaps(uint256 mTx, uint256 mRecip24h, uint256 mGlobal24h) internal {
        require(mTx > 0,                  "Vault: per-tx cap=0");
        require(mRecip24h >= mTx,         "Vault: recip cap < per-tx");
        require(mGlobal24h >= mRecip24h,  "Vault: global cap < recip cap");
        maxPerTx           = mTx;
        maxPerRecipient24h = mRecip24h;
        maxGlobal24h       = mGlobal24h;
        emit CapsUpdated(mTx, mRecip24h, mGlobal24h);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Rescue (foreign tokens only — locked ANET is never withdrawable by admin)
    // ─────────────────────────────────────────────────────────────────────────


    function rescueOtherToken(IERC20 token, address to, uint256 amount) external onlyAdmin {
        require(address(token) != address(TOKEN), "Vault: cannot rescue the collateral");
        require(to != address(0),                 "Vault: to=0");
        token.safeTransfer(to, amount);
        emit OtherTokenRescued(address(token), to, amount);
    }

    // ── Views ──

    function signers() external view returns (address[] memory) {
        return _signerList;
    }

    /// @notice What the bridge owes: collateral credited to A Network and not yet redeemed. The vault's balance of
    ///         TOKEN must never be below it (reserve monitor, BRIDGE_PROOF_OF_RESERVES.md).
    function outstanding() public view returns (uint256) {
        return totalCredited - totalRedeemed;
    }

    /// @notice TOKEN held by the vault.
    function collateral() external view returns (uint256) {
        return TOKEN.balanceOf(address(this));
    }

    function released24hGlobal() external view returns (uint256) {
        return _windowSum(_globalSlots, uint64(block.timestamp / 1 hours));
    }

    function released24hRecipient(address r) external view returns (uint256) {
        return _windowSum(_recipientSlots[r], uint64(block.timestamp / 1 hours));
    }
}
