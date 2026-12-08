# DoraHacks BUIDL Submission Copy (Aevum Builder Challenge #1)

Paste these fields into `https://dorahacks.io/hackathon/qday/detail` after deploying contracts to Aevum Testnet, publishing GitHub, deploying Vercel, and uploading your 2-minute demo video.

---

## Project Name

```text
SplitPress
```

## Short Description (247 characters, limit 280)

```text
SplitPress lets indie studios sell ERC-1155 software and dataset licenses in tUSD8 on QDay Aevum with EIP-3009 checkout (zero ERC-20 approve, gasless relay ready), transfer-locked burn-to-refund buyer trials, and zero-dust multi-party revenue splits.
```

## Suggested Tracks to Select

- Digital Ownership
- Decentralized Payments
- Safety, Trust & Controls
- Agent-Ready Commerce (Scoped Policy Checkout)

---

## Detailed BUIDL Description (Ready to Paste)

```markdown
## What SplitPress Solves

Indie software developers, dataset authors, and audio/shader teams struggle to sell digital releases on-chain without centralized marketplaces taking high fees or exposing users to refund fraud:

1. **Refundable NFT Double-Spend Gap:** Standard ERC-1155 licenses can be transferred immediately after purchase, making atomic buyer refunds unsafe.
2. **Off-Chain Co-Author Payout Friction:** Teams splitting royalties across 2 to 8 contributors usually collect into a single wallet and divide funds manually.
3. **ERC-20 Approval Friction for Humans and Scripted Agents:** Classic 2-transaction approve + buy checkouts slow conversion and leave lingering token allowances exposed.

## Solution & Architecture

SplitPress turns QDay Aevum `tUSD8` (`0x456569838f1d43009A91ebA4263147Afd7233483`) into programmable licensing infrastructure:

- **EIP-3009 Checkout Without ERC-20 Approve (`buyWithAuthorization`):** Calls the universal FiatTokenV2 `(v, r, s)` overload of `receiveWithAuthorization`, verified directly against live Aevum `tUSD8` via our committed preflight check (`contracts/scripts/check-tusd8.js` + `contracts/deployments/tusd8-preflight.json`). The bound nonce commits to `(chainId, SplitPress, skuId, buyer, price, riskConsent, clientSalt)`, leaving zero dangling ERC-20 allowance and enabling third-party gasless relays.
- **Transfer-Locked Trial & Burn-to-Refund (`refundTrial`):** During the creator-defined trial window (0 to 14 days), ERC-1155 transfers (`safeTransferFrom` and `safeBatchTransferFrom`) revert on-chain. Unsatisfied buyers burn their keycard for an instant 100% `tUSD8` refund.
- **Zero-Dust Collaborator Pull Splits (`settlePurchase` + `claimEarnings`):** Once the buyer seals early or the trial window expires, proceeds allocate across 1 to 8 wallets totaling `10,000 bps` (with integer remainder routed to lead `#0`). Any user can settle expired trials; co-authors withdraw `tUSD8` anytime.
- **Agent-Ready Scoped Policy Checkout & Gasless Relay (`scripts/agent-buy.js`):** Deterministic CLI policy runner enforces budget caps and verified-studio rules, signs EIP-3009 off-chain from the buyer wallet, submits via a separate relayer wallet so the buyer pays zero gas, and verifies on-chain ERC-1155 ownership.
- **Self-Contained On-Chain Keycards (`uri()`):** Returns Base64-encoded SVG keycard art directly from the contract, protected by strict character validation (`_assertSafeText`) against JSON/SVG injection.

## Technical Quality & QDay Aevum Integration

- **Shanghai EVM Compatibility:** Compiled with `evmVersion: "shanghai"` (`Solidity 0.8.28`, `viaIR: true`) and `@openzeppelin/contracts@5.0.2`. Automated bytecode guard confirms zero Cancun `MCOPY` (`0x5e`) instructions in both creation and runtime bytecode.
- **RPC-Safe Reads:** All catalog, purchase, split, and balance views sit in deterministic contract getters; event log scanning filters indexed `skuId` in `<= 900`-block chunks with pagination for older blocks.
- **Frontend Stack:** Vite + React 19 + TypeScript + Tailwind CSS 4 + `viem` with local browser SHA-256 file hashing, on-chain `DOMAIN_SEPARATOR` pre-check before signing, and live QDay Aevum wallet switching (`chainId: 44005`).

## Safety, Trust & Controls

- **Rename-Revoked Studio Verification (`StudioRegistry.sol`):** Changing a verified studio name automatically clears `verified = false` to block impersonation bait-and-switches.
- **Explicit Unverified Studio Consent:** Unverified studios cannot be purchased silently (`UnverifiedStudioRiskNotAccepted`).
- **Pause-Safe User Exit:** Owner `pause()` stops new listings and checkouts while leaving `refundTrial()`, `settlePurchase()`, and `claimEarnings()` live so user funds are never frozen.
- **Live Price Safety Cap & Non-Custodial Owner:** Lowering `maxReleasePrice` immediately protects existing listings (`_validateBuy`); `renounceOwnership()` is disabled; `rescueExcess()` can only sweep stray tokens above `totalTrialReserve + totalClaimable`.
- **Honest Delivery Scope:** Off-chain download servers gate artifact delivery by checking `hasActiveLicense(wallet, skuId)`; for un-gated static downloads, publishers can set `trialWindow = 0`.

## Verification & Links

- **Hardhat Test Suite:** 21 passing tests covering creation+runtime Shanghai opcode guard, live `tUSD8` preflight, EIP-3009 relay & tamper defense, metadata injection rejection, `ReentrantBuyer` ERC-1155 callback defense, A/B transfer+refund safety, pause-safe exits, excess rescue, and full-lifecycle balance invariants.
- **StudioRegistry:** [`0x6F601dc4Ae10f29475856ceEb8aA0873dFe1ac29`](https://explorer-test.qday.info/address/0x6F601dc4Ae10f29475856ceEb8aA0873dFe1ac29)
- **SplitPress:** [`0xE59c6513cdaaE3EFE87376769B6E8D854fFFFEF2`](https://explorer-test.qday.info/address/0xE59c6513cdaaE3EFE87376769B6E8D854fFFFEF2)
- **GitHub Repository:** https://github.com/xhanny6969/splitpress-aevum
- **Live Demo App:** https://xhanny6969.github.io/splitpress-aevum/
- **2-Minute Demo Video:** https://github.com/xhanny6969/splitpress-aevum/releases/download/v1.0.0/splitpress-demo.mp4
```
