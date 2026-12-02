import { getAddress, getBytes } from "/ethers.js";
import { bindForm, credentialHash, downloadJson, getWallet, hashText, issuer, readText, registry } from "./shared.js";

bindForm("issue-credential", async data => {
  const student = getAddress(readText(data, "studentWallet"));
  const credential = {
    id: crypto.randomUUID(),
    studentId: readText(data, "studentId"),
    university: readText(data, "university"),
    degree: readText(data, "degree"),
    issuedAt: new Date().toISOString()
  };
  const wallet = await getWallet();
  if (!(await issuer.isAuthorizedIssuer(wallet.address))) {
    throw new Error("Connect an approved university wallet.");
  }
  const [registration] = await registry.queryFilter(registry.filters.DIDRegistered(student));
  if (registration?.args.didHash !== hashText(credential.studentId)) {
    throw new Error("Enter the student ID registered to this wallet.");
  }

  const hash = credentialHash(credential);
  const signature = await wallet.signMessage(getBytes(hash));
  const transaction = await registry.connect(wallet).issueCredential(student, hashText(credential.id), hash);
  await transaction.wait();

  downloadJson(`credential-${credential.id}.json`, { credential, signature });
  document.querySelector("#revoke-id").value = credential.id;
  return "Credential issued. Give the downloaded JSON file to the student.";
});

bindForm("revoke-credential", async data => {
  const id = readText(data, "credentialId");
  const wallet = await getWallet();
  await (await registry.connect(wallet).revokeCredential(hashText(id))).wait();
  return `Revoked credential ${id}.`;
});
