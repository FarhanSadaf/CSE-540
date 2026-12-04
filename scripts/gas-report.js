import { network } from "hardhat";

const connection = await network.create();
const { ethers } = connection;
const [admin, university, otherUniversity, ...students] = await ethers.getSigners();

const STUDENTS = 5;
const CREDENTIALS_PER_STUDENT = 4;

function hash(text) {
  return ethers.sha256(ethers.toUtf8Bytes(text));
}

// Sends a transaction and returns the gas it used.
async function gasUsed(transaction) {
  const tx = await transaction;
  const receipt = await tx.wait();
  return receipt.gasUsed;
}

function average(values) {
  return values.reduce((sum, value) => sum + value, 0n) / BigInt(values.length);
}

const results = [];

function record(action, caller, gas, note = "") {
  results.push({ Action: action, Caller: caller, Gas: Number(gas), Note: note });
}

// Deploy both contracts.
const issuer = await ethers.deployContract("IssuerRegistry", [], admin);
const issuerReceipt = await issuer.deploymentTransaction().wait();
record("Deploy IssuerRegistry", "Admin", issuerReceipt.gasUsed);

const registry = await ethers.deployContract(
  "CredentialRegistry",
  [await issuer.getAddress()],
  admin
);
const registryReceipt = await registry.deploymentTransaction().wait();
record("Deploy CredentialRegistry", "Admin", registryReceipt.gasUsed);

// Approve two universities.
record("authorizeIssuer", "Admin", await gasUsed(issuer.authorizeIssuer(university.address)));
await gasUsed(issuer.authorizeIssuer(otherUniversity.address));

// Register students and issue credentials to each one.
const registerGas = [];
const issueGas = [];
const issued = [];

for (let s = 0; s < STUDENTS; s++) {
  const student = students[s];
  const studentId = `STUDENT-${String(s + 1).padStart(3, "0")}`;
  registerGas.push(await gasUsed(registry.connect(student).registerDID(hash(studentId))));

  for (let c = 0; c < CREDENTIALS_PER_STUDENT; c++) {
    // Same shape as the credentials the demo creates. The random ID acts as the salt.
    const credential = {
      id: crypto.randomUUID(),
      studentId,
      university: "Demo University",
      degree: `Demo Degree ${c + 1}`,
      issuedAt: new Date().toISOString()
    };
    const id = hash(credential.id);
    const data = hash(JSON.stringify(credential));
    issueGas.push(await gasUsed(registry.connect(university).issueCredential(student.address, id, data)));
    issued.push({ id, data });
  }
}

record("registerDID", "Student", average(registerGas), `average of ${registerGas.length}`);
record("issueCredential", "University", average(issueGas), `average of ${issueGas.length}`);

// Verification. The view call is free for the caller; the gas shown is only an estimate.
const [first, second] = issued;
record(
  "isCredentialValid",
  "Employer",
  await registry.isCredentialValid.estimateGas(first.id, first.data),
  "view call, no transaction cost"
);
record(
  "verifyAndLogCredential",
  "Employer",
  await gasUsed(registry.connect(otherUniversity).verifyAndLogCredential(second.id, second.data)),
  "stores a verification event"
);

// Revocation.
record("revokeCredential", "University", await gasUsed(registry.connect(university).revokeCredential(first.id)));
record(
  "revokeIssuerAuthorization",
  "Admin",
  await gasUsed(issuer.revokeIssuerAuthorization(otherUniversity.address))
);

console.log(`Gas usage on the local Hardhat network (${STUDENTS} students, ${issueGas.length} credentials)\n`);
console.table(results);
console.log(`issueCredential range: ${Math.min(...issueGas.map(Number))} to ${Math.max(...issueGas.map(Number))}`);
console.log("Cost in ETH = gas x gas price (gwei) x 1e-9");

await connection.close();
