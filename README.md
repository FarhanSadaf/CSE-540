# CSE 540 - Group 25
## Decentralized Identity and Access Management (IAM) dApp

Maxwell Goisman, Abdullah Alzoabi, Nawaf Alsufiani, Ju-Won Hyun, Farhan Sadaf

Final report: https://docs.google.com/document/d/13ukMX4fIyGR_i4JyV3NS-6q38XUpu95NM5v6P56Eev0/edit?tab=t.0

## The problem

Employers usually verify a degree by contacting the university registrar or a paid clearinghouse. This is slow, the employer has to trust a middleman, and the student has no say in how much of their record is shared. Student records also sit in central databases, so one breach can expose many students at once.

## Why blockchain

- **No middleman for verification.** Anyone can check a credential against the chain without contacting the university.
- **Tamper evidence.** The credential hash is recorded on-chain, so any change to the credential is detected.
- **Shared trust list.** The list of approved universities is public, and removing a university invalidates its credentials immediately.
- **Student control.** The student holds the credential and decides what each employer sees.

Only hashes, addresses, and status go on-chain. Personal data stays off-chain and encrypted.

## Stakeholders

| Role | What they do |
|---|---|
| Admin | Deploys the contracts. Approves or removes universities. |
| University (issuer) | Signs and issues credentials. Revokes them when needed. |
| Student (holder) | Registers a DID. Holds the decryption key. Chooses which claims to share. |
| Employer (verifier) | Verifies a presentation. Can record the check on-chain. Checks wallet ownership. |

## Architecture

| On-chain | Off-chain |
|---|---|
| Approved university addresses | Full credential claims |
| Student DID hash and wallet | Per-claim salts |
| Credential ID hash and credential hash | University signature |
| Issuer, student address, revoked flag | AES-256-GCM ciphertext (off-chain store) |
| Issuance, revocation, and verification events | Decryption key (student only) |

### How it works

**Issuance:** create the credential with a salt for each claim → the university signs the credential hash → encrypt the signed credential → store the ciphertext off-chain → record the hash on-chain → give the key file to the student.

**Sharing:** the student fetches the ciphertext → decrypts it with the key → chooses which claims to reveal → sends the presentation to the employer.

**Verification:** rebuild the credential hash from the presentation → find the issuance record → match the signer to the recorded university → `isCredentialValid()` checks the hash, issuer approval, and revocation status → optionally record the check with `verifyAndLogCredential()`.

A claim's hash is `SHA-256(JSON.stringify([field, value, salt]))`. The credential hash is `SHA-256(SHA-256(id) || claim hashes)`. A hidden claim is sent as its hash only. Its random salt stops anyone from guessing the value by hashing common values.

### Design decisions and trade-offs

| Decision | Why | Trade-off |
|---|---|---|
| Hashes on-chain, data off-chain | Keeps personal data out of a permanent public ledger and keeps gas low | Verification needs the off-chain presentation too |
| Salted hashes for selective disclosure | Works with normal signatures and adds no gas | A shared claim is revealed in full; no range proofs |
| Encrypted database instead of IPFS | Simple to run and easy to delete data from | Depends on one server |
| Issuer approval checked at verification time | Removing a university revokes all its credentials in one transaction | A mistaken removal affects every credential from that university |
| Free checks, optional logging | Employers verify for free and only pay for an audit record | The audit log only has checks that someone chose to record |
| Public Ethereum | Anyone can verify without joining a network | Transaction metadata is public |

## How to run it

The browser demo requires Node.js 22.13 or newer and the MetaMask browser extension. Run these commands from the project folder.

```bash
npm ci
npm run compile
node server.js
```

The homepage is at http://localhost:3000. The server starts the local chain and prints the private test keys for the university, student, and employer demo accounts in Terminal.

> **After restarting the server:** each restart starts a new chain, but MetaMask remembers the old transaction count (nonce), so transactions will fail. Reset each test account in MetaMask (**Settings → Advanced → Clear activity tab data**) before using the demo again.

| Page | Purpose |
|---|---|
| `/setup` | Shows how to add the local network, import the test accounts, and connect MetaMask. |
| `/student` | Registers student IDs, opens encrypted credentials, creates presentations with selected claims, and signs wallet ownership requests. |
| `/university` | Issues and revokes credentials using an approved university wallet. Downloads the key file for the student. |
| `/employer` | Verifies presentations, records verifications on-chain, shows the verification history, and verifies student wallet ownership. |

### Browser demo steps

1. **Student:** register a student ID.
2. **University:** issue a credential to that student. A `credential-key-….json` file downloads.
3. **Student:** open the credential with the key file, choose the claims to share, and download the presentation.
4. **Employer:** verify the presentation. Hidden claims show as hidden. Select the employer account in MetaMask and click **Record verification** to log the check on-chain.
5. **Wallet ownership:** the employer downloads a proof request and keeps that tab open. The student signs it on `/student` in another tab. The signed proof goes back to the employer tab.
6. **University:** revoke the credential. Verifying it again fails.

Each server restart starts a fresh chain and an empty off-chain store (`data/encrypted-credentials.json`).

## Main files

