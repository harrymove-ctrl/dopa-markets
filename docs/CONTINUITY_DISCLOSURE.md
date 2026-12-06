# Open-Source Boilerplate & ETHGlobal Original Build Disclosure

Dopa Markets uses the open-source AGPL-3.0 `agentes.chat` (`@agenteschat/ui`, Bun/Hono, Drizzle/PGlite) starter boilerplate for UI tokens, layout primitives, and workspace authentication while building the complete ENSv2 identity, Uniswap v4 hook, Hedera compute treasury, and Tachi x402 system from scratch during ETHGlobal Agentic Markets.

## 1. Open-Source Boilerplate Used

| Component | Boilerplate Scope | Notes |
| :--- | :--- | :--- |
| UI Token & Primitives Kit | `packages/ui/src/{styles/tokens.css,styles/widgets.css,sky/math.ts,agent/engine.js,components/PixelSky.tsx,components/ApprovalCard.tsx,components/StepTrack.tsx}` | Paper design tokens (`#fbfbfa`, `#f3f3f0`), Bayer 4x4 `PixelSky`, cut-corner `AgentSticker`, `WidgetCard` sparklines, and `Hold 0.6s` `ApprovalCard` |
| Monorepo Web/API Starter | `apps/server/src/{app.ts,start.ts,routes/}`, `apps/web/src/routes/`, `packages/db/`, `packages/config/` | Hono server bootstrap, Better Auth session cookies, PGlite/Postgres Drizzle setup, and responsive workspace layout |
| Post-Quantum Signing Utility | `@noble/post-quantum` `ML-DSA-65` receipt signer wrapper inside `apps/server/src/zen/` | Standard FIPS 204 signing helper invoked by market execution receipts |

## 2. Original Modules Built from Scratch for ETHGlobal Agentic Markets

| Module | Original Work Built | Prize Track Coverage |
| :--- | :--- | :--- |
| `apps/server/src/zen/ensv2.ts` | ENS `namehash`, live Ethereum Sepolia & Mainnet `UniversalResolver` queries, `VerifiableFactory` & `UserRegistryImpl` 64-bit EAC bitmasks (`grantRoles` / `revokeRoles` calldata), ERC-7930 encoding (`ENSIP-25` & `ENSIP-31`), and EIP-191 `verifyMessage` consent checks (`ENSIP-28`) | ENS (`$5,000` Primary Track) |
| `apps/server/src/zen/dopa-markets.ts` & `apps/server/src/zen/module.ts` | Closed-loop evolutionary execution (`runEnsEvolutionaryLoop`), 3-tier Uniswap v4 firewall, HTTP `402` Tachi SatVM challenge/settlement, Hedera HTS/HCS treasury ledger, and public `/api/markets/ens/agent/:ensName/{a2a,mcp}` endpoints (`ENSIP-26`) | ENS, Uniswap, Hedera, Tachi |
| `apps/web/src/pages/DopaEnsPanel.tsx` & `apps/web/src/pages/DopaMarketsPage.tsx` | Interactive 4-track Market Desk (`/org/:orgId/markets`) with `Fleet & Policy`, `EAC Permissions`, `ENSIP 25/26/28/31`, and `Live Resolver` + EIP-1193 **Broadcast via Wallet** | Frontend & Demo |
| `contracts/src/DopaRiskGuardHook.sol` | Solidity `^0.8.26` Uniswap v4 `beforeSwap` hook enforcing ENSv2 EAC `ROLE_EXECUTE_SWAP`, slippage ceiling, stop-loss proof, and `$500` autonomous cap | Uniswap Foundation |
| `scripts/ensv2-register-fleet.mjs` & `scripts/hedera-agent-kit-bridge.mjs` | Live Sepolia/Mainnet ENSv2 fleet registration CLI and Hedera Testnet Mirror Node REST verification script | ENS & Hedera |
| `apps/server/src/zen/dopa-markets.test.ts` | Integration test suite (`6/6` tests, `175` assertions) covering allow paths, `422` hook reverts, `403` External Guest isolation, ENSv2 spawn/prune, and closed-loop evolution | Quality Verification |
