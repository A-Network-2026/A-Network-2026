// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @dev Hardhat-only ERC-20 whose transfer / transferFrom call back into a
///      target contract with arbitrary calldata before moving the balance
///      (reentrancy attack simulation for AnetAtomicSwap). Do NOT deploy.
contract MockSwapReentrantToken {
    string public name = "Reentrant";
    string public symbol = "REE";
    uint8 public decimals = 18;
    uint256 public totalSupply;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    address public target;
    bytes public attackCall;
    bool public bubble;          // true: the inner revert aborts the outer call
    bool public attempted;
    bool public innerSucceeded;
    bytes public innerRevertData;

    /// @notice Re-enter `target` with `attackCall` on the next transfer made by
    ///         `target` (once).
    function arm(address target_, bytes calldata attackCall_, bool bubble_) external {
        target = target_;
        attackCall = attackCall_;
        bubble = bubble_;
        attempted = false;
        innerSucceeded = false;
        delete innerRevertData;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
        totalSupply += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _reenter();
        _move(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        _reenter();
        require(allowance[from][msg.sender] >= amount, "allowance");
        allowance[from][msg.sender] -= amount;
        _move(from, to, amount);
        return true;
    }

    function _reenter() private {
        if (target == address(0) || msg.sender != target || attempted) return;
        attempted = true;
        (bool ok, bytes memory ret) = target.call(attackCall);
        innerSucceeded = ok;
        innerRevertData = ret;
        if (!ok && bubble) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    function _move(address from, address to, uint256 amount) private {
        require(balanceOf[from] >= amount, "balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
    }
}

/// @dev Hardhat-only ERC-20 that refuses transfers to one `blocked` address,
///      like an issuer blacklist (USDT, USDC). Do NOT deploy.
contract MockSwapBlacklistToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    address public blocked;

    function setBlocked(address account) external {
        blocked = account;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _move(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(allowance[from][msg.sender] >= amount, "allowance");
        allowance[from][msg.sender] -= amount;
        _move(from, to, amount);
        return true;
    }

    function _move(address from, address to, uint256 amount) private {
        require(to != blocked, "blacklisted");
        require(balanceOf[from] >= amount, "balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
    }
}
