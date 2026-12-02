import { bindForm, downloadJson, findIssuance, getWallet, hashText, proofMessage, readJson, readText, registry } from "./shared.js";

bindForm("register-student", async data => {
  const studentId = readText(data, "studentId");
  const wallet = await getWallet();
  await (await registry.connect(wallet).registerDID(hashText(studentId))).wait();
  return `Registered ${studentId} with wallet ${wallet.address}.`;
});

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
