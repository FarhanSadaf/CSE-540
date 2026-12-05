import { getAddress } from "/ethers.js";
import { createCredential, credentialHash, credentialKey, encryptCredential } from "/lib/credential.js";
import { signCredential } from "/lib/signature.js";
import { bindForm, downloadJson, getWallet, hashText, issuer, readText, registry, saveToStore } from "./shared.js";

// Create and issue a credential using the connected university wallet.
bindForm("issue-credential", async data => {
  const student = getAddress(readText(data, "studentWallet"));
  const credential = createCredential(
    readText(data, "studentId"),
    readText(data, "university"),
    readText(data, "degree")
  );

  const wallet = await getWallet();
  if (!(await issuer.isAuthorizedIssuer(wallet.address))) {
    throw new Error("Connect an approved university wallet.");
  }
  // Match the entered ID to the hash recorded by the student's wallet before issuing.
  const [registration] = await registry.queryFilter(registry.filters.DIDRegistered(student));
  if (registration?.args.didHash !== hashText(credential.claims.studentId)) {
    throw new Error("Enter the student ID registered to this wallet.");
  }

  // Sign the digest that an employer can reconstruct even from a partial presentation.
  const signature = await signCredential(credential, wallet);

  // Encrypt the claims and signature in the browser before sending the ciphertext to the store.
  const { key, encrypted } = await encryptCredential({ credential, signature });
  await saveToStore(credential.id, encrypted);

  // Register the digest after storage succeeds so the student can fetch the encrypted file.
  const transaction = await registry.connect(wallet)
    .issueCredential(student, credentialKey(credential.id), credentialHash(credential));
  await transaction.wait();

  // Download the key for the student only after the issuance transaction is confirmed.
  downloadJson(`credential-key-${credential.id}.json`, { credentialId: credential.id, key });
  document.querySelector("#revoke-id").value = credential.id;
  return "Credential issued. The encrypted credential is stored off-chain. Give the downloaded key file to the student.";
});

// Use the same hashed ID as issuance. The contract enforces the original issuer's authority.
bindForm("revoke-credential", async data => {
  const id = readText(data, "credentialId");
  const wallet = await getWallet();
  await (await registry.connect(wallet).revokeCredential(credentialKey(id))).wait();
  return `Revoked credential ${id}.`;
});
