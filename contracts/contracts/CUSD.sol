// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, externalEuint64, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @title  cUSD — confidential USD stablecoin (DEMO ONLY)
/// @notice ERC-7984 fungible token whose balances are encrypted under fhEVM. The owner
///         can mint freely for the demo (in production this would be a wrapper around
///         real USDC with a 1:1 peg).
/// @dev    Inherits OpenZeppelin's reference ERC7984 implementation, which already
///         handles ACL grants on _mint / _transfer via FHESafeMath. This contract only
///         adds an owner-gated mint entry-point.
contract CUSD is ZamaEthereumConfig, ERC7984 {
    address public immutable owner;

    error CUSDNotOwner(address caller);

    constructor(
        address admin
    ) ERC7984("VeilFHE USD", "cUSD", "https://veilfhe.demo/cusd.json") {
        owner = admin;
    }

    /// @notice Mint cUSD to a recipient. The amount is supplied as an encrypted input
    ///         (`externalEuint64` + proof) produced by the relayer SDK on the client side.
    /// @dev    Restricted to `owner` since this is a demo faucet. Returns the actually
    ///         minted amount as an encrypted handle for downstream auditing.
    function mint(
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external returns (euint64 transferred) {
        if (msg.sender != owner) revert CUSDNotOwner(msg.sender);
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        transferred = _mint(to, amount);
    }
}
