# CSE 540 - Group 25 - Project 2

Decentralized Identity and Access Management (IAM) dApp

Maxwell Goisman, Abdullah Alzoabi, Nawaf Alsufiani, Ju-Won Hyun, Farhan Sadaf

## Our project

We are building a system for verifying university credentials. Universities sign and issue credentials. Students control who sees them and which details they share. Employers check who signed them, whether the data has changed, and whether the credentials are still valid.

- **On-chain:** approved university wallets, student DID hashes, credential hashes, revocation status, and verification events. No personal data is stored on-chain.
- **Off-chain:** the full signed credential, encrypted with AES-256-GCM in an off-chain store. Only the student gets the decryption key.
- **Selective disclosure:** each claim (student ID, university, degree, issue date) has its own salt. A student can share only some claims, and the employer can still check the university's signature and the on-chain hash.
- **Audit log:** an employer can record a check on-chain with `verifyAndLogCredential()`, which emits a `CredentialVerified` event.

## Main files

- `server.js` - starts the local chain, serves the browser demo, and runs the encrypted off-chain store (`/api/credentials`).
- `frontend/pages/` - HTML pages for the browser demo.
- `frontend/js/` - wallet connections and the student, university, and employer flows.
- `frontend/styles/` - the stylesheet shared by all demo pages.
- `contracts/IssuerRegistry.sol` - approves universities and removes their approval.
- `contracts/CredentialRegistry.sol` - registers student DID hashes and handles issuing, revoking, checking, and logging credentials.
- `contracts/interfaces/` - defines the interfaces for both contracts.
- `credential-management/credential.js` - credential format, per-claim salts, selective disclosure, and AES-256-GCM encryption. The browser and the CLI use the same file.
- `credential-management/signature.js` - signs credential hashes and recovers the signer’s address.
- `credential-management/verification.js` - verifies a presentation: format, issuance record, signer, and on-chain status.
- `credential-management/encrypted-store.js` - off-chain store that only holds ciphertext.
- `data/demo-credentials.csv` - contains 20 sample credentials for 5 students.
- `test/` - structured tests for the contracts and the off-chain modules.
- `scripts/check-contracts.js` - checks contract permissions, invalid inputs, duplicates, revocation, and events.
- `scripts/integrated-demo.js` - connects the modules and runs the complete demo.
- `scripts/gas-report.js` - measures gas used by deployment and each contract function.

## How it works

**Issuance:**

Create credential with per-claim salts → University signs the credential hash → Encrypt the signed credential → Store the ciphertext off-chain → Record the hash on-chain → Give the key to the student

**Sharing:**

Student fetches the ciphertext → Decrypts it with the key → Chooses which claims to reveal → Sends the presentation to the employer

**Verification:**

Rebuild the credential hash from the presentation → Find the issuance record → Match the signer to the recorded issuer → `isCredentialValid()` checks the hash, issuer approval, and revocation status → Optionally record the check with `verifyAndLogCredential()`

A claim's hash is `SHA-256(JSON.stringify([field, value, salt]))`. The credential hash is `SHA-256(SHA-256(id) || claim hashes)`. A hidden claim is sent as its hash only. Its random salt stops anyone from guessing the value by hashing common values.

## Demo results

The command-line demo issues and verifies 20 credentials for 5 students, then checks these cases.

| Scenario | Valid |
| --- | --- |
| Original credential (all claims) | true |
| Degree only (selective disclosure) | true |
| Changed degree | false |
| Wrong signer | false |
| Invalid signature | false |
| Decrypting with another student's key | false |
| Revoked credential | false |

The wrong-signer case uses a second approved university. Verification requires a signature from the university that issued the credential. The demo also records one verification on-chain and reads the `CredentialVerified` event back.

## Gas usage

Measured with `scripts/gas-report.js` on the local Hardhat network (Solidity 0.8.34, optimizer off). Averages cover 5 students and 20 credentials.

| Action | Caller | Gas |
| --- | --- | --- |
| Deploy `IssuerRegistry` | Admin | 534,275 |
| Deploy `CredentialRegistry` | Admin | 1,042,509 |
| `authorizeIssuer` | Admin | 47,741 |
| `revokeIssuerAuthorization` | Admin | 25,847 |
| `registerDID` | Student | 45,890 |
| `issueCredential` | University | ~125,240 |
| `revokeCredential` | University | 30,859 |
| `verifyAndLogCredential` | Employer | 39,836 |
| `isCredentialValid` | Employer | 37,850 (view call, free) |

Issuing a credential costs the most because it writes a new record to storage. The cost stays the same as more credentials are issued because only hashes and addresses are stored on-chain. Selective disclosure and encryption happen off-chain, so they add no gas. Employers can check credentials for free with `isCredentialValid()` and pay only if they want an on-chain audit record.

Cost in ETH = gas × gas price (gwei) × 10⁻⁹.

## Tools

Solidity, Hardhat, Ethers.js, Node.js, SHA-256, and AES-256-GCM (Web Crypto API).

The demo runs on a local Hardhat network with test wallets.

## How to run it

The browser demo requires Node.js 22.13 or newer. Run these commands from the project folder.

```bash
npm ci
npm run compile
node server.js
```

The homepage is at `http://localhost:3000`. The server starts the local chain and prints the private test keys for the university, student, and employer demo accounts in Terminal.

| Page | Purpose |
| --- | --- |
| `/setup` | Shows how to add the local network, import the test accounts, and connect MetaMask. |
| `/student` | Registers student IDs, opens encrypted credentials, creates presentations with selected claims, and signs wallet ownership requests. |
| `/university` | Issues and revokes credentials using an approved university wallet. Downloads the key file for the student. |
| `/employer` | Verifies presentations, records verifications on-chain, shows the verification history, and verifies student wallet ownership. |

Browser demo steps:

1. **Student:** register a student ID.
2. **University:** issue a credential to that student. A `credential-key-….json` file downloads.
3. **Student:** open the credential with the key file, choose the claims to share, and download the presentation.
4. **Employer:** verify the presentation. Hidden claims show as hidden. Select the employer account in MetaMask and click **Record verification** to log the check on-chain.
5. **Wallet ownership:** the employer downloads a proof request and keeps that tab open. The student signs it on `/student` in another tab. The signed proof goes back to the employer tab.
6. **University:** revoke the credential. Verifying it again fails.

Each server restart starts a fresh chain and an empty off-chain store (`data/encrypted-credentials.json`).

### Tests and command-line checks

Run these after installing dependencies.

```bash
npx hardhat test
npx hardhat run scripts/check-contracts.js
npx hardhat run scripts/integrated-demo.js
npx hardhat run scripts/gas-report.js
```

`npx hardhat test` runs 30 tests for access control, input validation, issuance, revocation, verification logging, selective disclosure, encryption, the off-chain store, and end-to-end presentation checks.

The integrated demo writes its ciphertext to `data/demo-encrypted-credentials.json`. Git ignores both store files.

## Future work

- Zero-knowledge proofs, for example proving a GPA threshold without revealing the GPA.
- Deploying to a public testnet such as Polygon Amoy or Sepolia.
- Storing ciphertext on IPFS instead of a single server.

This class project uses dummy data and runs independently of ASU systems. The issuer is responsible for the academic claims in each credential.
