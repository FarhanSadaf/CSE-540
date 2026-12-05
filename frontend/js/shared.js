import { BrowserProvider, Contract, JsonRpcProvider } from "/ethers.js";
import { hashText } from "/lib/credential.js";

export { hashText };

// Read the contracts directly so opening a page or verifying a presentation needs no wallet prompt.
export const deployment = await (await fetch("/deployment.json")).json();
const reader = new JsonRpcProvider(deployment.rpcUrl);
export const registry = new Contract(deployment.registry.address, deployment.registry.abi, reader);
export const issuer = new Contract(deployment.issuer.address, deployment.issuer.abi, reader);
const walletButton = document.querySelector("#connect-wallet");
const walletStatus = document.querySelector("#wallet-status");
const walletAddress = document.querySelector("#wallet-address");
const walletFeedback = document.querySelector("#wallet-feedback");
const walletInstructions = document.querySelector("#wallet-instructions");
const walletNextStep = document.querySelector("#wallet-next-step");

// Saves an encrypted credential in the off-chain store (server.js).
export async function saveToStore(id, encrypted) {
  const response = await fetch("/api/credentials", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, encrypted })
  });
  if (!response.ok) throw new Error((await response.json()).error);
}

// Loads an encrypted credential from the off-chain store.
export async function loadFromStore(id) {
  const response = await fetch(`/api/credentials/${id}`);
  if (!response.ok) {
    throw new Error("The off-chain store has no credential with this ID. Was the server restarted?");
  }
  return (await response.json()).encrypted;
}

// The issuance event ties the off-chain ID to the original student and issuer wallets.
export async function findIssuance(id) {
  const [event] = await registry.queryFilter(registry.filters.CredentialIssued(hashText(id)));
  if (!event) throw new Error("This credential has no issuance record on the demo chain.");
  return event.args;
}

// Ask MetaMask for a signer on the demo chain when an action needs a signature or transaction.
export async function getWallet() {
  const wallet = window.ethereum;
  if (!wallet) throw new Error("Open this page in a browser with MetaMask enabled.");

  const accounts = await wallet.request({ method: "eth_accounts" });
  if (accounts.length === 0) await wallet.request({ method: "eth_requestAccounts" });

  const expectedChain = BigInt(deployment.chainId);
  const activeChain = await wallet.request({ method: "eth_chainId" });
  if (BigInt(activeChain) !== expectedChain) {
    try {
      await wallet.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: `0x${expectedChain.toString(16)}` }]
      });
    } catch (error) {
      if (error.code === 4902) {
        throw new Error(`Add the demo network in MetaMask at ${deployment.rpcUrl} (chain ${expectedChain}).`);
      }
      throw error;
    }
  }

  const provider = new BrowserProvider(wallet);
  const { chainId } = await provider.getNetwork();
  if (chainId !== expectedChain) {
    throw new Error(`Switch your wallet to the local network (chain ${deployment.chainId}).`);
  }
  const signer = await provider.getSigner();
  showWallet(signer.address);
  return signer;
}

function showWallet(address) {
  if (!walletButton) return;

  const connected = Boolean(address);
  walletButton.hidden = connected;
  walletStatus.dataset.state = connected ? "success" : "disconnected";
  walletStatus.textContent = connected ? "Connected" : "Not connected";
  walletAddress.hidden = !connected;
  walletAddress.textContent = address ?? "";
  if (walletInstructions) walletInstructions.hidden = connected;
  if (walletNextStep) walletNextStep.hidden = !connected;
}

// Block repeat clicks while an action is pending and show the reason if it fails.
export async function runAction(button, status, action) {
  button.disabled = true;
  status.dataset.state = "pending";
  status.textContent = "Working…";
  try {
    status.textContent = await action();
    status.dataset.state = "success";
  } catch (error) {
    status.textContent = error.reason ?? error.shortMessage ?? error.message;
    status.dataset.state = "error";
  } finally {
    button.disabled = false;
  }
}

export function bindForm(id, action) {
  const form = document.getElementById(id);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(form);
    runAction(form.querySelector("button"), form.querySelector("output"), () => action(data));
  });
}

export function readText(data, name) {
  const value = data.get(name).trim();
  if (!value) throw new Error("Fill in all fields before submitting.");
  return value;
}

export async function readJson(file) {
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new Error("Choose a valid JSON file.");
  }
}

export function downloadJson(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Both roles build the same message, bound to one credential, chain, registry, and expiry.
export function proofMessage(request) {
  const { credentialId, nonce, expiresAt, chainId, registryAddress } = request ?? {};
  if (typeof credentialId !== "string" || typeof nonce !== "string" ||
      !Number.isSafeInteger(expiresAt) || chainId !== deployment.chainId ||
      registryAddress !== deployment.registry.address) {
    throw new Error("Choose a proof request for this demo network.");
  }
  if (Date.now() >= expiresAt) throw new Error("This proof request has expired. Create a new request.");
  return [
    "University credential wallet proof",
    `Credential: ${credentialId}`,
    `Chain: ${chainId}`,
    `Registry: ${registryAddress}`,
    `Request: ${nonce}`,
    `Expires: ${new Date(expiresAt).toISOString()}`
  ].join("\n");
}

// Show the public addresses and network settings from this run on the setup page.
for (const element of document.querySelectorAll("[data-setup]")) {
  element.textContent = deployment[element.dataset.setup];
}

if (walletButton) {
  walletButton.addEventListener("click", () => runAction(walletButton, walletFeedback, async () => {
    await getWallet();
    return "";
  }));

  const wallet = window.ethereum;
  if (wallet) {
    // Refresh silently when MetaMask changes its account or network permissions for this site.
    async function refreshWallet() {
      let address;
      try {
        const [accounts, chainId] = await Promise.all([
          wallet.request({ method: "eth_accounts" }),
          wallet.request({ method: "eth_chainId" })
        ]);
        if (BigInt(chainId) === BigInt(deployment.chainId)) address = accounts[0];
      } catch {
        // The wallet may be locked or unavailable.
      }
      if (!walletButton.disabled) showWallet(address);
    }
    wallet.on?.("accountsChanged", refreshWallet);
    wallet.on?.("chainChanged", refreshWallet);
    refreshWallet();
  }
}
