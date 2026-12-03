# CSE 540 - Group 25 - Project 2

Decentralized Identity and Access Management (IAM) dApp

Maxwell Goisman, Abdullah Alzoabi, Nawaf Alsufiani, Ju-Won Hyun, Farhan Sadaf

## Our project

We are building a system for verifying university credentials. Universities sign and issue credentials. Employers check who signed them, whether the data has changed, and whether the credentials are still valid.

Students share signed credentials as JSON files. The smart contracts track approved university wallets and store credential hashes, wallet addresses, and status. The original credentials and signatures stay in the JSON files.

## Main files

- `server.js` - starts the local chain and serves the browser demo.
- `frontend/pages/` - HTML pages for the browser demo.
- `frontend/js/` - wallet connections, registration, issuance, and verification.
- `frontend/styles/` - the stylesheet shared by all demo pages.
- `contracts/IssuerRegistry.sol` - approves universities and removes their approval.
- `contracts/CredentialRegistry.sol` - registers student DID hashes and handles issuing, revoking, and checking credentials.
- `contracts/interfaces/` - defines the interfaces for both contracts.
- `credential-management/credential.js` - creates and hashes credentials.
- `credential-management/signature.js` - signs credentials and recovers the signer’s address.
- `credential-management/signed-storage.js` - saves and retrieves original credentials and signatures.
- `credential-management/verification.js` - checks the signature against the recorded issuer, then checks contract validity.
- `data/demo-credentials.csv` - contains 20 sample credentials for 5 students.
- `scripts/check-contracts.js` - checks contract permissions, invalid inputs, duplicates, revocation, and events.
- `scripts/integrated-demo.js` - connects the modules and runs the complete demo.
- `scripts/gas-report.js` - measures gas used by deployment and each contract function.

## How the command-line demo works

1. The admin approves university wallets.
2. Students register DID hashes with their test wallets.
3. The script reads the CSV and creates a credential with a new ID and timestamp for each row.
4. The university signs each credential. The script saves the data and signature together in JSON.
5. The university records each credential’s hash on the blockchain.
6. JavaScript checks the signature against the recorded issuer. The contract function `isCredentialValid()` checks the hash, issuer approval, and revocation status. Both checks must pass.

## Demo results

The demo issues and verifies 20 credentials for 5 students, then checks four invalid cases.

| Scenario | Valid |
| --- | --- |
| Original credential | true |
| Changed degree | false |
| Wrong signer | false |
| Invalid signature | false |
| Revoked credential | false |

The wrong-signer case uses a second approved university. Verification requires a signature from the university that issued the credential.

## Gas usage

Measured with `scripts/gas-report.js` on the local Hardhat network (Solidity 0.8.34, optimizer off). Averages cover 5 students and 20 credentials.

| Action | Caller | Gas |
| --- | --- | --- |
| Deploy `IssuerRegistry` | Admin | 534,287 |
| Deploy `CredentialRegistry` | Admin | 1,042,509 |
| `authorizeIssuer` | Admin | 47,741 |
| `revokeIssuerAuthorization` | Admin | 25,847 |
| `registerDID` | Student | 45,890 |
| `issueCredential` | University | ~125,240 |
| `revokeCredential` | University | 30,859 |
| `verifyAndLogCredential` | Employer | 39,836 |
| `isCredentialValid` | Employer | 37,850 (view call, free) |

Issuing a credential costs the most because it writes a new record to storage. The cost stays the same as more credentials are issued because only hashes and addresses are stored on-chain. Employers can check credentials for free with `isCredentialValid()`, which the browser demo uses.

Cost in ETH = gas × gas price (gwei) × 10⁻⁹.

## Tools

Solidity, Hardhat, Ethers.js, Node.js, and SHA-256.

The demo runs on a local Hardhat network with test wallets.

## How to run it

The browser demo requires Node.js 22.13 or newer. Run these commands from the project folder.

```bash
npm ci
npm run compile
node server.js
```

The homepage is at `http://localhost:3000`. The server starts the local chain and prints the private test keys for both demo accounts in Terminal.

| Page | Purpose |
| --- | --- |
| `/setup` | Shows how to add the local network, import the test accounts, and connect MetaMask. |
| `/student` | Registers student IDs and signs wallet ownership requests. |
| `/university` | Issues and revokes signed credentials using an approved university wallet. |
| `/employer` | Checks signed credentials and verifies student wallet ownership. |

For wallet ownership proof, the employer creates a request and keeps that tab open. The student signs the request on `/student` in another tab. The signed proof goes back to the employer tab. Each server restart starts a fresh chain.

### Command-line checks

Run these checks after installing dependencies and compiling the contracts.

```bash
npx hardhat run scripts/check-contracts.js
npx hardhat run scripts/integrated-demo.js
npx hardhat run scripts/gas-report.js
```

The integrated demo adds signed credentials to `data/signed-credentials.json`. Git ignores this file. Each run deploys fresh contracts, so the saved records belong to the deployment that issued them.

## What we still need to do

- Improve credential storage and student sharing beyond downloaded JSON files.
- Extend testing for the final report.

This class project uses dummy data and runs independently of ASU systems. The issuer is responsible for the academic claims in each credential.
