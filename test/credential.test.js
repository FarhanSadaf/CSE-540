// Tests for the off-chain parts: selective disclosure, signatures, encryption,
// the encrypted store, and checking presentations against the contracts.
// Run with npm test.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { before, describe, it } from "node:test";
import { network } from "hardhat";
import {
  CLAIM_FIELDS,
  checkPresentation,
  claimHash,
  createCredential,
  createPresentation,
  credentialHash,
  credentialKey,
  decryptCredential,
  encryptCredential,
  hashText,
  presentationHash
} from "../credential-management/credential.js";
import { recoverSigner, signCredential } from "../credential-management/signature.js";
import { loadEncrypted, resetStore, saveEncrypted } from "../credential-management/encrypted-store.js";
import { verifyPresentation } from "../credential-management/verification.js";

const { ethers } = await network.create();

function sampleCredential() {
  return createCredential("STUDENT-001", "Demo University", "B.S. in Computer Science");
}

// Full and partial presentations produce the same digest while keeping hidden values and salts private.
describe("selective disclosure", () => {
  it("gives every claim its own salt", () => {
    const { salts } = sampleCredential();
    assert.deepEqual(Object.keys(salts), CLAIM_FIELDS);
    assert.equal(new Set(Object.values(salts)).size, CLAIM_FIELDS.length);
  });

  it("gives two credentials with the same claims different hashes", () => {
    const a = sampleCredential();
    const b = sampleCredential();
    b.claims.issuedAt = a.claims.issuedAt;
    assert.notEqual(credentialHash(a), credentialHash(b));
  });

  it("rebuilds the same hash no matter which claims are shared", () => {
    const credential = sampleCredential();
    for (const share of [CLAIM_FIELDS, ["degree"], ["university", "issuedAt"], []]) {
      const presentation = createPresentation(credential, "0x", share);
      assert.equal(presentationHash(presentation), credentialHash(credential));
    }
  });

  it("does not reveal hidden values or their salts", () => {
    const credential = sampleCredential();
    const text = JSON.stringify(createPresentation(credential, "0x", ["degree"]));
    assert.equal(text.includes("STUDENT-001"), false);
    assert.equal(text.includes(credential.salts.studentId), false);
  });

  it("cannot be guessed without the salt", () => {
    const credential = sampleCredential();
    const presentation = createPresentation(credential, "0x", ["degree"]);
    const guess = claimHash("studentId", "STUDENT-001", "0x" + "00".repeat(16));
    assert.notEqual(presentation.hidden.studentId, guess);
  });

  it("changes the hash when a shared value is changed", () => {
    const credential = sampleCredential();
    const presentation = createPresentation(credential, "0x");
    presentation.shared.degree = "Doctor of Medicine";
    assert.notEqual(presentationHash(presentation), credentialHash(credential));
  });

  it("reports badly formed presentations", () => {
    const good = createPresentation(sampleCredential(), "0x", ["degree"]);
    assert.equal(checkPresentation(good), "");

    const both = structuredClone(good);
    both.hidden.degree = both.hidden.studentId;
    assert.match(checkPresentation(both), /either shared or hidden/);

    const missing = structuredClone(good);
    delete missing.hidden.studentId;
    assert.match(checkPresentation(missing), /either shared or hidden/);

    const noSalt = structuredClone(good);
    delete noSalt.salts.degree;
    assert.match(checkPresentation(noSalt), /Missing salt/);

    const badHash = structuredClone(good);
    badHash.hidden.studentId = "abc";
    assert.match(checkPresentation(badHash), /Invalid hash/);

    assert.match(checkPresentation(null), /not a credential presentation/);
  });
});

// Check that valid signatures identify the university and malformed signatures are rejected.
describe("signatures", () => {
  it("recovers the university that signed", async () => {
    const [, university] = await ethers.getSigners();
    const credential = sampleCredential();
    const signature = await signCredential(credential, university);
    assert.equal(recoverSigner(credentialHash(credential), signature), university.address);
  });

  it("returns null for a signature with the wrong length", () => {
    assert.equal(recoverSigner(ethers.ZeroHash, "0x1234"), null);
  });
});

