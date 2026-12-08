# SplitPress Design Direction

## Design Read & Dials

- **Product:** Independent software, AI dataset, and studio release counter on QDay Aevum (`tUSD8`): atomic ERC-1155 license minting, collaborator revenue splits, EIP-3009 1-signature checkout, and burn-to-refund buyer trials.
- **Audience:** Indie engineers, co-author studios, autonomous AI agents, and hackathon judges inspecting real stablecoin settlement.
- **References (mood, never copied):** Panic Inc. (`play.date` catalog spec plates), Teenage Engineering technical data sheets, and Stripe Press archival bookplates.
- **Dials:** `ENERGY 2 / RHYTHM 3 / MOTION 1`

## Identity & Repeated Motifs

1. **Proportional Collaborator Split Bar (`SplitMeter`):** Every release renders an exact segmented bar scaled to on-chain basis points (`60% · 25% · 15%`), making multi-party revenue distribution legible at a glance before a buyer pays.
2. **Die-Cut ERC-1155 License Keycard:** Purchased licenses render as serialised punch-card plates (`SKU-0001 // LICENSE`) with live trial countdowns, SHA-256 checksums, and transfer-lock indicators (`LOCKED IN TRIAL` vs `SEALED & TRANSFERABLE`).

## Palette (3 Core + 1 Accent, Light Archival Theme)

| Token | Hex | Contrast & Purpose (R-25, R-29, R-31) |
|---|---|---|
| `canvas` | `#F3F0E6` | Warm archival card stock background; avoids sterile white while keeping technical clarity |
| `plate` | `#FCFBF7` | Spec-sheet surface for release cards and keycards |
| `carbon` | `#141517` | Primary text, structural hairlines, and secondary actions (`16.02:1` on `canvas`, `17.65:1` on `plate`) |
| `graphite` | `#4A4E54` | Secondary labels and hints (`7.34:1` on `canvas`, `8.08:1` on `plate`) |
| `hairline` | `#D2CBB8` | Ruled table dividers, structural borders, and secondary text on dark carbon strips (`11.29:1` on `carbon`) |
| `forest` | `#145A36` on `#E1F2E8` | Verified studio badge and sealed/settled status (`7.10:1`) |
| `amber` | `#734800` on `#FAECD2` | Active refundable trial window and unverified studio caution (`6.77:1`) |
| `signal` (1 accent) | `#C23B12` | International signal vermilion (`5.16:1` with `#FCFBF7` text; `#8A1C07` on `#FBE5DD` wash at `7.71:1` for error alerts): reserved strictly for the primary checkout CTA, active route underline, and refund/danger alerts |

**Why light-only (R-21):** Archival spec sheets and physical software box plates belong on warm card stock; dark mode would break the print-catalog identity, and users inspect financial split tables and hexadecimal hashes better on high-contrast light stock.

## Decision Log (R-31 One-Line Reasons)

- **Typography (`Newsreader` + `IBM Plex Sans` + `IBM Plex Mono`):** Editorial serif titles give studio releases publishing weight, Plex Sans keeps dense forms clean, and tabular Plex Mono aligns `tUSD8` amounts, basis points, and `0x` addresses character-for-character (R-06).
- **Layout & Rhythm (`RHYTHM 3`):** Sections alternate between an asymmetric two-column catalog hero with an interactive on-chain license verifier, a dense spec-sheet release grid, a full-bleed dark-carbon protocol lifecycle strip, and tabular collaborator ledgers (R-05).
- **Border Radius (`2px` plates, `3px` controls):** Sharp technical corners match die-cut hardware/software spec cards; zero pill shapes are used (R-11).
- **Shadow (keycard only):** Only the ERC-1155 License Keycard carries a tight contact shadow to lift the owned token off the spec sheet; all other panels use crisp `1px`/`2px` carbon rules (R-12).
- **Badges (`Tag`):** Monospace rectangular status tags mark real on-chain states (`VERIFIED STUDIO`, `IN TRIAL`, `SEALED`, `REFUNDED`, `EIP-3009`); uppercase is used strictly on compact mechanical tags to mimic stamped serial labels (R-06, R-09).
- **Motion (`MOTION 1`):** Crisp hover/active color shifts plus a 160ms keycard reveal on mint, disabled automatically under `prefers-reduced-motion: reduce` (R-19, R-39).
