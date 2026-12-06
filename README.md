# Dopa Markets: Autonomous AI Trading Fleet on ENSv2, Uniswap v4 & Hedera

![Dopa Markets Hero Cover](docs/submission-images/01-cover-banner-16x9.png)

If you give an AI trading bot a raw private key today, one bad swap can drain the wallet, and a human still has to top up its inference and RPC bills by hand. **Dopa Markets** gives each bot a scoped **ENSv2 subname** (`*.dopa.eth`) governed by 64-bit Enhanced Access Control bitmasks, gates every trade through a **Uniswap v4 `beforeSwap` risk hook** with single-use human warrants, and pays bot compute bills from earned swap fees on **Hedera HTS & HCS**.

## 1. Judge & Automated Reviewer Quick-Verify Index

Every endpoint below runs live on Railway production right now with zero wallet setup required to inspect:

1. **Live Production Web Desk** (1-click **Harry Phan** demo sign-in): [https://dopa-markets-production.up.railway.app](https://dopa-markets-production.up.railway.app)
2. **Live `ENSIP-26` A2A Agent Card (`A2A/1.0` JSON)**: [https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/a2a](https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/a2a)
3. **Live EAC-Gated MCP Server Manifest (`MCP/2025-06` JSON)**: [https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/mcp](https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/mcp)
4. **Live Tachi BTC SatVM HTTP `402 Payment Required` Gate**: [https://dopa-markets-production.up.railway.app/api/markets/x402/signal](https://dopa-markets-production.up.railway.app/api/markets/x402/signal)
5. **Live Instance Health Check**: [https://dopa-markets-production.up.railway.app/api/health](https://dopa-markets-production.up.railway.app/api/health)

```bash
curl -sS https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/a2a | jq .
curl -sS https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/mcp | jq .
curl -i  https://dopa-markets-production.up.railway.app/api/markets/x402/signal
```

## 2. Track-by-Track Engineering Proof & Code Map

| Track | Key Mechanisms Built | Exact Verified Source Paths & Symbols |
| :--- | :--- | :--- |
| **ENS (`$5,000`)** | Hierarchical `*.dopa.eth` fleet (`ada`, `theo`, `lia`, `astra`, `evo*`), `VerifiableFactory` (`0xda70306c98e97ece36f997a21368e53298572991`) & `UserRegistryImpl` (`0x9bd8a88719068d09ecee662f36c0e3856708366a`) 64-bit EAC bitmaps, `grantRoles`/`revokeRoles` ABI calldata, `ENSIP-25` (ERC-8004 + ERC-7930), `ENSIP-26` (live A2A & self-mutating MCP manifests), `ENSIP-28` (EIP-191 `verifyMessage` consent), `ENSIP-31` (ERC-7930 multi-chain settlement rails), live Mainnet/Sepolia `UniversalResolver` (`0xeeeEEBeE14D718C2B47D9923Deab1335E144EeEe`), EIP-1193 MetaMask broadcast, and closed-loop `revokeRoles` pruning | `apps/server/src/zen/ensv2.ts` (`computeNamehash`, `encodeEacBitmap`, `buildGrantRolesCalldata`, `buildRevokeRolesCalldata`, `encodeErc7930Address`, `buildEnsip25Record`, `buildEnsip26Records`, `verifyOwnedAccountConsent`, `encodeEnsip31PaymentPreferences`, `resolveLiveEnsName`), `apps/server/src/zen/module.ts`, `apps/web/src/pages/DopaEnsPanel.tsx`, `scripts/ensv2-register-fleet.mjs` |
| **Uniswap Foundation (`$5,000`)** | `DopaRiskGuardHook.sol` binds each bot wallet to `bytes32 ensNode` (`PolicyBound`) and enforces 6 `beforeSwap` checks: bound check, pause guard, `maxSlippageBps` (`35 bps`), `maxNotionalUsdE6` (`$5,000`), anti-churn `cooldownSeconds`, and single-use SHA-256 human warrants (`$501 to $5,000` consumes `approvedWarrants[payloadHash] = false` after 0.6s Hold-to-Approve; `<= $500` fills directly; `> $5,000` reverts with `DopaNotionalExceeded`) | `contracts/src/DopaRiskGuardHook.sol` (`setAgentPolicy`, `approveWarrant`, `beforeSwap`), `apps/server/src/zen/dopa-markets.ts` (`evaluateUniswapV4Swap`), `apps/web/src/pages/DopaMarketsPage.tsx` |
| **Hedera (`$15,000`)** | Self-sustaining agent treasury on Hedera Token Service (`HTS 0.0.5842091`) where earned counterparty swap fees pay bot compute leases (`earnedFeesUsd`, `computeSpendUsd`, `netMarginUsd`, live `runwayHours`), anchoring every swap, warrant, compute debit, and ENSv2 prune event to Hedera Consensus Service (`HCS 0.0.5842109`) + Mirror Node REST verification + post-quantum `ML-DSA-65` receipt chain | `apps/server/src/zen/dopa-markets.ts` (`recordHederaTreasuryTx`, `runEnsEvolutionaryLoop`), `scripts/hedera-agent-kit-bridge.mjs` (`checkMirrorNode`) |
| **Tachi x402** | Live HTTP `402 Payment Required` challenge (`X-Payment-Required: tachi-btc-x402`), 250-sat SatVM settlement with replay protection, and HTTP `200 OK` orderflow signal unlock | `apps/server/src/zen/dopa-markets.ts` (`verifyX402SignalRequest`, `settleX402Payment`), `apps/server/src/zen/module.ts` |

## 3. Local Build & Automated Test Verification (`6/6` Suites, `175` Assertions)

```bash
bun install
bun run --filter '@agenteschat/web' build
bun test apps/server/src/zen/dopa-markets.test.ts
node scripts/hedera-agent-kit-bridge.mjs
```

`apps/server/src/zen/dopa-markets.test.ts` runs `175` assertions across `6` integration suites covering happy paths, `422` Uniswap hook reverts, `403` External Guest isolation, ENSv2 subname spawn/prune, EAC role delegation, live A2A/MCP tool filtering, and closed-loop evolutionary regeneration.

## 4. Open-Source Boilerplate Attribution

All `@agenteschat/ui` design boilerplate (`PixelSky`, `AgentSticker`, `ApprovalCard`, `WidgetCard`, `StepTrack`), auth/session scaffolding, and base storage come from the open-source AGPL-3.0 starter shell in `ErgoAILabs/ErgoBot` (`experiments/zen-poc`). Every agentic market module (`apps/server/src/zen/{ensv2.ts,dopa-markets.ts,module.ts}`, `apps/web/src/pages/{DopaEnsPanel.tsx,DopaMarketsPage.tsx}`, `contracts/src/DopaRiskGuardHook.sol`, `scripts/ensv2-register-fleet.mjs`, `scripts/hedera-agent-kit-bridge.mjs`, and `apps/server/src/zen/dopa-markets.test.ts`) was built from scratch during ETHGlobal Agentic Markets. See [docs/CONTINUITY_DISCLOSURE.md](docs/CONTINUITY_DISCLOSURE.md).
