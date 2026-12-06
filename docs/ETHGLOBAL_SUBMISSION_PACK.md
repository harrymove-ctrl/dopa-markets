# Dopa Markets: ETHGlobal Agentic Markets Submission Pack

## 1. ETHGlobal Submission Form Fields (Ready to Paste)

1. **Project Name:** Dopa Markets
2. **Tagline (`78` chars):** `ENSv2 identity and EAC permissions gating Uniswap v4 agents and Hedera treasury`
3. **One-Sentence Summary (`198` chars):** `Dopa gives AI trading agents ENSv2 subnames with 64-bit EAC permissions, gates every trade through a Uniswap v4 risk hook and Hold-to-Approve warrant queue, and funds compute via Hedera treasury.`
4. **Category / Keywords:** Agentic Finance, Identity & Access Control, DeFi Risk Guardrails
5. **Live Production App URL:** `https://dopa-markets-production.up.railway.app`
6. **Public GitHub Repository URL:** `https://github.com/harrymove-ctrl/dopa-markets`
7. **Project Logo (`512x512` PNG):** `docs/submission-images/logo-512x512.png`
8. **Gallery Screenshots (`5` PNGs, `1920x1080` 16:9):**
   1. `docs/submission-images/01-cover-banner-16x9.png` (Hero Showcase Cover & Live Desk)
   2. `docs/submission-images/02-ensv2-eac-permissions.png` (ENSv2 Subtree Fleet & 64-Bit EAC Bitmasks)
   3. `docs/submission-images/03-ensv2-ensips-live-resolver.png` (ENSIP 25/26/28/31 Records & Live Mainnet UniversalResolver)
   4. `docs/submission-images/04-uniswap-v4-risk-hook.png` (Uniswap v4 `DopaRiskGuardHook` Swap & Hold `0.6s` Warrant)
   5. `docs/submission-images/05-hedera-closed-loop.png` (Hedera HTS Compute Treasury & 1-Click `evo.dopa.eth` Closed Loop)

**Project Description (Paste into ETHGlobal "Description"):**

AI trading models are smarter than ever, yet putting them into live capital markets fails in three predictable ways: agents share raw private keys or exceed scoped permissions, burn capital on unguarded slippage and oversized trades, and rely on manual human top-ups to keep paying for compute.

Dopa Markets closes this autonomous loop onchain using three synchronized layers anchored to **ENSv2**:

1. **ENSv2 Identity & 64-Bit Enhanced Access Control (`ENSIP-25 / 26 / 28 / 31`)**: Every autonomous bot runs under a hierarchical fleet subname (`ada.dopa.eth`, `theo.dopa.eth`, `lia.dopa.eth`, `astra.dopa.eth`) managed via `VerifiableFactory` (`0xda70306c98e97ece36f997a21368e53298572991`) and `UserRegistryImpl` (`0x9bd8a88719068d09ecee662f36c0e3856708366a`) 64-bit EAC bitmasks (`ROLE_SET_TEXT`, `ROLE_EXECUTE_SWAP`, `ROLE_PAY_X402`, `ROLE_TREASURY_SPEND`, `ROLE_REGISTRAR`). Each subname publishes live HTTP **A2A agent cards** and **EAC-filtered MCP manifests** (`ENSIP-26`), links ERC-8004 identities with ERC-7930 settlement rails (`ENSIP-25` and `ENSIP-31`), and proves EIP-191 signed account consent (`ENSIP-28`).
2. **Three-Tier Uniswap v4 Execution Firewall (`DopaRiskGuardHook`)**: Before `PoolManager` clears any trade, `DopaRiskGuardHook` verifies the agent's live `ROLE_EXECUTE_SWAP` bit, max slippage (`35 bps`), mandatory stop-loss flag, and notional caps. Orders up to `$500` (such as `$220`) settle without manual signoff; orders from `$501` to `$5,000` (such as `$2,750`) pull the Andon cord into Dopa's `@agenteschat/ui` **Hold 0.6s to Approve** warrant queue; orders above `$5,000` (such as `$5,500`) revert fail-closed with deterministic error codes.
3. **Self-Sustaining Hedera HTS/HCS Compute & Evolutionary Pruning**: Earned counterparty swap fees credit Hedera HTS runway metrics while every execution anchors immutable HCS receipts (`0.0.5842109`) and `ML-DSA-65` provenance hashes. In 1 click (**Run Closed Loop**), Dopa evaluates fitness scores, revokes EAC roles (`revokeRoles`) on the weakest agent, and spawns a successor `evo*.dopa.eth` subname with freshly scoped permissions.