// Test decryption with the right key and confirm the store keeps ciphertext only.
describe("encryption and the off-chain store", () => {
  it("decrypts only with the right key", async () => {
    const record = { credential: sampleCredential(), signature: "0x1234" };
    const { key, encrypted } = await encryptCredential(record);
    const { key: otherKey } = await encryptCredential({ credential: sampleCredential(), signature: "0x" });

    assert.deepEqual(await decryptCredential(encrypted, key), record);
    assert.equal(await decryptCredential(encrypted, otherKey), null);
  });

  it("stores only encrypted data and does not overwrite", async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "store-"));
    const storeFile = pathToFileURL(path.join(folder, "store.json"));
    resetStore(storeFile);

    const record = { credential: sampleCredential(), signature: "0x1234" };
    const id = record.credential.id;
    const { encrypted } = await encryptCredential(record);

    assert.equal(saveEncrypted(storeFile, id, encrypted), "");
    assert.equal(fs.readFileSync(storeFile, "utf8").includes("STUDENT-001"), false);
    assert.deepEqual(loadEncrypted(storeFile, id), encrypted);

    assert.match(saveEncrypted(storeFile, id, encrypted), /already stored/);
    assert.match(saveEncrypted(storeFile, "not-a-uuid", encrypted), /UUID/);
    assert.match(saveEncrypted(storeFile, crypto.randomUUID(), {}), /encrypted credential/);
    assert.equal(loadEncrypted(storeFile, crypto.randomUUID()), null);
  });
});

// Verify presentations against real issuance records and check tampering, signer mismatches, and revocation.
describe("checking presentations against the contracts", () => {
  let university, otherUniversity, student, registry, record;

  before(async () => {
    let admin;
    [admin, university, otherUniversity, student] = await ethers.getSigners();
    const issuer = await ethers.deployContract("IssuerRegistry", [], admin);
    registry = await ethers.deployContract("CredentialRegistry", [await issuer.getAddress()], admin);
    await (await issuer.authorizeIssuer(university.address)).wait();
    await (await issuer.authorizeIssuer(otherUniversity.address)).wait();
    await (await registry.connect(student).registerDID(hashText("STUDENT-001"))).wait();

    const credential = sampleCredential();
    record = { credential, signature: await signCredential(credential, university) };
    await (await registry.connect(university).issueCredential(
      student.address, credentialKey(credential.id), credentialHash(credential)
    )).wait();
  });

  it("accepts full and partial presentations", async () => {
    for (const share of [CLAIM_FIELDS, ["degree"]]) {
      const result = await verifyPresentation(createPresentation(record.credential, record.signature, share), registry);
      assert.equal(result.valid, true);
      assert.equal(result.student, student.address);
      assert.equal(result.issuer, university.address);
    }
  });

  it("rejects changed data, the wrong signer, bad signatures, and unknown credentials", async () => {
    const changed = createPresentation(record.credential, record.signature);
    changed.shared.degree = "Doctor of Medicine";
    const otherSignature = await signCredential(record.credential, otherUniversity);
    const notIssued = createPresentation(sampleCredential(), record.signature);

    assert.match((await verifyPresentation(changed, registry)).message, /does not match/);
    assert.match((await verifyPresentation(createPresentation(record.credential, otherSignature), registry)).message, /does not match/);
    assert.match((await verifyPresentation(createPresentation(record.credential, "0x12"), registry)).message, /signature is invalid/);
    assert.match((await verifyPresentation(notIssued, registry)).message, /no issuance record/);
    assert.match((await verifyPresentation({}, registry)).message, /not a credential presentation/);
  });

  it("rejects a revoked credential", async () => {
    await (await registry.connect(university).revokeCredential(credentialKey(record.credential.id))).wait();
    const result = await verifyPresentation(createPresentation(record.credential, record.signature), registry);
    assert.match(result.message, /no longer active/);
  });
});
