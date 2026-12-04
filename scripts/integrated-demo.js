import fs from "node:fs";
import assert from "node:assert/strict";
import { network } from "hardhat";
import {
  createCredential,
  createPresentation,
  credentialHash,
  credentialKey,
  decryptCredential,
  encryptCredential,
  hashText
} from "../credential-management/credential.js";
import { signCredential } from "../credential-management/signature.js";
import { loadEncrypted, resetStore, saveEncrypted } from "../credential-management/encrypted-store.js";
import { verifyPresentation } from "../credential-management/verification.js";

// Read our simple CSV, without quoted fields or commas inside values.
const file = new URL("../data/demo-credentials.csv", import.meta.url);
const rows = fs.readFileSync(file, "utf8").trim().split(/\r?\n/).slice(1);
assert.equal(rows.length, 20, "Expected 20 credentials");

// Off-chain store for this run. It only holds encrypted data.
const storeFile = new URL("../data/demo-encrypted-credentials.json", import.meta.url);
resetStore(storeFile);

const connection = await network.create();
const { ethers } = connection;
const [admin, university, verifier, other, ...students] =
  await ethers.getSigners();

async function send(transaction) {
  const tx = await transaction;
  return tx.wait();
}

// Deploy the contracts.
const issuer = await ethers.deployContract("IssuerRegistry", [], admin);
await issuer.waitForDeployment();

const registry = await ethers.deployContract(
  "CredentialRegistry", [await issuer.getAddress()], admin
);
await registry.waitForDeployment();

await send(issuer.authorizeIssuer(university.address));

// Approve a second university to test a wrong issuer's signature.
await send(issuer.authorizeIssuer(other.address));

const wallets = new Map();
const keys = new Map(); // each student's decryption key, by credential ID
const records = [];

async function verify(presentation) {
  const result = await verifyPresentation(presentation, registry.connect(verifier));
  return result.valid;
}

// Create, sign, encrypt, store, and issue each credential.
for (const row of rows) {
  const [, studentId, universityName, degree] = row.split(",");
  assert.equal(universityName, "Demo University");

  if (!wallets.has(studentId)) {
    const wallet = students[wallets.size];
    assert.ok(wallet, "Not enough test accounts");
    wallets.set(studentId, wallet);
    await send(registry.connect(wallet).registerDID(hashText(studentId)));
  }

  const credential = createCredential(studentId, universityName, degree);
  const signature = await signCredential(credential, university);

  const { key, encrypted } = await encryptCredential({ credential, signature });
  assert.equal(saveEncrypted(storeFile, credential.id, encrypted), "");
  keys.set(credential.id, key);

  await send(registry.connect(university).issueCredential(
    wallets.get(studentId).address,
    credentialKey(credential.id),
    credentialHash(credential)
  ));

  // The student loads the encrypted credential and decrypts it.
  const record = await decryptCredential(loadEncrypted(storeFile, credential.id), key);
  assert.equal(await verify(createPresentation(record.credential, record.signature)), true);
  records.push(record);
}

console.log(`Signed, encrypted, stored, issued, and verified ${records.length} credentials.`);
console.log(`Registered ${wallets.size} students.`);

const [first, second, third] = records;

// All claims shared.
const original = await verify(createPresentation(first.credential, first.signature));

// Selective disclosure: only the degree is shared.
const degreeOnly = createPresentation(first.credential, first.signature, ["degree"]);
assert.deepEqual(Object.keys(degreeOnly.shared), ["degree"]);
const selective = await verify(degreeOnly);

// Changed data with the original signature.
const changedPresentation = createPresentation(second.credential, second.signature);
changedPresentation.shared.degree = "Doctor of Medicine";
const changed = await verify(changedPresentation);

// A different approved university signs the same data.
const otherSignature = await signCredential(first.credential, other);
const wrongSigner = await verify(createPresentation(first.credential, otherSignature));

// Invalid signature format.
const invalidSignature = await verify(createPresentation(first.credential, "0x1234"));

// Another student's key cannot decrypt this credential.
const stored = loadEncrypted(storeFile, first.credential.id);
const wrongKey = (await decryptCredential(stored, keys.get(second.credential.id))) !== null;

// Correct signature, but the credential has been revoked.
await send(registry.connect(university).revokeCredential(credentialKey(third.credential.id)));
const revoked = await verify(createPresentation(third.credential, third.signature));

// Record one verification on-chain and read the event back.
const firstId = credentialKey(first.credential.id);
await send(registry.connect(verifier).verifyAndLogCredential(firstId, credentialHash(first.credential)));
const logged = await registry.queryFilter(registry.filters.CredentialVerified(firstId));
assert.equal(logged.length, 1);
assert.equal(logged[0].args.verifier, verifier.address);
assert.equal(logged[0].args.valid, true);

assert.equal(original, true);
assert.equal(selective, true);
assert.equal(changed, false);
assert.equal(wrongSigner, false);
assert.equal(invalidSignature, false);
assert.equal(wrongKey, false);
assert.equal(revoked, false);

console.table([
  { scenario: "Original (all claims)", valid: original },
  { scenario: "Degree only (selective disclosure)", valid: selective },
  { scenario: "Changed degree", valid: changed },
  { scenario: "Wrong signer", valid: wrongSigner },
  { scenario: "Invalid signature", valid: invalidSignature },
  { scenario: "Decrypt with another student's key", valid: wrongKey },
  { scenario: "Revoked", valid: revoked }
]);
console.log("Verification logged on-chain: 1 CredentialVerified event.");

await connection.close();
