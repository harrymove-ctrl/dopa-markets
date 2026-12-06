# ETHGlobal Continuity Track Disclosure

Dopa Markets extends the open-source `ErgoAILabs/ErgoBot` (`experiments/zen-poc`) multiplayer agentic workspace, `ML-DSA-65` provenance ledger, and `@agenteschat/ui` design system for ETHGlobal Agentic Markets.

## 1. Pre-Existing Base (`ErgoAILabs/ErgoBot` / `experiments/zen-poc`)

| Component | Reuse Scope | Notes |
| :--- | :--- | :--- |
| Visual Tokens & Motion | `packages/ui/src/{styles/tokens.css,styles/widgets.css,sky/math.ts,agent/engine.js,components/PixelSky.tsx,components/ApprovalCard.tsx,components/StepTrack.tsx}` | Preserved paper tokens (`#fbfbfa`, `#f3f3f0`), Bayer 4x4 `PixelSky`, cut-corner `AgentSticker`, borderless `WidgetCard` sparklines, and `0.6s` Hold to Approve gesture |
| Workspace Shell & RBAC | `apps/server/src/{app.ts,start.ts,routes/}`, `apps/web/src/routes/`, `packages/db/` | Kept PGlite/Postgres Drizzle schema, Better Auth session layer, room visibility isolation, and ZRoute provider bindings |
| Post-Quantum Ledger | `apps/server/src/zen/{routes.ts,staff,module.ts}` (`ML-DSA-65` via `@noble/post-quantum`) | Retained NIST FIPS 204 `ML-DSA-65` deterministic signing and hash-chain verification (`verifyZenLedger`) |

## 2. New Work Built for ETHGlobal Agentic Markets

| Module | Purpose | Track Coverage |
| :--- | :--- | :--- |
| `apps/server/src/zen/ensv2.ts` | ENS `namehash`, live Ethereum Sepolia & Mainnet `UniversalResolver` queries, `VerifiableFactory` & `UserRegistryImpl` 64-bit EAC bitmasks (`grantRoles` / `revokeRoles` calldata), ERC-7930 encoding (`ENSIP-25` & `ENSIP-31`), and EIP-191 `verifyMessage` consent checks (`ENSIP-28`) | ENS (`$5,000` Primary Track) |
| `apps/server/src/zen/dopa-markets.ts` & `apps/server/src/zen/module.ts` | Closed-loop evolutionary execution (`runEnsEvolutionaryLoop`), 3-tier Uniswap v4 firewall, HTTP `402` Tachi SatVM challenge/settlement, Hedera HTS/HCS treasury ledger, and public `/api/markets/ens/agent/:ensName/{a2a,mcp}` endpoints (`ENSIP-26`) | ENS, Uniswap, Hedera, Tachi |
| `apps/web/src/pages/DopaEnsPanel.tsx` & `apps/web/src/pages/DopaMarketsPage.tsx` | Interactive 4-track Market Desk (`/org/:orgId/markets`) with `Fleet & Policy`, `EAC Permissions`, `ENSIP 25/26/28/31`, and `Live Resolver` + EIP-1193 **Broadcast via Wallet** | Frontend & Demo |
| `contracts/src/DopaRiskGuardHook.sol` | Solidity `^0.8.26` Uniswap v4 `beforeSwap` hook mirroring ENSv2 EAC `ROLE_EXECUTE_SWAP`, slippage ceiling, stop-loss proof, and `$500` autonomous cap | Uniswap Foundation |
| `scripts/ensv2-register-fleet.mjs` & `scripts/hedera-agent-kit-bridge.mjs` | Live Sepolia/Mainnet ENSv2 fleet registration CLI and Hedera Testnet Mirror Node REST verification script | ENS & Hedera |
| `apps/server/src/zen/dopa-markets.test.ts` | Automated test suite (`6/6` tests, `175` assertions) covering allow paths, `422` hook reverts, `403` External Guest isolation, ENSv2 spawn/prune, and closed-loop evolution | Quality Verification |
