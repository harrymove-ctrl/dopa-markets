# ETHGlobal Continuity Track Disclosure

Dopa is submitted under the ETHGlobal Agentic Markets Continuity Track, extending the open-source `ErgoAILabs/ErgoBot` multiplayer workspace and `ML-DSA-65` ledger.

## 1. Pre-Existing Base (`ErgoAILabs/ErgoBot`)

| Component | Reuse Scope | Notes |
| :--- | :--- | :--- |
| Visual Tokens & Motion | `apps/web/src/styles/{tokens,app,workspace,updates}.css`, `ergoMotion.ts`, `ErgoMascot.tsx`, `ErgoScrollTraveler.tsx`, `ErgoTelemetryDial.tsx` | Preserved monochrome + botanical sage tokens, FLIP header morph, scroll flight, and `0.6s` Hold-to-Approve gesture |
| Workspace Shell & RBAC | `WorkspaceView.tsx`, `ChannelSection.tsx`, `ApprovalsSection.tsx`, `DocsDrawer.tsx`, `TeamSection.tsx`, `AiStaffSection.tsx` | Kept room visibility isolation and persona switcher intact |
| Post-Quantum Ledger | `crates/dopa-crypto/src/lib.rs`, core `crates/dopa-ledger/src/{lib,staff}.rs` | Retained NIST FIPS 204 `ML-DSA-65` deterministic signing and TOCTOU hash verification |

## 2. New Work Built for ETHGlobal Agentic Markets

| Module | Purpose | Track Coverage |
| :--- | :--- | :--- |
| `crates/dopa-domain/src/risk_firewall.rs` | Deterministic fail-closed pre-trade firewall (`ENS_POLICY_UNBOUND`, `SLIPPAGE_BREACH`, `DRAWDOWN_LOCK`, `MISSING_STOP_LOSS`, `COOLDOWN_ACTIVE`, `REQUIRE_HUMAN_HOLD`, `AUTO_ALLOW`) | ENS, Uniswap, Core Security |
| `crates/dopa-domain/src/markets.rs` & `crates/dopa-ledger/src/markets.rs` | Persistent state and handlers for ENS policy updates, Uniswap v4 quotes/staging, Tachi HTTP `402` challenge/settlement with replay guard, and Hedera HTS/HCS treasury accounting | Hedera, Uniswap, ENS, Tachi |
| `services/dopa-api/src/market_routes.rs` | 9 REST endpoints including real HTTP `402 Payment Required` with `X-PAYMENT-REQUIRED` header on `/api/markets/x402/signal` | All 4 Sponsor Tracks |
| `contracts/src/DopaRiskGuardHook.sol` | Solidity `^0.8.26` Uniswap v4 `beforeSwap` guardrail hook mirroring Rust ENS and warrant invariants | Uniswap Foundation |
| `scripts/hedera-agent-kit-bridge.mjs` | Hedera Testnet Mirror Node REST and HCS topic verification script | Hedera |
| `apps/web/src/components/workspace/MarketsSection.tsx` & `DeckView.tsx` | Interactive 4-protocol Agentic Markets Desk (`/workspace?view=markets`) and 8-slide pitch deck (`/deck`) | Frontend & Demo |
