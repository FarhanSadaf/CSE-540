// Off-chain store for encrypted credentials.
// A JSON file that maps a credential ID to its { iv, ciphertext }.
// The store never gets the keys, so it cannot read any credential.

import fs from "node:fs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readStore(file) {
  if (!fs.existsSync(file)) return {};
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

// Starts with an empty store.
export function resetStore(file) {
  fs.mkdirSync(new URL(".", file), { recursive: true });
  fs.writeFileSync(file, "{}");
}

// Returns an error message, or "" if the credential was saved.
export function saveEncrypted(file, id, encrypted) {
  if (!UUID.test(id)) return "Credential ID must be a UUID.";
  if (typeof encrypted?.iv !== "string" || typeof encrypted?.ciphertext !== "string") {
    return "Expected an encrypted credential.";
  }

  const store = readStore(file);
  if (store[id]) return "This credential ID is already stored.";

  store[id] = { iv: encrypted.iv, ciphertext: encrypted.ciphertext };
  fs.writeFileSync(file, JSON.stringify(store, null, 2));
  return "";
}

// Returns { iv, ciphertext }, or null if nothing is stored for this ID.
export function loadEncrypted(file, id) {
  if (!UUID.test(id)) return null;
  return readStore(file)[id] ?? null;
}
