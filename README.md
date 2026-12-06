# Dopa: Autonomous Agentic Markets With Cryptographic Guardrails

Dopa is a multiplayer agentic market desk built for ETHGlobal Agentic Markets on the canonical `experiments/zen-poc` (`@agenteschat/ui`, Bun, Hono, PGlite) architecture. Market agents resolve execution limits from ENS (`*.dopa.eth`), route swaps through `DopaRiskGuardHook.sol`, settle native Bitcoin telemetry over HTTP `402` via Tachi SatVM, and anchor treasury state to Hedera Consensus Service alongside NIST FIPS 204 `ML-DSA-65` receipts.

## 1. Stacked ETHGlobal Tracks

| Track | Pool | Integration in Dopa | Primary Files |
| :--- | :--- | :--- | :--- |
| Hedera Continuity & Self-Sustaining Agents | $15,000 | HTS fee vs compute treasury, HCS topic `0.0.5842109`, and live margin ledger | `apps/server/src/zen/dopa-markets.ts`, `scripts/hedera-agent-kit-bridge.mjs` |
| Uniswap Foundation | $5,000 | `DopaRiskGuardHook.sol` guardrail, ENS-bounded swaps, and staged human warrants | `contracts/src/DopaRiskGuardHook.sol`, `apps/server/src/zen/dopa-markets.ts` |
| ENS | $5,000 | `ada.dopa.eth`, `theo.dopa.eth`, `lia.dopa.eth`, `astra.dopa.eth` ERC-8004 records | `apps/server/src/zen/dopa-markets.ts`, `apps/web/src/pages/DopaMarketsPage.tsx` |
| Tachi | $1,750 | Live HTTP `402 Payment Required` challenge, 250-sat settlement, HTTP `200 OK` reveal | `apps/server/src/zen/module.ts`, `apps/web/src/pages/DopaMarketsPage.tsx` |

## 2. Quick Start

```bash
bun install
bun run build
bun --env-file=.env apps/server/src/main.ts
```

1. Open `http://127.0.0.1:8790` and choose the 1-click **Harry Phan** demo login.
2. Explore the canonical `PixelSky` Workspace Home, animated agent companions, and 32x32 dithered pixel portraits.
3. Click **Markets** in the left sidebar (`/org/<orgId>/markets`) to run live Tachi HTTP `402` payments, Uniswap v4 swaps, ENS policy edits, and Hedera treasury transactions.

## 3. Verification Commands

```bash
bun run --filter '@agenteschat/web' typecheck
bun run --filter '@agenteschat/server' typecheck
bun test apps/server/src/zen/dopa-markets.test.ts
node scripts/hedera-agent-kit-bridge.mjs
```

## 4. Continuity Attribution

All `@agenteschat/ui` design primitives (`PixelSky`, `AgentAvatar`, `PersonPortrait`, `PageHeader`, `Card`, `FactStrip`, `Tabs`), `ML-DSA-65` ledger infrastructure, and workspace shell originate from `ErgoAILabs/ErgoBot` (`experiments/zen-poc`). The ETHGlobal Agentic Markets integrations (`dopa-markets.ts`, `DopaMarketsPage.tsx`, `dopa-markets.css`, `org.$orgId.markets.tsx`, `dopa-markets.test.ts`, `DopaRiskGuardHook.sol`, and `hedera-agent-kit-bridge.mjs`) were built for ETHGlobal Agentic Markets. See [docs/CONTINUITY_DISCLOSURE.md](docs/CONTINUITY_DISCLOSURE.md).
