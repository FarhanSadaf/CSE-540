// Credential helpers used by both the browser demo and the CLI scripts.
// Only uses ethers and the built-in Web Crypto API, so it runs in both places.

import { concat, getBytes, hexlify, sha256, toUtf8Bytes } from "ethers";

export const CLAIM_FIELDS = ["studentId", "university", "degree", "issuedAt"];

export function hashText(text) {
  return sha256(toUtf8Bytes(text));
}

// The ID stored on-chain is the hash of the credential's UUID.
export function credentialKey(id) {
  return hashText(id);
}

function randomHex(size) {
  return hexlify(crypto.getRandomValues(new Uint8Array(size)));
}

// Hash of one claim. The random salt stops people from guessing a hidden
// value by hashing common values like "Arizona State University".
export function claimHash(field, value, salt) {
  return hashText(JSON.stringify([field, value, salt]));
}

// Credential hash = SHA-256(hash of the ID + the four claim hashes).
// This is the value the university signs and records on-chain.
function combineHashes(id, claimHashes) {
  return sha256(concat([credentialKey(id), ...claimHashes]));
}

export function createCredential(studentId, university, degree) {
  const claims = { studentId, university, degree, issuedAt: new Date().toISOString() };
  const salts = {};
  for (const field of CLAIM_FIELDS) {
    salts[field] = randomHex(16);
  }
  return { id: crypto.randomUUID(), claims, salts };
}

export function credentialHash(credential) {
  const claimHashes = CLAIM_FIELDS.map(field =>
    claimHash(field, credential.claims[field], credential.salts[field])
  );
  return combineHashes(credential.id, claimHashes);
}

// Builds what the student sends to an employer. Claims in `share` are sent
// with their value and salt. The other claims are sent as their hash only.
export function createPresentation(credential, signature, share = CLAIM_FIELDS) {
  const presentation = { id: credential.id, shared: {}, salts: {}, hidden: {}, signature };

  for (const field of CLAIM_FIELDS) {
    const value = credential.claims[field];
    const salt = credential.salts[field];
    if (share.includes(field)) {
      presentation.shared[field] = value;
      presentation.salts[field] = salt;
    } else {
      presentation.hidden[field] = claimHash(field, value, salt);
    }
  }
  return presentation;
}

// Returns what is wrong with a presentation, or "" if it looks right.
export function checkPresentation(presentation) {
  if (typeof presentation?.id !== "string" || typeof presentation.signature !== "string") {
    return "This is not a credential presentation.";
  }
  const shared = presentation.shared ?? {};
  const hidden = presentation.hidden ?? {};

  for (const field of CLAIM_FIELDS) {
    const isShared = Object.hasOwn(shared, field);
    const isHidden = Object.hasOwn(hidden, field);
    if (isShared === isHidden) {
      return `Claim ${field} must be either shared or hidden.`;
    }
    if (isShared && typeof presentation.salts?.[field] !== "string") {
      return `Missing salt for ${field}.`;
    }
    if (isHidden && !/^0x[0-9a-f]{64}$/i.test(hidden[field])) {
      return `Invalid hash for hidden claim ${field}.`;
    }
  }
  return "";
}

// Rebuilds the credential hash from a presentation. If any shared value was
// changed, the result will not match the hash recorded on-chain.
export function presentationHash(presentation) {
  const claimHashes = CLAIM_FIELDS.map(field => {
    if (Object.hasOwn(presentation.hidden, field)) {
      return presentation.hidden[field];
    }
    return claimHash(field, presentation.shared[field], presentation.salts[field]);
  });
  return combineHashes(presentation.id, claimHashes);
}

// Encrypts { credential, signature } with a new AES-256-GCM key.
// The encrypted part goes to the off-chain store. Only the student gets the key.
export async function encryptCredential(record) {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  const data = toUtf8Bytes(JSON.stringify(record));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, data);

  return {
    key: hexlify(key),
    encrypted: { iv: hexlify(iv), ciphertext: hexlify(new Uint8Array(ciphertext)) }
  };
}

// Returns { credential, signature }, or null if the key is wrong.
export async function decryptCredential(encrypted, key) {
  const aesKey = await crypto.subtle.importKey("raw", getBytes(key), "AES-GCM", false, ["decrypt"]);
  const data = await crypto.subtle
    .decrypt({ name: "AES-GCM", iv: getBytes(encrypted.iv) }, aesKey, getBytes(encrypted.ciphertext))
    .catch(() => null);

  if (!data) return null;
  return JSON.parse(new TextDecoder().decode(data));
}
