import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";
import { ContractFactory, HDNodeWallet, JsonRpcProvider } from "ethers";
import { artifacts, network } from "hardhat";
import { loadEncrypted, resetStore, saveEncrypted } from "./credential-management/encrypted-store.js";

// Keep both the demo site and the disposable chain on this machine.
const host = "127.0.0.1";
const port = 3000;
const rpcPort = 8545;
const rpcUrl = `http://${host}:${rpcPort}`;
// Derive the role wallets from the chain's public test mnemonic so they are funded at startup.
const mnemonic = "test test test test test test test test test test test junk";
const [university, student, employer] = [1, 2, 3].map(index =>
  HDNodeWallet.fromPhrase(mnemonic, "", `m/44'/60'/0'/0/${index}`)
);

// Off-chain store for encrypted credentials. Every server start deploys new
// contracts, so the store starts empty too.
const storeFile = new URL("./data/encrypted-credentials.json", import.meta.url);
resetStore(storeFile);

// Serve a fixed list of files so requests can never read the repository or store directly.
const files = new Map();
const routes = {
  "/": "pages/index.html",
  "/setup": "pages/setup.html",
  "/student": "pages/student.html",
  "/university": "pages/university.html",
  "/employer": "pages/employer.html",
  "/styles.css": "styles/styles.css",
  "/shared.js": "js/shared.js",
  "/student.js": "js/student.js",
  "/university.js": "js/university.js",
  "/employer.js": "js/employer.js"
};
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8"
};
for (const [path, name] of Object.entries(routes)) {
  const body = await readFile(new URL(`./frontend/${name}`, import.meta.url));
  files.set(path, [types[extname(name)], body]);
}
const ethersBundle = new URL("./node_modules/ethers/dist/ethers.min.js", import.meta.url);
files.set("/ethers.js", ["text/javascript", await readFile(ethersBundle)]);

// The browser uses the same credential modules as the CLI demo.
for (const name of ["credential.js", "signature.js", "verification.js"]) {
  const body = await readFile(new URL(`./credential-management/${name}`, import.meta.url));
  files.set(`/lib/${name}`, [types[".js"], body]);
}

function sendJson(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
}

async function readBody(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
  }
  return body;
}

// The browser encrypts and decrypts credentials. This API stores and retrieves ciphertext by ID.
//   POST /api/credentials        body: { id, encrypted }
//   GET  /api/credentials/<id>   returns { id, encrypted }
async function handleApi(request, response, path) {
  if (request.method === "POST" && path === "/api/credentials") {
    const { id, encrypted } = JSON.parse(await readBody(request));
    const error = saveEncrypted(storeFile, id, encrypted);
    if (error) {
      sendJson(response, 400, { error });
      return;
    }
    sendJson(response, 201, { id });
    return;
  }

  const id = path.replace("/api/credentials/", "");
  const encrypted = request.method === "GET" ? loadEncrypted(storeFile, id) : null;
  if (!encrypted) {
    sendJson(response, 404, { error: "No stored credential with this ID." });
    return;
  }
  sendJson(response, 200, { id, encrypted });
}

// Read the compiled ABI and bytecode before starting the local chain.
const [issuerArtifact, credentialArtifact] = await Promise.all([
  artifacts.readArtifact("IssuerRegistry"),
  artifacts.readArtifact("CredentialRegistry")
]).catch(cause => {
  throw new Error("Run npm run compile before starting the demo.", { cause });
});

const chain = await network.createServer({
  network: "default",
  override: { accounts: { mnemonic } }
}, host, rpcPort);
await chain.listen();
const provider = new JsonRpcProvider(rpcUrl);

try {
  // Deploy the issuer registry first so the credential registry can check university approvals.
  const admin = await provider.getSigner(0);
  const issuer = await new ContractFactory(issuerArtifact.abi, issuerArtifact.bytecode, admin)
    .deploy();
  await issuer.waitForDeployment();
  const registry = await new ContractFactory(credentialArtifact.abi, credentialArtifact.bytecode, admin)
    .deploy(await issuer.getAddress());
  await registry.waitForDeployment();
  await (await issuer.authorizeIssuer(university.address)).wait();

  // Let the frontend read the current chain settings, contract interfaces, and public test addresses.
  files.set("/deployment.json", ["application/json", JSON.stringify({
    rpcUrl,
    chainId: Number((await provider.getNetwork()).chainId),
    currency: "ETH",
    issuer: { address: await issuer.getAddress(), abi: issuerArtifact.abi },
    registry: { address: await registry.getAddress(), abi: credentialArtifact.abi },
    university: university.address,
    student: student.address,
    employer: employer.address
  })]);

  const site = createServer((request, response) => {
    const path = request.url.split("?")[0].replace(/\/$/, "") || "/";
    if (path.startsWith("/api/")) {
      handleApi(request, response, path).catch(() => sendJson(response, 400, { error: "Bad request." }));
      return;
    }
    const file = files.get(path);
    if (!file) {
      response.writeHead(404).end("Page not found");
      return;
    }
    const [type, body] = file;
    response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }).end(body);
  });
  await new Promise((resolve, reject) => site.once("error", reject).listen(port, host, resolve));

  console.log(`Open http://localhost:${port}`);
  console.log(`Add the demo network at ${rpcUrl}`);
  console.log(`University private test key: ${university.privateKey}`);
  console.log(`Student private test key:    ${student.privateKey}`);
  console.log(`Employer private test key:   ${employer.privateKey}`);
} catch (error) {
  await chain.close();
  throw error;
} finally {
  provider.destroy();
}
