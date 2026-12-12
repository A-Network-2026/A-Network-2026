// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IAnetBridgeVaultAdmin {
    function isSigner(address account) external view returns (bool);
    function threshold() external view returns (uint256);
    function acceptAdmin() external;
}

/**
 * AnetVaultGovernor — the AnetBridgeVault's admin, with no key.
 *
 * Every admin action on the vault (signer set, caps, pauser, unpause, admin
 * hand-over, rescue of other tokens) is a call this contract makes only when
 * at least `threshold` of the vault's CURRENT signers have signed it (EIP-712),
 * so the signer set governs itself and a rotation hands control to the new set.
 * Anyone may submit a signed action. The vault's own 48 h timelock still
 * applies to signer, cap and pauser changes. No person holds an admin key.
 */
contract AnetVaultGovernor {
    IAnetBridgeVaultAdmin public immutable vault;
    bytes32 public immutable DOMAIN_SEPARATOR;
    bytes32 public constant ACTION_TYPEHASH = keccak256("Action(bytes data,uint256 nonce,uint256 deadline)");

    /// @notice Next action number; each signed action is valid for exactly one nonce.
    uint256 public nonce;

    event Executed(uint256 indexed nonce, bytes4 indexed selector, bytes data);

    constructor(IAnetBridgeVaultAdmin vault_) {
        require(address(vault_) != address(0), "Governor: vault=0");
        vault = vault_;
        DOMAIN_SEPARATOR = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes("AnetVaultGovernor")),
                keccak256(bytes("1")),
                block.chainid,
                address(this)
            )
        );
    }

    /// @notice Completes the vault's two-step admin hand-over after the current
    ///         admin has called `vault.transferAdmin(address(this))`.
    function acceptAdmin() external {
        vault.acceptAdmin();
    }

    /// @notice The EIP-712 digest the signers sign for an action.
    function digest(bytes calldata data, uint256 actionNonce, uint256 deadline) public view returns (bytes32) {
        bytes32 structHash = keccak256(abi.encode(ACTION_TYPEHASH, keccak256(data), actionNonce, deadline));
        return keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
    }

    /// @notice Calls the vault with `data` once `threshold` current vault signers
    ///         have signed (data, nonce, deadline). Signatures must be ordered by
    ///         signer address, ascending. A failing vault call reverts with its reason.
    function execute(bytes calldata data, uint256 deadline, bytes[] calldata signatures)
        external
        returns (bytes memory result)
    {
        require(block.timestamp <= deadline, "Governor: expired");
        require(data.length >= 4, "Governor: no call");
        bytes32 d = digest(data, nonce, deadline);
        uint256 actionNonce = nonce++;

        address last;
        for (uint256 i = 0; i < signatures.length; i++) {
            address signer = _recover(d, signatures[i]);
            require(signer > last, "Governor: sigs not sorted/unique");
            require(vault.isSigner(signer), "Governor: not a signer");
            last = signer;
        }
        require(signatures.length >= vault.threshold(), "Governor: not enough signatures");

        bool ok;
        (ok, result) = address(vault).call(data);
        if (!ok) {
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
        emit Executed(actionNonce, bytes4(data[:4]), data);
    }

    function _recover(bytes32 d, bytes calldata sig) internal pure returns (address signer) {
        require(sig.length == 65, "Governor: bad sig length");
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(sig.offset)
            s := calldataload(add(sig.offset, 32))
            v := byte(0, calldataload(add(sig.offset, 64)))
        }
        if (v < 27) v += 27;
        require(v == 27 || v == 28, "Governor: bad v");
        // Lower half of the curve order only, so a signature has one valid form.
        require(uint256(s) <= 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0, "Governor: bad s");
        signer = ecrecover(d, v, r, s);
        require(signer != address(0), "Governor: bad sig");
    }
}
