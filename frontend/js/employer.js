import { verifyMessage } from "/ethers.js";
import { CLAIM_FIELDS } from "/lib/credential.js";
import { verifyPresentation } from "/lib/verification.js";
import {
  bindForm, deployment, downloadJson, getWallet, hashText, proofMessage, readJson, registry, runAction
} from "./shared.js";

const credentialResult = document.querySelector("#credential-result");
const logControls = document.querySelector("#log-controls");
const logButton = document.querySelector("#log-verification");
const logStatus = document.querySelector("#log-status");
const historyList = document.querySelector("#verification-history");
const proofButton = document.querySelector("#create-request");
const proofControls = document.querySelector("#proof-controls");
const proofForm = document.querySelector("#verify-proof");
const proofStatus = proofForm.querySelector("output");
let checked;   // last presentation found on-chain (valid or not), used for logging
let verified;  // last presentation that passed every check
let request;   // outstanding proof request, kept in this tab until it is used or replaced

function shortAddress(address) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

// Rebuild the audit history from events. After recording a check, include its receipt block.
async function showHistory(credentialId, toBlock = "latest") {
  const events = await registry.queryFilter(registry.filters.CredentialVerified(credentialId), 0, toBlock);
  historyList.replaceChildren();

  if (events.length === 0) {
    const item = document.createElement("li");
    item.textContent = "No verifications recorded on-chain yet.";
    historyList.append(item);
  }
  for (const event of events) {
    const item = document.createElement("li");
    const result = event.args.valid ? "valid" : "invalid";
    item.textContent = `Block ${event.blockNumber}: ${shortAddress(event.args.verifier)} recorded a ${result} check`;
    historyList.append(item);
  }
}

// Clear earlier results and requests so they cannot be reused for a different presentation.
bindForm("verify-credential", async data => {
  checked = undefined;
  verified = undefined;
  request = undefined;
  credentialResult.hidden = true;
  logControls.hidden = true;
  proofControls.hidden = true;
  proofForm.hidden = true;
  proofForm.reset();
  proofStatus.textContent = "";
  logStatus.textContent = "";

  const presentation = await readJson(data.get("presentation"));
  const result = await verifyPresentation(presentation, registry);

  // A check can be logged whenever the credential exists on-chain, even if it failed.
  if (result.credentialId) {
    checked = { credentialId: result.credentialId, hash: result.hash };
    logControls.hidden = false;
    await showHistory(result.credentialId);
  }
  if (!result.valid) {
    throw new Error(`Invalid credential. ${result.message}`);
  }

  for (const field of CLAIM_FIELDS) {
    const cell = credentialResult.querySelector(`[data-credential="${field}"]`);
    const isShared = Object.hasOwn(presentation.shared, field);
    cell.textContent = isShared ? presentation.shared[field] : "Hidden by the student";
    cell.classList.toggle("hidden-claim", !isShared);
  }
  credentialResult.hidden = false;
  proofControls.hidden = false;
  verified = { credentialId: presentation.id, hash: result.hash, student: result.student };
  return "Valid credential";
});

// The employer signs a transaction only when they choose to record the contract's validity check.
logButton.addEventListener("click", () => runAction(logButton, logStatus, async () => {
  const wallet = await getWallet();
  const transaction = await registry.connect(wallet).verifyAndLogCredential(checked.credentialId, checked.hash);
  const receipt = await transaction.wait();
  await showHistory(checked.credentialId, receipt.blockNumber);
  return `Verification recorded in block ${receipt.blockNumber} by ${shortAddress(wallet.address)}.`;
}));

// Give each proof request a fresh nonce and a short lifetime so old responses cannot be reused.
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
  // Recheck validity in case the credential was revoked while the student signed the proof.
  if (!(await registry.isCredentialValid(hashText(currentCredential.credentialId), currentCredential.hash))) {
    throw new Error("The credential is no longer valid.");
  }
  if (request !== currentRequest) throw new Error("Verify the response for the latest request.");

  // Consume the request after success so the same proof cannot be accepted again in this tab.
  request = undefined;
  return "Wallet ownership verified.";
});
