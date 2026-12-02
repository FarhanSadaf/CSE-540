import { getBytes, verifyMessage } from "/ethers.js";
import { bindForm, credentialHash, deployment, downloadJson, findIssuance, hashText, proofMessage, readJson, registry, runAction } from "./shared.js";

const proofButton = document.querySelector("#create-request");
const credentialResult = document.querySelector("#credential-result");
const proofControls = document.querySelector("#proof-controls");
const proofForm = document.querySelector("#verify-proof");
const proofStatus = proofForm.querySelector("output");
let verified;
let request;

bindForm("verify-credential", async data => {
  verified = undefined;
  request = undefined;
  credentialResult.hidden = true;
  proofControls.hidden = true;
  proofForm.hidden = true;
  proofForm.reset();
  proofStatus.textContent = "";

  const { credential, signature } = (await readJson(data.get("credential"))) ?? {};
  const fields = ["id", "studentId", "university", "degree", "issuedAt"];
  if (!fields.every(field => typeof credential?.[field] === "string" && credential[field]) ||
      typeof signature !== "string") {
    throw new Error("Choose the signed JSON credential from the university.");
  }

  const id = hashText(credential.id);
  const hash = credentialHash(credential);
  const { issuer, student } = await findIssuance(credential.id);
  if (verifyMessage(getBytes(hash), signature) !== issuer) {
    throw new Error("Invalid credential. The signature does not match the recorded university.");
  }
  if (!(await registry.isCredentialValid(id, hash))) {
    throw new Error("Invalid credential. The record changed or is no longer active.");
  }

  verified = { credentialId: credential.id, hash, student };
  for (const field of credentialResult.querySelectorAll("[data-credential]")) {
    field.textContent = credential[field.dataset.credential];
  }
  credentialResult.hidden = false;
  proofControls.hidden = false;
  return "Valid credential";
});

proofButton.addEventListener("click", () => {
  request = {
    credentialId: verified.credentialId,
    nonce: crypto.randomUUID(),
    expiresAt: Date.now() + 10 * 60 * 1000,
    chainId: deployment.chainId,
    registryAddress: deployment.registry.address
  };
  downloadJson("proof-request.json", request);
  proofForm.reset();
  proofStatus.dataset.state = "pending";
  proofStatus.textContent = "Send proof-request.json to the student. The request expires in 10 minutes.";
  proofForm.hidden = false;
});

bindForm("verify-proof", async data => {
  const currentRequest = request;
  const currentCredential = verified;
  if (!currentRequest) throw new Error("Download a new proof request first.");
  const proof = await readJson(data.get("proof"));
  if (proof?.nonce !== currentRequest.nonce || typeof proof.signature !== "string" ||
      verifyMessage(proofMessage(currentRequest), proof.signature) !== currentCredential.student) {
    throw new Error("The proof does not match this request and student wallet.");
  }
  if (!(await registry.isCredentialValid(hashText(currentCredential.credentialId), currentCredential.hash))) {
    throw new Error("The credential is no longer valid.");
  }
  if (request !== currentRequest) throw new Error("Verify the response for the latest request.");

  request = undefined;
  return "Wallet ownership verified.";
});
