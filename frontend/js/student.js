import { CLAIM_FIELDS, createPresentation, decryptCredential } from "/lib/credential.js";
import { verifyPresentation } from "/lib/verification.js";
import {
  bindForm, downloadJson, findIssuance, getWallet, hashText, loadFromStore, proofMessage,
  readJson, readText, registry
} from "./shared.js";

const LABELS = {
  studentId: "Student ID",
  university: "University",
  degree: "Degree",
  issuedAt: "Issued at"
};

const shareForm = document.querySelector("#create-presentation");
const claimList = document.querySelector("#claim-list");
let opened; // { credential, signature } after the student opens a credential

// Bind the student ID hash to the wallet that sends the registration transaction.
bindForm("register-student", async data => {
  const studentId = readText(data, "studentId");
  const wallet = await getWallet();
  await (await registry.connect(wallet).registerDID(hashText(studentId))).wait();
  return `Registered ${studentId} with wallet ${wallet.address}.`;
});

// Load the encrypted credential from the off-chain store and decrypt it in
// the browser with the student's key.
bindForm("open-credential", async data => {
  opened = undefined;
  shareForm.hidden = true;
  claimList.replaceChildren();

  const keyFile = await readJson(data.get("keyFile"));
  if (typeof keyFile?.credentialId !== "string" || !/^0x[0-9a-f]{64}$/i.test(keyFile.key)) {
    throw new Error("Choose the credential key file from the university.");
  }
  const encrypted = await loadFromStore(keyFile.credentialId);
  const record = await decryptCredential(encrypted, keyFile.key);
  if (!record) {
    throw new Error("Could not decrypt the credential with this key file.");
  }

  // Build the sharing choices from the same field list used to hash and verify claims.
  for (const field of CLAIM_FIELDS) {
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.name = "share";
    box.value = field;
    box.checked = true;
    const text = document.createElement("span");
    text.textContent = `${LABELS[field]}: ${record.credential.claims[field]}`;
    label.append(box, text);
    claimList.append(label);
  }
  opened = record;
  shareForm.hidden = false;

  // A credential can decrypt successfully after its on-chain status has changed.
  const status = await verifyPresentation(createPresentation(record.credential, record.signature), registry);
  if (!status.valid) {
    return `Credential opened, but it would not verify: ${status.message}`;
  }
  return "Credential opened. It is currently valid on-chain.";
});

// Include hashes of hidden claims so the employer can still reconstruct the signed digest.
bindForm("create-presentation", async data => {
  const share = data.getAll("share");
  if (share.length === 0) {
    throw new Error("Select at least one claim to share.");
  }
  const presentation = createPresentation(opened.credential, opened.signature, share);
  downloadJson(`presentation-${opened.credential.id}.json`, presentation);

  const hidden = CLAIM_FIELDS.filter(field => !share.includes(field)).map(field => LABELS[field]);
  if (hidden.length === 0) {
    return "Presentation downloaded with all claims shared.";
  }
  return `Presentation downloaded. Hidden from the employer: ${hidden.join(", ")}.`;
});

// Sign the employer's request with the student wallet recorded at issuance.
bindForm("sign-proof", async data => {
  const request = await readJson(data.get("request"));
  const message = proofMessage(request);
  const { student } = await findIssuance(request.credentialId);
  const wallet = await getWallet();
  if (wallet.address !== student) throw new Error("Connect the student wallet used for this credential.");

  const signature = await wallet.signMessage(message);
  downloadJson("student-proof.json", { nonce: request.nonce, signature });
  return "Proof signed. Send student-proof.json to the employer.";
});
