// Smart contract tests: access control, input validation, lifecycle, and events.
// Run with npm test.

import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { network } from "hardhat";

const { ethers } = await network.create();
const hash = text => ethers.sha256(ethers.toUtf8Bytes(text));

// Waits for a transaction so reverts surface as rejected promises.
async function send(transaction) {
  return (await transaction).wait();
}

async function reverts(transaction, reason) {
  await assert.rejects(() => send(transaction), new RegExp(reason));
}

// Exercise the two contracts together with distinct admin, issuer, student, and employer accounts.
describe("CredentialRegistry and IssuerRegistry", () => {
  let admin, university, otherUniversity, student, otherStudent, employer;
  let issuer, registry;
  const id = hash("credential-001");
  const data = hash("credential data");

  before(async () => {
    [admin, university, otherUniversity, student, otherStudent, employer] = await ethers.getSigners();
  });

  // Fresh contracts for every test, with one approved university and one registered student.
  beforeEach(async () => {
    issuer = await ethers.deployContract("IssuerRegistry", [], admin);
    registry = await ethers.deployContract("CredentialRegistry", [await issuer.getAddress()], admin);
    await send(issuer.authorizeIssuer(university.address));
    await send(registry.connect(student).registerDID(hash("STUDENT-001")));
  });

  // The credential registry cannot be created without a nonzero issuer registry address.
  describe("deployment", () => {
    it("rejects a zero IssuerRegistry address", async () => {
      await assert.rejects(
        () => ethers.deployContract("CredentialRegistry", [ethers.ZeroAddress], admin),
        /Invalid registry address/
      );
    });
  });

  // Check who can manage the approval list and which address or state changes are rejected.
  describe("issuer approval (admin only)", () => {
    it("lets the admin approve and remove universities", async () => {
      assert.equal(await issuer.isAuthorizedIssuer(university.address), true);
      await send(issuer.revokeIssuerAuthorization(university.address));
      assert.equal(await issuer.isAuthorizedIssuer(university.address), false);
    });

    it("blocks non-admin accounts", async () => {
      await reverts(issuer.connect(employer).authorizeIssuer(employer.address), "Only admin");
      await reverts(issuer.connect(employer).revokeIssuerAuthorization(university.address), "Only admin");
    });

    it("rejects zero addresses and repeated changes", async () => {
      await reverts(issuer.authorizeIssuer(ethers.ZeroAddress), "Invalid address");
      await reverts(issuer.revokeIssuerAuthorization(ethers.ZeroAddress), "Invalid address");
      await reverts(issuer.authorizeIssuer(university.address), "Already authorized");
      await reverts(issuer.revokeIssuerAuthorization(otherUniversity.address), "Not authorized");
    });
  });

  // Each wallet gets one nonempty DID hash and an event that the frontend can read.
  describe("DID registration", () => {
    it("emits DIDRegistered", async () => {
      const receipt = await send(registry.connect(otherStudent).registerDID(hash("STUDENT-002")));
      const [event] = await registry.queryFilter(registry.filters.DIDRegistered(otherStudent.address), receipt.blockNumber);
      assert.equal(event.args.didHash, hash("STUDENT-002"));
    });

    it("rejects an empty hash and a second registration", async () => {
      await reverts(registry.connect(otherStudent).registerDID(ethers.ZeroHash), "Invalid DID hash");
      await reverts(registry.connect(student).registerDID(hash("again")), "DID already registered");
    });
  });

  // Only an approved issuer can issue to a registered student with an unused ID.
  describe("issuance", () => {
    it("records a valid credential and emits CredentialIssued", async () => {
      await send(registry.connect(university).issueCredential(student.address, id, data));
      assert.equal(await registry.isCredentialValid(id, data), true);
      const [event] = await registry.queryFilter(registry.filters.CredentialIssued(id));
      assert.deepEqual(Array.from(event.args), [id, university.address, student.address]);
    });

    it("only accepts approved universities", async () => {
      await reverts(
        registry.connect(otherUniversity).issueCredential(student.address, id, data),
        "Not an approved university"
      );
    });

    it("validates every input", async () => {
      const issue = registry.connect(university);
      await reverts(issue.issueCredential(ethers.ZeroAddress, id, data), "Invalid student address");
      await reverts(issue.issueCredential(otherStudent.address, id, data), "Student has no DID");
      await reverts(issue.issueCredential(student.address, ethers.ZeroHash, data), "Invalid credential ID");
      await reverts(issue.issueCredential(student.address, id, ethers.ZeroHash), "Invalid credential hash");
    });

    it("never reuses a credential ID", async () => {
      await send(registry.connect(university).issueCredential(student.address, id, data));
      await reverts(registry.connect(university).issueCredential(student.address, id, hash("other")), "Credential ID already used");
    });
  });

  // A validity check depends on both the stored digest and the issuer's current approval.
  describe("validity checks", () => {
    beforeEach(async () => {
      await send(registry.connect(university).issueCredential(student.address, id, data));
    });

    it("rejects a changed hash and an unknown ID", async () => {
      assert.equal(await registry.isCredentialValid(id, hash("changed")), false);
      assert.equal(await registry.isCredentialValid(hash("missing"), data), false);
    });

    it("invalidates credentials when the university loses approval", async () => {
      await send(issuer.revokeIssuerAuthorization(university.address));
      assert.equal(await registry.isCredentialValid(id, data), false);
    });
  });

  // Only the original issuer can revoke, even when another university is also approved.
  describe("revocation", () => {
    beforeEach(async () => {
      await send(registry.connect(university).issueCredential(student.address, id, data));
    });

    it("lets only the issuing university revoke", async () => {
      await send(issuer.authorizeIssuer(otherUniversity.address));
      await reverts(registry.connect(otherUniversity).revokeCredential(id), "Only the issuing university");
      await send(registry.connect(university).revokeCredential(id));
      assert.equal(await registry.isCredentialValid(id, data), false);
      const [event] = await registry.queryFilter(registry.filters.CredentialRevoked(id));
      assert.equal(event.args.credentialId, id);
    });

    it("rejects missing and already revoked credentials", async () => {
      await reverts(registry.connect(university).revokeCredential(hash("missing")), "Credential does not exist");
      await send(registry.connect(university).revokeCredential(id));
      await reverts(registry.connect(university).revokeCredential(id), "Already revoked");
    });
  });

  // Recorded checks emit the result and verifier address. Read-only checks mine no block.
  describe("verification logging", () => {
    beforeEach(async () => {
      await send(registry.connect(university).issueCredential(student.address, id, data));
    });

    it("logs valid and invalid checks with the verifier address", async () => {
      await send(registry.connect(employer).verifyAndLogCredential(id, data));
      await send(registry.connect(employer).verifyAndLogCredential(id, hash("changed")));
      const events = await registry.queryFilter(registry.filters.CredentialVerified(id));
      assert.deepEqual(events.map(event => Array.from(event.args)), [
        [id, employer.address, true],
        [id, employer.address, false]
      ]);
    });

    it("keeps verification free when no log is needed", async () => {
      const before = await ethers.provider.getBlockNumber();
      assert.equal(await registry.isCredentialValid(id, data), true);
      assert.equal(await ethers.provider.getBlockNumber(), before);
    });
  });
});
