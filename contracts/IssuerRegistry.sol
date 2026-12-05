// SPDX-License-Identifier: MIT
pragma solidity ^0.8.34;

import {IIssuerRegistry} from "./interfaces/IIssuerRegistry.sol";

/// @notice Manages the list of university wallets approved to issue credentials.
contract IssuerRegistry is IIssuerRegistry {
    /// @notice The deployer account that can change university approvals.
    address public admin;
    mapping(address => bool) internal approvedIssuers;

    /// @notice Assigns the deploying wallet as the registry admin.
    constructor() {
        admin = msg.sender;
    }

    /// @dev Applies the same admin check to every operation that changes issuer approval.
    modifier onlyAdmin() {
        require(msg.sender == admin, "Only admin");
        _;
    }

    /// @notice Lets the admin approve a university wallet for credential issuance.
    /// @dev Rejects duplicate approvals so each event represents a change in state.
    /// @param issuer University wallet address to approve.
    function authorizeIssuer(address issuer) external onlyAdmin {
        require(issuer != address(0), "Invalid address");
        require(!approvedIssuers[issuer], "Already authorized");

        approvedIssuers[issuer] = true;
        emit IssuerAuthorized(issuer);
    }

    /// @notice Lets the admin remove a university's approval.
    /// @dev Existing credentials from this wallet fail validity checks while its approval is removed.
    /// @param issuer Currently approved university wallet address to remove.
    function revokeIssuerAuthorization(address issuer) external onlyAdmin {
        require(issuer != address(0), "Invalid address");
        require(approvedIssuers[issuer], "Not authorized");

        approvedIssuers[issuer] = false;
        emit IssuerAuthorizationRevoked(issuer);
    }

    /// @notice Checks whether a university wallet is currently approved.
    /// @param issuer University wallet address to check.
    /// @return True if the wallet has active approval.
    function isAuthorizedIssuer(address issuer) external view returns (bool) {
        return approvedIssuers[issuer];
    }
}
