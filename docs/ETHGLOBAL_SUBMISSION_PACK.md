# Dopa Markets: ETHGlobal Agentic Markets Submission Pack

## 1. ETHGlobal Submission Form Fields (Human Builder Voice + Full Judge Rubric Proof)

1. **Project Name:** `Dopa Markets`
2. **Short Description (`82` chars, multi-track neutral):** `Scoped onchain permissions that gate every AI agent trade and fund its own compute`
3. **Category:** `Artificial Intelligence`
4. **Emoji:** `🛡️`
5. **Live Demo URL:** `https://dopa-markets-production.up.railway.app`
6. **Public GitHub Repo:** `https://github.com/harrymove-ctrl/dopa-markets`

### Project Description (Ready to Paste)

If you hand an AI trading bot a raw wallet key today, two things break fast. One bad swap can wipe the account, and a human still has to manually top up its LLM and RPC bills every week.

Dopa Markets is a live trading desk where each AI bot gets a scoped ENSv2 subname, trades behind a deterministic Uniswap v4 risk hook, and pays its own compute bills from earned swap fees on Hedera.

1. **Scoped bot identities and live MCP mutation on ENSv2**
No bot holds a master key. Each bot runs under its own subname (`ada.dopa.eth`, `theo.dopa.eth`, `lia.dopa.eth`, `astra.dopa.eth`) controlled by a 64-bit Enhanced Access Control bitmap (`ROLE_SET_TEXT`, `ROLE_EXECUTE_SWAP`, `ROLE_PAY_X402`, `ROLE_TREASURY_SPEND`, `ROLE_REGISTRAR`) on `VerifiableFactory` and `UserRegistryImpl`. Each subname publishes live `ENSIP-26` A2A and MCP endpoints, links its `ERC-8004` agent ID in `ERC-7930` binary format (`ENSIP-25`), proves `EIP-191` wallet consent (`ENSIP-28`), and sets multi-chain settlement tokens (`ENSIP-31`). Flipping off `ROLE_EXECUTE_SWAP` strips the swap tool from the bot's live `/mcp` server manifest on the next request.

2. **Three-tier pre-trade firewall on Uniswap v4**
Every swap passes through `DopaRiskGuardHook.sol` at `beforeSwap`. The hook checks that the bot's `ensNode` is bound, unpaused, inside its `35 bps` slippage cap, and past its anti-churn cooldown. Swaps up to `$500` fill right away. Swaps from `$501` to `$5,000` revert with `DopaWarrantRequired` until a human completes a `0.6s` Hold-to-Approve gesture, which burns a single-use SHA-256 warrant onchain so it can never be replayed. Swaps above `$5,000` revert fail-closed with `DopaNotionalExceeded`.

3. **Self-funded Hedera compute and closed-loop evolution**
Counterparty fees earned on valid swaps flow into a Hedera Token Service (`HTS 0.0.5842091`) treasury that pays each bot's inference and Tachi `HTTP 402` data bills, anchoring sequential receipts to Hedera Consensus Service (`HCS 0.0.5842109`) alongside post-quantum `ML-DSA-65` signatures. In one click (`Run Closed Loop`), Dopa ranks bot PnL fitness, encodes `revokeRoles` to strip permissions from the weakest bot, and spawns a fresh `evo*.dopa.eth` replacement.

4. **Live Verification Endpoints (Running on Production Now)**
   1. Live Desk (1-click Harry Phan demo login): `https://dopa-markets-production.up.railway.app`
   2. Live ENSIP-26 A2A Agent Card: `https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/a2a`
   3. Live EAC-Filtered MCP Manifest: `https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/mcp`
   4. Live HTTP 402 SatVM Signal Gate: `https://dopa-markets-production.up.railway.app/api/markets/x402/signal`

### How It's Made (Ready to Paste)

