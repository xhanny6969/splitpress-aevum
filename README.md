# SplitPress on QDay Aevum

**Refundable ERC-1155 digital ownership licenses, multi-party collaborator revenue splits, and EIP-3009 `tUSD8` checkout with zero ERC-20 approvals.**

Built from scratch on **QDay Aevum Testnet (Chain ID 44005)** using **tUSD8** (`0x456569838f1d43009A91ebA4263147Afd7233483`, 6 decimals).

---

## Problem Statement

Selling independent software, datasets, benchmarks, and audio/shader kits on-chain creates three unresolved UX and trust failures:

1. **No refundable trial without NFT double-spending:** Once an ERC-1155 license is minted, a buyer could transfer it to a second wallet before claiming a refund.
2. **Manual post-sale royalty splitting:** Studios co-authored by engineers, visual artists, and sound designers normally collect 100% into one address and settle splits manually off-chain.
3. **Approval friction for humans and scripted agents:** Standard ERC-20 checkouts force a two-transaction `approve` + `buy` flow and leave persistent token allowances open on user and agent wallets.

## How SplitPress Works

SplitPress combines **Digital Ownership**, **Decentralized Payments**, **Agent-Ready Scoped Checkout**, and **Safety, Trust & Controls** in a single coherent flow:

```
  Buyer / Scoped Policy Agent
        |
        | 1. Sign EIP-3009 ReceiveWithAuthorization (0 ERC-20 approve, 0 dangling allowance)
        |    (Submitted by buyer in browser UI, or by a separate relayer gaslessly in CLI)
        v
  SplitPress.buyWithAuthorization(...) -> tUSD8.receiveWithAuthorization(..., v, r, s)
        |
        +---> Locks tUSD8 in trial reserve + mints transfer-locked ERC-1155 SKU
        |
        +---> Inside trial window: buyer calls refundTrial(id)
        |       -> burns ERC-1155 keycard + returns 100% tUSD8 atomically
        |
        +---> Early seal by buyer OR expiry settlement by anyone:
                -> unlocks ERC-1155 transferability (SEALED)
                -> credits 1..8 collaborators by basis points (10,000 bps, 0 dust)
                -> collaborators pull claimEarnings() anytime
```

1. **Studio Identity (`StudioRegistry.sol`):** Studios register a display name on-chain. Only verified studios show the green `VERIFIED STUDIO` badge; unverified studios trigger a UI warning and on-chain buyer consent flag (`acceptUnverifiedStudio`). Renaming a verified studio automatically revokes verification to prevent bait-and-switch takeovers.
2. **EIP-3009 Checkout (`SplitPress.buyWithAuthorization`):** Calls the universal FiatTokenV2 `(v, r, s)` overload of `receiveWithAuthorization` after verifying the live `tUSD8` EIP-712 `DOMAIN_SEPARATOR` (preflight evidence committed in [tusd8-preflight.json](./contracts/deployments/tusd8-preflight.json), reproducible via `npm.cmd run check:tusd8`). The bound nonce hashes `chainId`, contract address, `skuId`, `buyer`, `price`, risk consent, and a unique salt so third-party relayers cannot divert licenses or replay signatures. Classic 2-step ERC-20 `approve` + `buy` is also supported.
3. **Transfer-Locked Trial & Atomic Burn-to-Refund (`_update` + `refundTrial`):** While `lockedUnits[account][skuId] > 0`, ERC-1155 transfers (`safeTransferFrom` and `safeBatchTransferFrom`) revert with `LicenseLockedDuringTrial`. Calling `refundTrial(purchaseId)` burns the keycard and returns 100% `tUSD8` atomically.
4. **Pull-Payment Collaborator Splits (`settlePurchase` + `claimEarnings`):** Once the buyer seals early or the trial window expires, proceeds split across 1 to 8 collaborator wallets summing to `10,000 bps`, routing any integer division remainder to lead collaborator `#0` so zero wei is stranded.
5. **On-Chain SVG License Keycards (`uri(uint256)`):** Renders a self-contained Base64 SVG license plate containing the SKU ID, title, edition tag, `tUSD8` price, and collaborator split count with strict metadata character validation (`_assertSafeText`) to prevent JSON or SVG injection.

