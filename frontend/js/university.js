import { getAddress } from "/ethers.js";
import { createCredential, credentialHash, credentialKey, encryptCredential } from "/lib/credential.js";
import { signCredential } from "/lib/signature.js";
import { bindForm, downloadJson, getWallet, hashText, issuer, readText, registry, saveToStore } from "./shared.js";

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
  const [registration] = await registry.queryFilter(registry.filters.DIDRegistered(student));
  if (registration?.args.didHash !== hashText(credential.claims.studentId)) {
    throw new Error("Enter the student ID registered to this wallet.");
  }

  // 1. Sign the credential hash.
  const signature = await signCredential(credential, wallet);

  // 2. Encrypt the signed credential and save it off-chain.
  const { key, encrypted } = await encryptCredential({ credential, signature });
  await saveToStore(credential.id, encrypted);

  // 3. Record the hash on-chain.
  const transaction = await registry.connect(wallet)
    .issueCredential(student, credentialKey(credential.id), credentialHash(credential));
  await transaction.wait();

  // 4. Only the student gets the key.
  downloadJson(`credential-key-${credential.id}.json`, { credentialId: credential.id, key });
  document.querySelector("#revoke-id").value = credential.id;
  return "Credential issued. The encrypted credential is stored off-chain. Give the downloaded key file to the student.";
});

bindForm("revoke-credential", async data => {
  const id = readText(data, "credentialId");
  const wallet = await getWallet();
  await (await registry.connect(wallet).revokeCredential(credentialKey(id))).wait();
  return `Revoked credential ${id}.`;
});
