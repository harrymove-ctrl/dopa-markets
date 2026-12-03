# Dopa: Autonomous Agentic Markets With Cryptographic Guardrails

Dopa is a multiplayer agentic market desk built for ETHGlobal Agentic Markets on the `ErgoAILabs/ErgoBot` continuity foundation. Autonomous market agents resolve policies from ENS (`*.dopa.eth`), route liquidity through a Uniswap v4 `beforeSwap` risk-guard hook (`DopaRiskGuardHook.sol`), settle native Bitcoin intelligence over HTTP `402` via Tachi SatVM, and pay their own compute bills from earned counterparty fees anchored to Hedera Consensus Service (`0.0.5142804`).

## 1. Stacked ETHGlobal Tracks

| Track | Pool | Integration in Dopa | Primary Files |
| :--- | :--- | :--- | :--- |
| Hedera Continuity & Self-Sustaining Agents | $15,000 | HTS USDC fee vs compute treasury + HCS topic `0.0.5142804` audit trail + Mirror Node bridge | `crates/dopa-ledger/src/markets.rs`, `scripts/hedera-agent-kit-bridge.mjs` |
| Uniswap Foundation | $5,000 | `DopaRiskGuardHook.sol` `beforeSwap` guardrail + live quote, auto-exec, and `0.6s` warrant staging | `contracts/src/DopaRiskGuardHook.sol`, `crates/dopa-domain/src/risk_firewall.rs` |
| ENS | $5,000 | `ada.dopa.eth`, `theo.dopa.eth`, `lia.dopa.eth`, `astra.dopa.eth` policy text records + live editor | `crates/dopa-domain/src/markets.rs`, `services/dopa-api/src/market_routes.rs` |
| Tachi | $1,750 | Real HTTP `402 Payment Required` gate -> 250-sat SatVM settlement -> HTTP `200 OK` unlock | `services/dopa-api/src/market_routes.rs`, `apps/web/src/components/workspace/MarketsSection.tsx` |

## 2. Quick Start

```bash
bun install
bun --cwd apps/web build
cargo run -p dopa-api
```

1. Open `http://127.0.0.1:8790` for the landing showcase (`/`).
2. Open `http://127.0.0.1:8790/workspace?view=markets` for the live Agentic Markets Desk (Tachi HTTP `402` flow, Uniswap v4 risk firewall, ENS policy editor, and Hedera treasury).
3. Open `http://127.0.0.1:8790/workspace?view=approvals` to test `Hold 0.6s to Approve` SHA-256 warrants.
4. Open `http://127.0.0.1:8790/deck` for the 8-slide interactive pitch deck with `Print / PDF` export.

## 3. Verification Commands

```bash
bun --cwd apps/web typecheck
bun --cwd apps/web build
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
node tests/browser-qa.mjs
node scripts/hedera-agent-kit-bridge.mjs
```

## 4. Continuity Attribution

Pre-existing UI primitives, monochrome design tokens, scroll choreography, and the NIST FIPS 204 `ML-DSA-65` hash chain originate from `ErgoAILabs/ErgoBot`. All Agentic Markets modules (`dopa-domain::risk_firewall`, `dopa-domain::markets`, `dopa-ledger::markets`, `dopa-api::market_routes`, `DopaRiskGuardHook.sol`, `MarketsSection.tsx`, `DeckView.tsx`, and `hedera-agent-kit-bridge.mjs`) were built for ETHGlobal Agentic Markets. See [docs/CONTINUITY_DISCLOSURE.md](docs/CONTINUITY_DISCLOSURE.md).
