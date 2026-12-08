# SplitPress Submission Checklist (Aevum Builder Challenge #1)

Target deadline: **11 Dec 2026, 15:00 WIB** (08:00 UTC) | Internal submit target: **10 Dec 2026 morning WIB**.

## Rules & Eligibility
- [x] Official deadline verified on `dorahacks.io/hackathon/qday/detail`: **2026/12/11 15:00 (UTC+7)**.
- [x] Core codebase built from scratch cleanly inside challenge window (Nov 16 to Dec 11, 2026).
- [x] Permissive open-source license (`MIT` in `LICENSE`) + third-party attributions (`NOTICE`).
- [x] Official QDay Aevum `tUSD8` (`0x456569838f1d43009A91ebA4263147Afd7233483`, 6 decimals) verified live via `npm.cmd run check:tusd8` and committed in `contracts/deployments/tusd8-preflight.json` (`DOMAIN_SEPARATOR` exact match, `(v, r, s)` `0xef55bec6` selector confirmed).
- [x] Shanghai EVM guard verified: compiled with `evmVersion: "shanghai"` (`Solidity 0.8.28`) + `@openzeppelin/contracts@5.0.2`, automated opcode scan confirms 0 `MCOPY` (`0x5e`) instructions in both creation and runtime bytecode.

## Product, Audit & Security QA
- [x] Independent adversarial audit completed via Claude Code (`claude-opus-5-5`); all High, Medium, and confirmed Low findings remediated before first testnet deploy.
- [x] `npm.cmd test` passes **21 / 21** tests in `contracts/` (including `ReentrantBuyer` callback defense, A/B transfer+refund safety, metadata charset rejection, live `maxReleasePrice` enforcement, disabled `renounceOwnership`, `rescueExcess`, and full-lifecycle balance invariants).
- [x] `npx.cmd tsc --noEmit` and `npm.cmd run build` pass with 0 errors in `app/`.
- [x] Local end-to-end QA passed on Hardhat RPC + `dev:local` + gasless relayer `agent:local` (desktop 1280px & mobile 375px with 0 horizontal overflow and 0 console errors).
- [x] Zero secrets committed (`publish-github.mjs` skips `.env*`, `.vercel`, `HANDOFF.md`, `.npmrc`, `*.pem`, `*.key`, keystores, and blocks key/token/mnemonic leaks).

## Submission Materials
- [x] `README.md` completed (problem, architecture diagram, Safety Trust & Controls table, honest trust model & off-chain gating scope, relative commands).
- [x] `docs/VIDEO-SCRIPT.md` ready for 2-minute demo recording.
- [x] `docs/DORAHACKS-SUBMISSION.md` ready with <= 280-char tagline (247 chars) and full BUIDL copy.

## Completed Deployment & Release Steps
- [x] Claimed `tQDAY` + `tUSD8` from `https://faucet.qday.info/en` to 2 testnet wallets.
- [x] Deployed `StudioRegistry` (`0x6F601dc4Ae10f29475856ceEb8aA0873dFe1ac29`) and `SplitPress` (`0xE59c6513cdaaE3EFE87376769B6E8D854fFFFEF2`) on QDay Aevum Testnet (Chain 44005, block `5159224`).
- [x] Seeded `Kinetik Audio Lab` + `SKU #1` (`0.50 tUSD8`) + `SKU #2` (`0.25 tUSD8`) with live collaborator splits, and verified gasless EIP-3009 relay via `agent:aevum` (block `5159898`, tx `0x7ac77f7c...`, `active license=true`).
- [x] Published clean public repo `https://github.com/xhanny6969/splitpress-aevum` (`0` secrets).
- [x] Deployed live frontend to GitHub Pages: `https://xhanny6969.github.io/splitpress-aevum/`.
- [x] Produced and published 2-minute 1080p narrated demo video: `https://github.com/xhanny6969/splitpress-aevum/releases/download/v1.0.0/splitpress-demo.mp4`.

## Final Step
- [ ] Submit BUIDL on `https://dorahacks.io/hackathon/qday/detail` before **11 Dec 2026, 15:00 WIB**.
