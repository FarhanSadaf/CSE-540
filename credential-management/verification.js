// Checks a presentation the way an employer would:
//   1. The presentation has the right format.
//   2. The chain has an issuance record for this credential.
//   3. The university signature matches the recorded issuer.
//   4. isCredentialValid() confirms the hash, issuer approval, and that it is not revoked.

import { checkPresentation, credentialKey, presentationHash } from "./credential.js";
import { recoverSigner } from "./signature.js";

export async function verifyPresentation(presentation, registry) {
  const problem = checkPresentation(presentation);
  if (problem) {
    return { valid: false, message: problem };
  }

  const credentialId = credentialKey(presentation.id);
  const hash = presentationHash(presentation);

  const [event] = await registry.queryFilter(registry.filters.CredentialIssued(credentialId));
  if (!event) {
    return { valid: false, message: "This credential has no issuance record on the chain." };
  }

  // The employer page needs these to log the check and to ask for a wallet proof.
  const result = { credentialId, hash, issuer: event.args.issuer, student: event.args.student };

  const signer = recoverSigner(hash, presentation.signature);
  if (signer === null) {
    return { ...result, valid: false, message: "The university signature is invalid." };
  }
  if (signer !== result.issuer) {
    return { ...result, valid: false, message: "The signature does not match the university that issued this credential." };
  }

  const isValid = await registry.isCredentialValid(credentialId, hash);
  if (!isValid) {
    return { ...result, valid: false, message: "The credential data changed, or the credential is no longer active." };
  }

  return { ...result, valid: true, message: "Valid credential" };
}
