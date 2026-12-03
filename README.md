# FRUM

FRUM is an end-to-end encrypted (E2EE) one-to-one web chat. Messages are encrypted in the browser with the Web Crypto API; the server relays ciphertext and never receives private keys or plaintext.

**Live demo:** `https://frum-yzim.onrender.com/`  

## How it works

- **Browser:** React UI, Web Crypto (`ECDH` P-256 + `HKDF-SHA256` + `AES-GCM`), and IndexedDB for the private key, pinned peer keys, and encrypted history.
- **Server:** Express, `ws`, and MongoDB. It stores usernames, argon2id password hashes, public keys, fingerprints, friendships, and short-lived ciphertext mailbox entries. It never stores private keys or plaintext.
- **Single origin:** Express serves the built React app plus `/api` and `/ws`.

## Features

- E2EE text messaging with per-conversation shared keys derived from static ECDH key pairs.
- Trust-on-first-use (TOFU) key pinning with SHA-256 fingerprints for out-of-band verification.
- Client-side encrypted message history in IndexedDB.
- A short-lived ciphertext mailbox for offline recipients.
- Friends list, presence, delivered/viewed indicators.
- Account sessions with argon2id password hashing.

## Security model and limitations

### What is protected

- Message **content** is encrypted before it leaves the browser. The server sees ciphertext only.
- Private keys are generated as non-extractable `CryptoKey`s and never leave the browser.
- Passwords are stored as argon2id hashes.
- The offline mailbox stores ciphertext only, expires via a MongoDB TTL index, and is deleted when the recipient acknowledges receipt.

### Threat model

- **Trusted:** the user's browser and device.
- **Untrusted:** the server and the network.
- **Not defended against:** a compromised browser, a malicious extension, or an attacker with control of the device.

### MITM and TOFU

- **First contact is vulnerable.** A malicious server can substitute its own public key when two users first exchange keys. TOFU only detects this if users actually compare fingerprints out of band.
- **No identity binding beyond TOFU.** Keys are not signed by a CA and usernames are not cryptographically bound to keys; the server is the source of public keys.
- **Key changes are detected, not prevented.** If a peer's key later changes, the client raises a key-change warning and requires explicit trust. A user who ignores or blindly accepts that warning defeats the protection.

### Malicious or compromised server

A malicious server cannot decrypt messages or forge valid ciphertext without the keys, but it can:

- read **metadata**: who talks to who, when, message sizes, IP addresses, presence, and friend relationships;
- **drop, delay, reorder, or withhold** messages and mailbox entries;
- **replay** ciphertext
- **lie** about presence, delivered, and viewed status;
- **deny service** or tamper with data so decryption fails.

### No forward secrecy

FRUM uses static-static ECDH, so each pair of users has one long-lived shared secret. There is no Double Ratchet and no forward secrecy or post-compromise security:

- compromise of a private key exposes messages encrypted under the derived key, including retained mailbox ciphertext;
- compromise does not require the attacker to have recorded anything at the time;
- the trade-off is a small protocol suitable for a semester project.

### Client and account weaknesses

- IndexedDB is **not encrypted at rest**. A same-origin script (XSS), malicious extension, or device compromise can use the stored non-extractable key through the browser's crypto API.
- Sessions use `express-session` with the default in-memory store. Restarts, redeploys, and free-tier idle spin-downs log everyone out; this is accepted for the demo.
- No 2FA, email verification, account recovery, or signup CAPTCHA. Login rate limiting is in memory and resets on restart.
- Password policy is minimal (8+ characters with a letter and a number).
- Keys are **per device**. Signing in on a new device creates a new key pair, so peers must re-verify the fingerprint and old history is not available there.
- Losing the device loses the local history; there is no server-side history to restore.

### Retention and metadata

- The server keeps account credentials, public keys, fingerprints, friendships, and presence/connection metadata.
- Mailbox entries are ciphertext only and expire after roughly 24 hours (TTL), but are otherwise retained until acknowledged.
- Message history exists only in the recipient's and sender's browsers.

## Running locally

### Prerequisites

- Node.js 22+ (developed on Node 24)
- A local `mongod` or a MongoDB Atlas connection string

### Server

```bash
cd FRUM/server
npm ci
```

Create `FRUM/server/.env`:

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017
SESSION_SECRET=replace-with-a-long-random-string
PORT=3000
```

Then:

```bash
npm start
```

### Frontend

```bash
cd FRUM/frontend/React
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/ws` to `http://localhost:3000`.

## Deployment

One Render Web Service plus MongoDB Atlas:
Free-tier caveats: the service spins down after 15 idle minutes (cold start 1 minute), sessions are lost on restart, and the keep-alive pinger is schedule-limited to stay within the 750 monthly instance-hours.

## Project layout

```bash
FRUM/
  server/                  Express API, WebSocket relay, MongoDB access
  frontend/React/          React app (Vite, TypeScript)
  frontend/src/            Shared browser code: Web Crypto + IndexedDB
docs/                      Course/design docs and tutorial
```

## Data model

**MongoDB (`frum` database)**

- `Users`: `username`, `passwordHash`, `publicKey`, `keyFingerprint`
- `friends`: directionless `pair`, `sender`, `recipient`, `status`, timestamps
- `offlineMessages`: `sender`, `recipient`, `iv`, `ciphertext`, `messageId`, `createdAt` (TTL)

**IndexedDB (`client storage`)**

- `keys`: owner-scoped private key, public identity, derived conversation keys
- `peers`: owner-scoped pinned peer keys and fingerprints
- `messages`: owner-scoped encrypted message history
