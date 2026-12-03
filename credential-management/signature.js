// University signatures over the credential hash.

import { getBytes, verifyMessage } from "ethers";
import { credentialHash } from "./credential.js";

export function signCredential(credential, university) {
  return university.signMessage(getBytes(credentialHash(credential)));
}

// Returns the address that signed the hash, or null if the signature is not
// a 65-byte signature.
export function recoverSigner(hash, signature) {
  if (!/^0x[0-9a-f]{130}$/i.test(signature)) return null;
  return verifyMessage(getBytes(hash), signature);
}
