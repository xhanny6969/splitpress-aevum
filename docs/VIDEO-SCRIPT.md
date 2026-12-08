# SplitPress 2-Minute Demo Video Script

Target length: **115 to 120 seconds** (1080p screen recording, clear microphone audio).
Show the live working product within the first 25 seconds. Keep transitions crisp.

---

## 0:00 to 0:20 | Hook & Catalog Overview

- **On Screen:** Open `#/` (`Catalog`) on the live Vercel deployment (QDay Aevum Testnet, Chain 44005). Highlight `SplitMeter` bars on `SKU-0001` (`75% / 25%` or `65% / 20% / 15%` across real studio wallets).
- **Narration:**
  "Indie software and dataset creators face three problems selling on-chain: refundable NFTs are vulnerable to transfer-before-refund fraud, co-authors still split revenue manually, and ERC-20 checkouts require persistent approvals. This is **SplitPress** on QDay Aevum, built natively around `tUSD8`."

## 0:20 to 0:50 | EIP-3009 Checkout (Zero Approve) & Studio Risk Gate

- **On Screen:**
  1. Show `SKU-0001` (`#/release/1`, `VERIFIED STUDIO`). Note that the artifact download link is hidden until minted.
  2. On the right panel (`EIP-3009 (No Approve)`), click **"Sign EIP-3009 & mint"** and confirm the typed-data signature + mint tx in MetaMask/Rabby. Show receipt link, `YOU HOLD 1 LICENSE`, and the unlocked artifact URI.
- **Narration:**
  "SplitPress verifies QDay Aevum `tUSD8`'s live EIP-712 domain separator and calls the universal `(v, r, s)` EIP-3009 `receiveWithAuthorization` entry point. One authorization mints the ERC-1155 license in one transaction with zero ERC-20 approve and zero lingering allowance."

## 0:50 to 1:20 | Transfer-Locked Keycard & Burn-to-Refund vs Sealing

- **On Screen:**
  1. Navigate to **My licenses** (`#/licenses`). Point to the die-cut ERC-1155 keycard marked `IN TRIAL (LOCKED)` and `SEAL FIRST TO TRANSFER`.
  2. Demonstrate **"Return & refund 100% tUSD8"** on a trial purchase (burning the keycard and returning 100% `tUSD8`), OR click **"Seal license & release splits"** on `SKU-0001` turning the card `SEALED & TRANSFERABLE`, then show **"Transfer sealed license"**.
- **Narration:**
  "During the trial window, the ERC-1155 license stays transfer-locked at the token hook layer so a buyer cannot transfer it and still claim a refund. Refunding burns the token and returns 100% `tUSD8` atomically, even if the contract is paused. Sealing unlocks ERC-1155 transfers and credits collaborator splits."

## 1:20 to 1:45 | Co-Author Pull Claim & Gasless Relayer Agent CLI

- **On Screen:**
  1. Open **Studio & earnings** (`#/desk`) connected as `COAUTHOR_A`. Show accrued `tUSD8` and click **"Claim tUSD8"** -> tx confirmed.
  2. Switch briefly to terminal running `npm.cmd run agent:aevum` (or `agent:local`) showing `[Agent Policy Check]` -> `Buyer (signer)` vs `Relayer (gas)` -> `[Verified] ERC-1155 active license=true`.
  3. Back on Catalog (`#/`), paste the agent buyer's address into **"Verify an ERC-1155 license"** to display `ACTIVE LICENSE` and the on-chain Base64 SVG keycard.
- **Narration:**
  "Co-authors withdraw their exact basis-point shares independently via pull payments with zero rounding dust. And using scoped EIP-3009 signatures, our CLI agent script enforces spend caps and studio verification locally while a separate relayer pays gas, minting the license gaslessly to the buyer wallet."

## 1:45 to 2:00 | QDay Aevum Explorer Proof & Close

- **On Screen:** Click a `Tx 0x...` link to open QDay Aevum Explorer (`explorer-test.qday.info`), then return to SplitPress Catalog.
- **Narration:**
  "Everything settles on QDay Aevum Shanghai EVM in `tUSD8`, backed by 21 passing Hardhat tests, live `tUSD8` preflight proof, and MIT-licensed open-source code. Thanks for watching SplitPress."