**How It's Made (Paste into ETHGlobal "How It's Made"):**

Dopa Markets is built on TypeScript, Bun, Hono, PGlite/Postgres, Drizzle, and React `@agenteschat/ui` (`PixelSky`, `AgentSticker`, `ApprovalCard`, `WidgetCard`, `StepTrack`) integrated with `viem` v2.58.8:

1. **ENSv2 Protocol Engine (`apps/server/src/zen/ensv2.ts`)**: Implements ENS `namehash`, real Ethereum Sepolia & Mainnet `UniversalResolver` (`0xeeeEEBeE14D718C2B47D9923Deab1335E144EeEe`) RPC queries, `VerifiableFactory` / `UserRegistryImpl` 64-bit bitmap encoding plus `grantRoles` / `revokeRoles` ABI calldata generation, ERC-7930 compact chain address serialization for `ENSIP-25` and `ENSIP-31`, and EIP-191 `verifyMessage` cryptographic signature verification for `ENSIP-28`.
2. **Public ENSv2 Discovery Routes (`apps/server/src/zen/module.ts`)**: Exposes live `https://dopa-markets-production.up.railway.app/api/markets/ens/agent/:ensName/a2a` agent cards and `/mcp` manifests whose advertised tool list dynamically shrinks or expands in real time as EAC bits are granted or revoked.
3. **Autonomous Execution & Treasury Loop (`apps/server/src/zen/dopa-markets.ts`)**: Orchestrates `runEnsEvolutionaryLoop`, Uniswap v4 3-tier gating (`executed`, `staged_warrant`, fail-closed `422` revert), Tachi BTC HTTP `402` pay-per-signal gating, Hedera HTS/HCS fee-versus-compute accounting, and NIST FIPS 204 `ML-DSA-65` receipt chaining (`verifyZenLedger`).
4. **Uniswap v4 Solidity Guardrail (`contracts/src/DopaRiskGuardHook.sol`)**: Enforces ENSv2 `ROLE_EXECUTE_SWAP`, slippage ceiling, stop-loss requirement, and autonomous notional threshold inside `beforeSwap`.
5. **Interactive Desk & Wallet Broadcast (`apps/web/src/pages/DopaEnsPanel.tsx`, `scripts/ensv2-register-fleet.mjs`)**: Four dedicated tabs (`Fleet & Policy`, `EAC Permissions`, `ENSIP 25/26/28/31`, `Live Resolver`) with 1-click closed-loop execution and EIP-1193 MetaMask calldata broadcast, verified by `6/6` passing integration tests (`175` assertions in `apps/server/src/zen/dopa-markets.test.ts`).

## 2. ENS Track Deep Pitch & Judge Proof Links (Priority Track: `$5,000`)

**Selected Partner Prizes (Max 3 on ETHGlobal):**
1. **ENS (`$5,000`, Primary Target)**: Best Integration of AI Agents with ENSv2
2. **Uniswap Foundation (`$5,000`)**: ENSv2-Bounded `DopaRiskGuardHook` Swap Firewall
3. **Hedera (`$15,000`)**: Self-Sustaining Agentic Compute Treasury & HCS Audit Trail

