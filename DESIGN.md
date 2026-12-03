# Dopa Design System (`DESIGN.md`)

Single visual authority across `/`, `/workspace`, `/workspace?view=markets`, `/updates`, `/deck`, and `DocsDrawer`. All surfaces inherit `apps/web/src/styles/tokens.css`.

## 1. Typography & Editorial Voice

1. **Sans Stack (`--font-sans`)**: `"Source Sans 3 Variable", "Source Sans 3", "Segoe UI", system-ui, -apple-system, sans-serif`.
2. **Mono Stack (`--font-mono`)**: `"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, Menlo, monospace` with `font-variant-numeric: tabular-nums` on prices, notional USD, slippage bps, HCS sequences, and receipt hashes.
3. **Editorial Headings**: Regular weight (`400`), tight negative tracking (`-0.035em` to `-0.045em`), calm sentence case, and zero rainbow gradients.

## 2. Canonical Monochrome + Botanical Sage Palette

| Token | Dark (`:root`) | Light (`:root[data-theme="light"]`) | Surface Usage |
| :--- | :--- | :--- | :--- |
| `--bg` | `#0b0b0c` | `#ffffff` | Page canvas and inner workspace pane |
| `--surface` | `#171718` | `#eeefec` | Bento wells, pitch deck stage, and sidebar rail |
| `--surface-raised` | `#202021` | `#ffffff` | Elevated cards and active navigation pills |
| `--surface-inset` | `#111112` | `#f5f5f2` | Inputs, KPI wells, and quote previews |
| `--text` / `--muted` | `#f3f3f1` / `#a9a9a6` | `#1a1a1a` / `#5a5a56` | Primary and secondary copy (`>= 4.5:1` contrast) |
| `--mint` / `--mint-soft` | `#b8cdbb` / `#b8cdbb1f` | `#4e6b55` / `#4e6b5518` | Verified receipts, `Self-Sustaining`, and `AUTO_ALLOW` states |
| `--ergo-accent` | `#5aa8ff` | `#0063d1` | Reserved strictly for `Hold 0.6s to Approve`, hero primary launch CTA, active deck dot, and focus rings |

## 3. Component & Layout Laws

1. **One Visual Anchor Per Screen**: Never add competing blue buttons or rainbow SaaS gradients on cards.
2. **Above-the-Fold Market Rail**: Keep all 5 market rooms (`#market-desk`, `#uniswap-v4`, `#btc-x402`, `#hedera-treasury`, `#lp-shared`) and all 4 agent sessions visible above the fold at `1280x800`.
3. **Cross-Route Parity**: Verify `/`, `/workspace`, `/workspace?view=markets`, `/updates`, and `/deck` in Light and Dark themes across `1440x900` and `390x844` via `node tests/browser-qa.mjs`.
