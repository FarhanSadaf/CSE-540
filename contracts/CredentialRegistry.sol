// SPDX-License-Identifier: MIT
pragma solidity ^0.8.34;

import {ICredentialRegistry} from "./interfaces/ICredentialRegistry.sol";
import {IIssuerRegistry} from "./interfaces/IIssuerRegistry.sol";

/// @notice Registers student DID hashes and tracks university credentials.
/// @dev The chain stores hashes, wallet addresses, and status. Full credential claims stay off-chain.
contract CredentialRegistry is ICredentialRegistry {
    struct Credential {
        address student;
        address issuer;
        bytes32 credentialHash;
        bool revoked;
        bool exists;
    }

    /// @notice The registry that determines which universities are currently approved.
    IIssuerRegistry public issuerRegistry;
    mapping(address => bytes32) internal studentDIDs;
    mapping(bytes32 => Credential) internal credentials;

    /// @notice Deploys the credential registry with an existing issuer registry.
    /// @param issuerRegistryAddress Address of the registry that manages university approval.
    constructor(address issuerRegistryAddress) {
        require(issuerRegistryAddress != address(0), "Invalid registry address");
        issuerRegistry = IIssuerRegistry(issuerRegistryAddress);
    }

    /// @notice Registers a student DID hash for the calling wallet.
    /// @dev Each wallet can register once. A zero hash marks a wallet as unregistered.
    /// @param didHash Hash of the student's identifier.
    function registerDID(bytes32 didHash) external {
        require(didHash != bytes32(0), "Invalid DID hash");
        require(studentDIDs[msg.sender] == bytes32(0), "DID already registered");
        studentDIDs[msg.sender] = didHash;
        emit DIDRegistered(msg.sender, didHash);
    }

    /// @notice Lets an approved university issue a credential to a registered student.
    /// @dev Credential IDs are unique across all issuers. The issuance event links the ID to both wallets.
    /// @param student Wallet address the student used to register their DID.
    /// @param credentialId Hash of the off-chain credential ID.
    /// @param credentialHash Digest of the credential ID and salted claim hashes.
    function issueCredential(
        address student,
        bytes32 credentialId,
        bytes32 credentialHash
    ) external {
        require(issuerRegistry.isAuthorizedIssuer(msg.sender), "Not an approved university");
        require(student != address(0), "Invalid student address");
        require(studentDIDs[student] != bytes32(0), "Student has no DID");
        require(credentialId != bytes32(0), "Invalid credential ID");
        require(credentialHash != bytes32(0), "Invalid credential hash");
        require(!credentials[credentialId].exists, "Credential ID already used");

        credentials[credentialId] = Credential({
            student: student,
            issuer: msg.sender,
            credentialHash: credentialHash,
            revoked: false,
            exists: true
        });
        emit CredentialIssued(credentialId, msg.sender, student);
    }

    /// @notice Lets the original issuing university permanently revoke a credential.
    /// @dev The record remains on-chain so later checks can identify it as revoked.
    /// @param credentialId Hash of the off-chain credential ID.
    function revokeCredential(bytes32 credentialId) external {
        Credential storage cred = credentials[credentialId];
        require(cred.exists, "Credential does not exist");
        require(cred.issuer == msg.sender, "Only the issuing university");
        require(!cred.revoked, "Already revoked");
        cred.revoked = true;
        emit CredentialRevoked(credentialId);
    }

    /// @notice Checks whether a presented hash matches an active credential.
    /// @dev Checking issuer approval here makes all of an issuer's credentials invalid while approval is removed.
    /// @param credentialId Hash of the off-chain credential ID.
    /// @param presentedCredentialHash Digest reconstructed from the presented claims and hidden claim hashes.
    /// @return True if the hash matches an existing, unrevoked credential from a currently approved issuer.
    function isCredentialValid(
        bytes32 credentialId,
        bytes32 presentedCredentialHash
    ) public view returns (bool) {
        Credential storage cred = credentials[credentialId];
        return cred.exists
            && !cred.revoked
            && cred.credentialHash == presentedCredentialHash
            && issuerRegistry.isAuthorizedIssuer(cred.issuer);
    }

    /// @notice Runs the validity check and records the result and caller's address in an event.
    /// @dev This optional audit record requires a transaction. Use isCredentialValid for a read-only check.
    /// @param credentialId Hash of the off-chain credential ID.
    /// @param presentedCredentialHash Digest reconstructed from the presentation.
    /// @return True if the credential passed the on-chain validity check.
    function verifyAndLogCredential(
        bytes32 credentialId,
        bytes32 presentedCredentialHash
    ) external returns (bool) {
        bool valid = isCredentialValid(credentialId, presentedCredentialHash);
        emit CredentialVerified(credentialId, msg.sender, valid);
        return valid;
    }
}
