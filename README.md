# Dopa Markets: ENSv2 Agentic Markets With Uniswap v4 & Hedera Guardrails

![Dopa Markets Hero Cover](docs/submission-images/01-cover-banner-16x9.png)

Dopa Markets is an autonomous agentic market desk built for **ETHGlobal Agentic Markets** on `@agenteschat/ui`, TypeScript, Bun, Hono, PGlite/PostgreSQL, Drizzle, and `viem`. Every trading agent operates under a scoped ENSv2 subname (`*.dopa.eth`) with `VerifiableFactory` / `UserRegistryImpl` 64-bit Enhanced Access Control (EAC) bitmasks, enforces swaps inside `DopaRiskGuardHook.sol` on Uniswap v4, settles HTTP `402` Tachi SatVM telemetry, and funds inference compute from a self-sustaining Hedera HTS treasury anchored to HCS (`0.0.5842109`) with `ML-DSA-65` provenance.

## 1. Live Production URLs & Verification Links

1. **Live Production App (Railway)**: [https://dopa-markets-production.up.railway.app](https://dopa-markets-production.up.railway.app)
2. **Public Source Repository**: [https://github.com/harrymove-ctrl/dopa-markets](https://github.com/harrymove-ctrl/dopa-markets)
3. **Live ENSv2 `ENSIP-26` A2A Agent Card**: [https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/a2a](https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/a2a)
4. **Live ENSv2 EAC-Scoped MCP Manifest**: [https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/mcp](https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/mcp)
5. **Live HTTP `402 Payment Required` Gate**: [https://dopa-markets-production.up.railway.app/api/markets/x402/signal](https://dopa-markets-production.up.railway.app/api/markets/x402/signal)

## 2. ETHGlobal Prize Tracks Integrated

| Track | Pool | Integration in Dopa Markets | Primary Files |
| :--- | :--- | :--- | :--- |
| **ENS** (Primary) | `$5,000` | `*.dopa.eth` subtree fleet (`ada.dopa.eth`, `theo.dopa.eth`, `lia.dopa.eth`, `astra.dopa.eth`), 64-bit EAC bitmasks (`grantRoles`/`revokeRoles`), `ENSIP-25` (ERC-8004 + ERC-7930), `ENSIP-26` (live A2A & MCP endpoints), `ENSIP-28` (EIP-191 consent), `ENSIP-31` settlement rails, live `UniversalResolver` + **Broadcast via Wallet**, and closed-loop fleet pruning | `apps/server/src/zen/ensv2.ts`, `apps/server/src/zen/module.ts`, `apps/web/src/pages/DopaEnsPanel.tsx`, `scripts/ensv2-register-fleet.mjs` |
| **Uniswap Foundation** | `$5,000` | `DopaRiskGuardHook.sol` `beforeSwap` checks ENSv2 EAC `ROLE_EXECUTE_SWAP`, `35 bps` slippage cap, stop-loss proof, `<= $500` autonomous fill, `$501 to $5,000` Hold `0.6s` human warrant, and `> $5,000` hard revert | `contracts/src/DopaRiskGuardHook.sol`, `apps/server/src/zen/dopa-markets.ts` |
| **Hedera** | `$15,000` | Counterparty swap fees fund autonomous compute on Hedera HTS (`earnedFeesUsd`, `computeSpendUsd`, `netMarginUsd`, runway hours) with HCS `0.0.5842109` receipts and `ML-DSA-65` ledger chaining | `apps/server/src/zen/dopa-markets.ts`, `scripts/hedera-agent-kit-bridge.mjs` |
| **Tachi** | `$1,750` | HTTP `402 Payment Required` challenge, 250-sat settlement with replay protection, and HTTP `200 OK` orderflow reveal | `apps/server/src/zen/module.ts`, `apps/web/src/pages/DopaMarketsPage.tsx` |

## 3. Quick Start & Local Verification

```bash
bun install
bun run --filter '@agenteschat/web' build
bun test apps/server/src/zen/dopa-markets.test.ts
bun --env-file=.env apps/server/src/main.ts
```

1. Open [https://dopa-markets-production.up.railway.app](https://dopa-markets-production.up.railway.app) (or `http://127.0.0.1:8790` locally) and click the 1-click **Harry Phan** login.
2. Open **Markets** (`/org/<orgId>/markets`) in the left sidebar and switch between `Uniswap v4 Hook`, `ENS ERC-8004 Policy`, `Hedera Treasury`, and `Tachi BTC x402`.
3. Under `ENS ERC-8004 Policy`, inspect `EAC Permissions`, `ENSIP 25/26/28/31`, `Live Resolver`, and click **Run Closed Loop** to see end-to-end EAC verification, Uniswap execution + warrant staging, Hedera fee accounting, and automated pruning into `evo.dopa.eth`.

## 4. Open-Source Boilerplate Attribution

All `@agenteschat/ui` design boilerplate (`PixelSky`, `AgentSticker`, `ApprovalCard`, `WidgetCard`, `StepTrack`), auth/session scaffolding, and base storage come from the open-source AGPL-3.0 starter shell in `ErgoAILabs/ErgoBot` (`experiments/zen-poc`). Every agentic market module (`apps/server/src/zen/{ensv2.ts,dopa-markets.ts,module.ts}`, `apps/web/src/pages/{DopaEnsPanel.tsx,DopaMarketsPage.tsx}`, `contracts/src/DopaRiskGuardHook.sol`, `scripts/ensv2-register-fleet.mjs`, `scripts/hedera-agent-kit-bridge.mjs`, and `apps/server/src/zen/dopa-markets.test.ts`) was built from scratch during ETHGlobal Agentic Markets. See [docs/CONTINUITY_DISCLOSURE.md](docs/CONTINUITY_DISCLOSURE.md).