- `server.js` - starts the local chain, serves the browser demo, and runs the encrypted off-chain store (`/api/credentials`).
- `frontend/pages/` - HTML pages for the browser demo.
- `frontend/js/` - wallet connections and the student, university, and employer flows.
- `frontend/styles/` - the stylesheet shared by all demo pages.
- `contracts/IssuerRegistry.sol` - approves universities and removes their approval.
- `contracts/CredentialRegistry.sol` - registers student DID hashes and handles issuing, revoking, checking, and logging credentials.
- `contracts/interfaces/` - defines the interfaces for both contracts.
- `credential-management/credential.js` - credential format, per-claim salts, selective disclosure, and AES-256-GCM encryption. The browser and the CLI use the same file.
- `credential-management/signature.js` - signs credential hashes and recovers the signer's address.
- `credential-management/verification.js` - verifies a presentation: format, issuance record, signer, and on-chain status.
- `credential-management/encrypted-store.js` - off-chain store that only holds ciphertext.
- `data/demo-credentials.csv` - contains 20 sample credentials for 5 students.
- `test/` - structured tests for the contracts and the off-chain modules.
- `scripts/demo.js` - reads the CSV credentials and issues and checks them on the contracts (the first version of the CLI demo).
- `scripts/check-contracts.js` - checks contract permissions, invalid inputs, duplicates, revocation, and events.
- `scripts/integrated-demo.js` - connects the modules and runs the complete demo.
- `scripts/gas-report.js` - measures gas used by deployment and each contract function.

## Tests and results

```bash
npm test
npx hardhat run scripts/check-contracts.js
npx hardhat run scripts/integrated-demo.js
npx hardhat run scripts/gas-report.js
```

`npm test` (same as `npx hardhat test`) runs 30 tests for access control, input validation, issuance, revocation, verification logging, selective disclosure, encryption, the off-chain store, and end-to-end presentation checks.

The integrated demo issues and verifies 20 credentials for 5 students, then checks these cases.

| Scenario | Valid |
|---|---|
| Original credential (all claims) | true |
| Degree only (selective disclosure) | true |
| Changed degree | false |
| Wrong signer | false |
| Invalid signature | false |
| Decrypting with another student's key | false |
| Revoked credential | false |

The wrong-signer case uses a second approved university. Verification requires a signature from the university that issued the credential. The demo also records one verification on-chain and reads the `CredentialVerified` event back. It writes its ciphertext to `data/demo-encrypted-credentials.json`. Git ignores both store files.

### Gas usage

Measured with `scripts/gas-report.js` on the local Hardhat network (Solidity 0.8.34, optimizer off). Averages cover 5 students and 20 credentials.

| Action | Caller | Gas |
|---|---|---|
| Deploy IssuerRegistry | Admin | 534,275 |
| Deploy CredentialRegistry | Admin | 1,042,509 |
| authorizeIssuer | Admin | 47,741 |
| revokeIssuerAuthorization | Admin | 25,847 |
| registerDID | Student | 45,890 |
| issueCredential | University | ~125,240 |
| revokeCredential | University | 30,859 |
| verifyAndLogCredential | Employer | 39,836 |
| isCredentialValid | Employer | 37,850 (view call, free) |

With the optimizer on (200 runs), deployment costs about 48% less and each function call 0.6–3.6% less. The full comparison is in Table V of the final report.

Issuing a credential costs the most because it writes a new record to storage. The cost stays the same as more credentials are issued because only hashes and addresses are stored on-chain. Selective disclosure and encryption happen off-chain, so they add no gas. Employers can check credentials for free with `isCredentialValid()` and pay only if they want an on-chain audit record.

Cost in ETH = gas × gas price (gwei) × 10⁻⁹. At 10 gwei, issuing one credential costs about 0.00125 ETH, and issuing 10,000 diplomas would cost about 12.5 ETH on Ethereum mainnet. A layer-2 network or batching would lower this.

## Privacy and limitations

- **Student ID hash can be guessed.** `registerDID` stores an unsalted hash of the student ID. Student IDs follow a small pattern, so someone could hash every possible ID and match it to a wallet.
- **Credentials can be linked.** `CredentialIssued` records the student's wallet, so anyone can see how many credentials a wallet has and which universities issued them.
- **Verification logs show activity.** `CredentialVerified` records which employer checked a credential and when. This is why logging is optional.
- **Presentations can be correlated.** If a student shows the same credential to two employers, the two employers could compare files and link them.
- **Local network only.** The system runs on a local Hardhat chain, not a public testnet.
- **Simplified DID.** We anchor a hash of the student ID tied to the wallet address instead of a full W3C DID document with keys and service endpoints.

## Future work

- Zero-knowledge proofs, for example proving a GPA threshold without revealing the GPA, and unlinkable presentations.
- Salted DID hashes and a new wallet per credential to reduce linking.
- Full W3C DID documents with key rotation.
- Deploying to a public testnet such as Polygon Amoy or Sepolia.
- Storing ciphertext on IPFS or a replicated database instead of a single server.

## Team contributions

| Member | Contribution |
|---|---|
| Maxwell Goisman | Repository description, first version of the IssuerRegistry and CredentialRegistry contracts, code comments |
| Abdullah Alzoabi | Hardhat project setup, Solidity interfaces (IIssuerRegistry, ICredentialRegistry), setup and usage documentation |
| Nawaf Alsufiani | Initial credential management module for creating, hashing, and testing sample credentials |
| Ju-Won Hyun | University signatures, encrypted off-chain storage, selective disclosure, and verification logging, connected to the contracts and front end; 30 automated tests and the gas report |
| Farhan Sadaf | Front end for the setup, university, student, employer pages, demo server, and end-to-end browser demo testing |

This class project uses dummy data and runs independently of ASU systems. The issuer is responsible for the academic claims in each credential.