---

## Safety, Trust & Controls

| Control | Contract Enforcement | Why It Matters |
|---|---|---|
| **Studio Verification & Rename Lock** | `StudioRegistry.registerStudio` clears `verified = false` on rename | Stops impersonators from verifying a clean name and renaming to a famous studio |
| **Explicit Unverified Studio Consent** | `_validateBuy` reverts with `UnverifiedStudioRiskNotAccepted` unless opted in | Prevents blind purchases from unverified publishers |
| **Transfer-Locked Trial Escrow** | `_update` enforces `balanceOf >= lockedUnits` across single & batch transfers | Eliminates ERC-1155 buy -> transfer -> refund exploits |
| **Pause-Safe User Exit** | `refundTrial`, `settlePurchase`, and `claimEarnings` omit `whenNotPaused` | Emergency `pause()` halts new listings/purchases without trapping buyer refunds or author payouts |
| **Live Price Cap & Slippage Guard** | `_validateBuy` enforces both buyer `maxPrice` and operator `maxReleasePrice` | Lowering `maxReleasePrice` immediately protects existing listings too; blocks sudden price spikes |
| **Non-Custodial Owner Boundaries** | `renounceOwnership()` disabled; `rescueExcess()` can sweep only `balance - reserve - claimable` | Owner can never seize trial escrow or collaborator earnings, and cannot brick verification/pause permanently |
| **Metadata Injection Guard** | `_assertSafeText` rejects `< 0x20` and `" \ < > &` on `title` and `versionTag` | Keeps on-chain `uri()` JSON and SVG well-formed |
| **Shanghai EVM Compliance Guard** | `hardhat.config.js` targets `evmVersion: "shanghai"` + `@openzeppelin/contracts@5.0.2` | Automated test scans both creation and runtime bytecode for zero Cancun `MCOPY` (`0x5e`) opcodes |
| **Indexed Bounded Log Queries** | `readReleaseReceipts` queries indexed `skuId` events in `<= 900`-block chunks with pagination | Compatible with QDay Aevum RPC block-range caps; core state reads use on-chain view getters |

### Trust Model & Off-Chain Delivery Boundaries (Honest Scope)
- **Verification badge:** On testnet, the deployer acts as the registry operator verifying demo studios. In production, `StudioRegistry` ownership transfers to a multi-sig or DAO governance address.
- **Artifact delivery gating:** `SplitPress` manages on-chain payment, trial escrow, and ERC-1155 ownership. The UI hides `artifactUri` from non-holders, and off-chain download servers gate file access by verifying `hasActiveLicense(wallet, skuId)` (or signature-gated download challenges). For un-gated static file downloads where trial download-then-refund is undesired, publishers should set `trialWindow = 0` (instant settlement) or serve a preview build during the trial window.
- **Self-purchase guard:** `SelfPurchaseBlocked` prevents the publisher wallet from buying its own SKU directly; like any permissionless EVM protocol, separate wallets can still purchase.
- **Agent CLI scope:** `contracts/scripts/agent-buy.js` is a deterministic policy checkout and gasless relayer script (spend cap + verified-studio check + EIP-3009 signing), not an LLM wrapper.

---

## QDay Aevum Testnet Contracts & Network

- **Network:** QDay Aevum Testnet (`Chain ID: 44005`)
- **RPC URL:** `https://rpc-test.qday.info`
- **Explorer:** `https://explorer-test.qday.info`
- **Faucet (`tQDAY` + `tUSD8`):** `https://faucet.qday.info/en`