**Direct Code & Live Proof Links for ENS Judges:**
1. **Live Production `ENSIP-26` A2A Profile (`ada.dopa.eth`)**: `https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/a2a`
2. **Live Production EAC-Gated MCP Manifest (`ada.dopa.eth`)**: `https://dopa-markets-production.up.railway.app/api/markets/ens/agent/ada.dopa.eth/mcp`
3. **64-Bit EAC Bitmasks, `namehash`, ERC-7930, EIP-191 & `UniversalResolver`**: `https://github.com/harrymove-ctrl/dopa-markets/blob/main/apps/server/src/zen/ensv2.ts`
4. **Closed-Loop Evolutionary `revokeRoles` + `evo*.dopa.eth` Spawn**: `https://github.com/harrymove-ctrl/dopa-markets/blob/main/apps/server/src/zen/dopa-markets.ts`
5. **Public A2A & MCP Discovery Router**: `https://github.com/harrymove-ctrl/dopa-markets/blob/main/apps/server/src/zen/module.ts`
6. **4-Tab Interactive ENSv2 & MetaMask Broadcast UI**: `https://github.com/harrymove-ctrl/dopa-markets/blob/main/apps/web/src/pages/DopaEnsPanel.tsx`
7. **Onchain Fleet Registration CLI (`--broadcast`)**: `https://github.com/harrymove-ctrl/dopa-markets/blob/main/scripts/ensv2-register-fleet.mjs`

**Short Answers for ETHGlobal Bounty / Track Questions:**
1. **How does Dopa use ENSv2?** Each AI trading agent receives an ENSv2 subname under `*.dopa.eth` whose `UserRegistryImpl` 64-bit EAC bitmask acts as the single authorization source for swaps, x402 payments, text updates, and Hedera treasury spending. Revoking `ROLE_EXECUTE_SWAP` on a losing bot immediately blocks its Uniswap v4 swaps and strips `dopa_uniswap_v4_swap` from its live `/mcp` manifest without touching private keys.
2. **Which ENSIP standards are implemented?** `ENSIP-25` (ERC-8004 verification keyed via ERC-7930 chain-address bytes), `ENSIP-26` (`agent-context`, `agent-endpoint[mcp]`, `agent-endpoint[a2a]` backed by live HTTP routes), `ENSIP-28` (`verifyMessage` EIP-191 owned-account consent), and `ENSIP-31` (`payment-preference` ERC-7930 settlement encoding across Base, Sepolia, and Ethereum).

## 3. Demo Video Script & Shotlist (`2m16s` / `136s`, 1080p 30fps, English, `v4`)

1. **Hook & 4-Step Spine (`0:00 to 0:18`)**: Opens over Dopa's authentic `PixelSky` Bayer 4x4 shader with dithered cut-corner `AgentSticker` cards naming ENSv2 subnames, then locks into the `Spawn -> Scope -> Guard -> Polish` feature spine.
2. **Spawn & Scope (`0:18 to 0:54`)**: Dives straight into the live `/markets` workspace, mints a scoped subname, toggles 64-bit EAC permissions (`ROLE_EXECUTE_SWAP`, `ROLE_PAY_X402`), encodes real `UserRegistry` calldata, and resolves Ethereum Mainnet state through `UniversalResolver`.
3. **Guard & Hedera Treasury (`0:54 to 1:38`)**: Shows `DopaRiskGuardHook` auto-filling a `$220` swap on Uniswap v4 while pausing a `$2,750` order inside Dopa's `@agenteschat/ui` `ApprovalCard` (`Hold 0.6s`), then traces counterparty swap fees funding AI compute on Hedera HTS with immutable HCS receipts.
4. **Polish & Close (`1:38 to 2:16`)**: Triggers 1-click closed-loop evolution to prune weak bots and spawn `evo.dopa.eth`, sweeps across borderless `@agenteschat/ui` `WidgetCard` 2px dithered sparklines and `6/6` passing `bun test` suites (`175` assertions), and closes over the animated `PixelSky` horizon.

## 4. Final Upload & Verification Links

1. **Full 1080p 30fps Demo Video (`36M`)**: [dopa-markets-ethglobal-demo-30fps-v4.mp4](file:///Volumes/Dev/dopa/docs/video/dopa-markets-ethglobal-demo-30fps-v4.mp4)
2. **Compressed Share Cut (`17M`)**: [dopa-markets-ethglobal-demo-30fps-v4-share.mp4](file:///Volumes/Dev/dopa/docs/video/dopa-markets-ethglobal-demo-30fps-v4-share.mp4)
3. **Live Sepolia/Mainnet Onchain Broadcast Command (Optional Wallet CLI)**:
   ```bash
   ENS_PRIVATE_KEY=0xYOUR_KEY node scripts/ensv2-register-fleet.mjs --parent yourname.eth --network sepolia --broadcast
   ```
