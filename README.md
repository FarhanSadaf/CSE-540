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

The demo issues and