We built Dopa Markets as a TypeScript and Solidity monorepo on Bun, Hono, PGlite/Postgres, Drizzle, React, and `viem` v2.58.8. We started from the open-source `@agenteschat` starter shell for workspace auth and base UI tokens, and wrote every ENSv2, Uniswap v4 hook, Hedera treasury, and Tachi HTTP 402 module from scratch during ETHGlobal Agentic Markets.

1. **ENSv2, 64-Bit EAC & 4 ENSIPs (`apps/server/src/zen/ensv2.ts`, `apps/web/src/pages/DopaEnsPanel.tsx`, `scripts/ensv2-register-fleet.mjs`)**: We implemented `computeNamehash`, `encodeEacBitmap` / `decodeEacBitmap`, and `buildGrantRolesCalldata` / `buildRevokeRolesCalldata` targeting Sepolia `VerifiableFactory` (`0xda70306c98e97ece36f997a21368e53298572991`) and `UserRegistryImpl` (`0x9bd8a88719068d09ecee662f36c0e3856708366a`). `encodeErc7930Address` packs chain-aware binary addresses for `ENSIP-25` (`ERC-8004` registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`) and `ENSIP-31` (`payment-preference` across Base USDC, Sepolia ETH, and Mainnet USDC). `verifyOwnedAccountConsent` verifies real `EIP-191` signatures for `ENSIP-28`, `resolveLiveEnsName` queries Ethereum Mainnet and Sepolia `UniversalResolver` (`0xeeeEEBeE14D718C2B47D9923Deab1335E144EeEe`), and `DopaEnsPanel.tsx` broadcasts calldata through MetaMask (`EIP-1193`).

2. **Real-Time EAC-to-MCP Capability Pruning (`apps/server/src/zen/module.ts`)**: Our favorite engineering detail sits in `/api/markets/ens/agent/:ensName/mcp`. Instead of serving static JSON, the MCP endpoint evaluates the bot's live 64-bit EAC bitmap on every call. Revoking `ROLE_EXECUTE_SWAP` on an underperforming bot removes `dopa_uniswap_v4_swap` from its live MCP tool list and blocks its wallet at the Uniswap hook simultaneously, with zero restarts or private-key rotation.

3. **Solidity `beforeSwap` Firewall (`contracts/src/DopaRiskGuardHook.sol`)**: `setAgentPolicy` binds each bot address to its `bytes32 ensNode`, `autoApproveUsdE6`, `maxNotionalUsdE6`, `maxSlippageBps`, and `cooldownSeconds`. Inside `beforeSwap`, oversized trades (`> autoApproveUsdE6`) require `approvedWarrants[payloadHash]` and burn that mapping entry (`false`) in the same transaction to block warrant replay, emitting `DopaSwapAllowed` with `usedHumanWarrant`.

4. **Hedera Treasury, HTTP 402 & Post-Quantum Audit (`apps/server/src/zen/dopa-markets.ts`, `scripts/hedera-agent-kit-bridge.mjs`, `apps/server/src/zen/dopa-markets.test.ts`)**: `runEnsEvolutionaryLoop` chains EAC checks, Uniswap execution and warrant staging, 250-sat `HTTP 402` Tachi SatVM signal settlement (`verifyX402SignalRequest`), Hedera `HTS` (`0.0.5842091`) margin accounting, `HCS` (`0.0.5842109`) Mirror Node verification, and `NIST FIPS 204 ML-DSA-65` receipt hashing. Everything is verified by `6/6` passing integration suites with `175` assertions (covering happy paths, `422` hook reverts, and `403` External Guest isolation).

## 2. Upgraded Track & Prizes Prompts (High-Score Rubric Density)

1. **ENS (`$5,000` Primary Track)**
   Dopa makes ENSv2 the live permission and discovery backbone for trading bots (`ada.dopa.eth`, `theo.dopa.eth`, `lia.dopa.eth`, `astra.dopa.eth`, `evo*.dopa.eth`). In `ensv2.ts`, we implement 64-bit EAC bitmaps and `grantRoles`/`revokeRoles` calldata for `VerifiableFactory` (`0xda70306c98e97ece36f997a21368e53298572991`) and `UserRegistryImpl` (`0x9bd8a88719068d09ecee662f36c0e3856708366a`), `ENSIP-25` (`ERC-8004` + `ERC-7930` binary encoding), `ENSIP-26` (live `A2A/1.0` and `MCP/2025-06` endpoints at `https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/a2a` and `/mcp` whose MCP tool list mutates in real time when EAC bits change), `ENSIP-28` (`EIP-191` signature verification), `ENSIP-31` (`ERC-7930` multi-chain payment preferences), live Mainnet/Sepolia `UniversalResolver` RPC reads, `EIP-1193` MetaMask calldata broadcast, and 1-click evolutionary pruning via `revokeRoles`.
   `https://github.com/harrymove-ctrl/dopa-markets/blob/main/apps/server/src/zen/ensv2.ts`

2. **Hedera (`$15,000`)**
   Dopa closes the self-sustaining agent economy loop on Hedera: counterparty fees earned from bounded swaps credit a Hedera Token Service (`HTS 0.0.5842091`) treasury (`recordHederaTreasuryTx` in `dopa-markets.ts`) that pays LLM inference and RPC compute bills while tracking live `netMarginUsd` and `runwayHours` (`3,500h+`). Every swap fill, human warrant, compute debit, and ENSv2 evolutionary prune anchors a sequential receipt to Hedera Consensus Service (`HCS 0.0.5842109`), verified against the Hedera Testnet Mirror Node REST API in `scripts/hedera-agent-kit-bridge.mjs` and chained with `ML-DSA-65` signatures.
   `https://github.com/harrymove-ctrl/dopa-markets/blob/main/scripts/hedera-agent-kit-bridge.mjs`

3. **Uniswap Foundation (`$5,000`)**
   `contracts/src/DopaRiskGuardHook.sol` binds each bot wallet to its `bytes32 ensNode` (`setAgentPolicy`) and enforces 6 deterministic `beforeSwap` guardrails (`DopaPolicyUnbound`, `DopaAgentPaused`, `DopaSlippageExceeded` at `35 bps`, `DopaNotionalExceeded` above `$5,000`, `DopaCooldownActive`, and `DopaWarrantRequired`). Swaps up to `$500` execute directly; swaps from `$501` to `$5,000` pause for a `0.6s` human Hold-to-Approve gesture and burn a single-use SHA-256 warrant (`approvedWarrants[payloadHash] = false`) inside `beforeSwap` so warrants cannot be replayed, tested across `175` assertions in `dopa-markets.test.ts`.
   `https://github.com/harrymove-ctrl/dopa-markets/blob/main/contracts/src/DopaRiskGuardHook.sol`

## 3. Future Plans (Tab 6)

Next we will deploy our `*.dopa.eth` subregistry contracts onto ENSv2 Namechain L2 so fleet pruning and spawning cost fractions of a cent, connect `DopaRiskGuardHook.sol` to live Uniswap v4 pools on Base and Unichain, wire Hedera HCS receipt streams into onchain bot PnL leaderboards, and let users subscribe to verified `.dopa.eth` bots with hard EAC spending caps.

## 4. Demo Video & Assets (`2m16s`, 1080p 30fps, `v4`)

1. **Full 1080p 30fps Video (`36M`)**: [dopa-markets-ethglobal-demo-30fps-v4.mp4](file:///Volumes/Dev/dopa/docs/video/dopa-markets-ethglobal-demo-30fps-v4.mp4)
2. **Fast Share Video (`17M`)**: [dopa-markets-ethglobal-demo-30fps-v4-share.mp4](file:///Volumes/Dev/dopa/docs/video/dopa-markets-ethglobal-demo-30fps-v4-share.mp4)