| Contract | Address |
|---|---|
| Official `tUSD8` (EIP-3009, 6 decimals) | [`0x456569838f1d43009A91ebA4263147Afd7233483`](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483) |
| `StudioRegistry` | [`0x6F601dc4Ae10f29475856ceEb8aA0873dFe1ac29`](https://explorer-test.qday.info/address/0x6F601dc4Ae10f29475856ceEb8aA0873dFe1ac29) |
| `SplitPress` | [`0xE59c6513cdaaE3EFE87376769B6E8D854fFFFEF2`](https://explorer-test.qday.info/address/0xE59c6513cdaaE3EFE87376769B6E8D854fFFFEF2) |

Live Deployment URL: https://xhanny6969.github.io/splitpress-aevum/
Demo Video URL: https://youtu.be/VbDtP8uRdnQ (MP4 mirror: https://github.com/xhanny6969/splitpress-aevum/releases/download/v1.0.0/splitpress-demo.mp4)

---

## Project Layout

- `contracts/`: Hardhat workspace (`StudioRegistry.sol`, `SplitPress.sol`, `ITUSD8.sol`, `MockUSD8.sol`, `ReentrantBuyer.sol`), **21 passing unit tests**, live `tUSD8` preflight script (`scripts/check-tusd8.js` + `deployments/tusd8-preflight.json`), local demo seeder, Aevum deploy/seed/verify scripts, and gasless-relay agent checkout CLI (`scripts/agent-buy.js`).
- `app/`: Vite + React 19 + TypeScript + Tailwind CSS 4 + `viem` web application (`Catalog`, `ReleaseDetail`, `Licenses`, `Publish`, `Desk`), designed around archival print spec plates (`app/DESIGN.md`, verified WCAG AA contrast, local browser SHA-256 file hashing, self-hosted fonts).
- `docs/`: 2-minute demo video script (`docs/VIDEO-SCRIPT.md`) and DoraHacks BUIDL copy (`docs/DORAHACKS-SUBMISSION.md`).
- `scripts/publish-github.mjs`: Clean GitHub publisher via GitHub CLI (`gh`) with secret-leak scanning.

---

## Running Locally & Deploying to QDay Aevum

All commands below work identically in **Windows Command Prompt (`cmd.exe`)** and **PowerShell** from the repository root.

### 1. Verify Live `tUSD8` on QDay Aevum & Run All 21 Contract Tests

```powershell
cd contracts
npm.cmd install
npm.cmd run check:tusd8
npm.cmd test
```

### 2. Run Full Local Demo + Gasless Relayer CLI Checkout

Terminal 1 (local Hardhat RPC):

```powershell
cd contracts
npx.cmd hardhat node
```

Terminal 2 (seed local demo accounts, run gasless EIP-3009 relayer checkout where buyer pays 0 gas, and start web UI):

```powershell
cd contracts
npm.cmd run demo:local
npm.cmd run agent:local
cd ..\app
npm.cmd install
npm.cmd run dev:local
```

Open `http://localhost:5174` and use the top **Local demo wallet** bar to switch between `0 Operator`, `1 Kinetik Studio (Lead 60%)`, `2 Visual Co-Author (25%)`, `3 Sound Co-Author (15%)`, `4 Buyer`, and `5 Unverified Studio`.

### 3. Deploy & Seed on QDay Aevum Testnet (Chain 44005)

1. Claim `tQDAY` + `tUSD8` from `https://faucet.qday.info/en` to two testnet wallets (Wallet 1: deployer/publisher; Wallet 2: co-author/buyer).
2. Copy `contracts/.env.example` to `contracts/.env` and fill `PRIVATE_KEY`, `COAUTHOR_A`, and `AGENT_PRIVATE_KEY` locally.
3. Deploy, seed catalog releases, run gasless relayer checkout, and build the web app:

```powershell
cd contracts
npm.cmd run deploy:aevum
npm.cmd run seed:aevum
npm.cmd run agent:aevum
cd ..\app
npm.cmd run build
```

`deploy:aevum` writes `contracts/deployments/aevum.json`, populates `app/.env.local`, and fills the contract explorer links in this `README.md`.

---

## Built During Aevum Builder Challenge #1 (Nov 16 to Dec 11, 2026)

Every line of Solidity, the 21-test Hardhat suite, live `tUSD8` EIP-3009 preflight verifier, local dev wallet signer bridge, React + `viem` web interface, gasless-relay CLI buyer, and documentation in this repository was designed and written from scratch specifically for **Aevum Builder Challenge #1**.

## License & Third-Party Notices

- Project license: **MIT License** ([LICENSE](./LICENSE))
- Third-party dependency notices: see [NOTICE](./NOTICE)
