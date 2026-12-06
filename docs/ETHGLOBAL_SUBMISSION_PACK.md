# Dopa Markets: ETHGlobal Agentic Markets Submission Pack

## 1. ETHGlobal Project Form Copy (Ready to Paste)

**Project Name:** Dopa Markets

**Tagline (78 chars):**
ENSv2 identity and EAC permissions gating Uniswap v4 agents and Hedera treasury

**Short Description:**
Dopa gives AI trading agents ENSv2 subnames with Enhanced Access Control bitmasks, enforces every trade through a Uniswap v4 risk hook and Andon Hold to Approve, and funds inference compute through a self sustaining Hedera treasury.

**Full Description (Connecting the Knowledge Factory + Brain + TPS Loop to ENSv2):**
AI models are smarter than ever, yet putting them into live financial markets still fails in three ways: agents leak or exceed permissions, burn capital on unguarded slippage, and depend on manual human funding to pay for compute.

Borrowing directly from biological Dopamine reward signals and Toyota Production System guardrails (Andon emergency stop, Jidoka verification checks, and strict access boundaries), Dopa Markets closes the autonomous capital loop onchain:

1. **Identity & Delegation (`ENSv2` + `ENSIP-25 / 26 / 28 / 31`)**: Each agent operates under a hierarchical fleet subname (`ada.dopa.eth`, `theo.dopa.eth`, `lia.dopa.eth`, `astra.dopa.eth`) managed via VerifiableFactory Enhanced Access Control 64 bit bitmasks (`ROLE_SET_TEXT`, `ROLE_EXECUTE_SWAP`, `ROLE_PAY_X402`, `ROLE_TREASURY_SPEND`). Every agent publishes machine readable MCP and A2A endpoints (`ENSIP-26`), links its ERC-8004 identity (`ENSIP-25`), holds EIP-191 verified account consent (`ENSIP-28`), and declares ERC-7930 settlement rails (`ENSIP-31`).
2. **Execution Firewall (`Uniswap v4 DopaRiskGuardHook` + Andon Halt)**: Before any swap executes, `DopaRiskGuardHook` checks the agent's live ENSv2 EAC `ROLE_EXECUTE_SWAP` bit, max slippage ceiling (`35 bps`), mandatory stop loss proof, and autonomous notional cap (`$500`). Swaps within bounds settle without manual sign-off and credit earned fees; swaps above `$500` pull the Andon cord and pause inside Dopa's Hold to Approve warrant queue with ML-DSA-65 cryptographic provenance.
3. **Self Sustaining Compute (`Hedera HTS & HCS`) & Evolutionary Fleet**: Earned swap fees flow into Hedera HTS treasury metrics (`earnedFeesUsd`, `computeSpendUsd`, `netMarginUsd`, live runway hours) while every fill anchors immutable HCS consensus receipts. Weak performers with lower fitness are pruned by revoking EAC permissions via `revokeRoles` and regrown as fresh `*.dopa.eth` subnames with signed consents.
4. **Live Multiplayer War Room & ZRoute Routing**: Builders and judges collaborate inside Discord style track channels (`#ensv2-agents`, `#uniswap-v4-hooks`, `#hedera-treasury`, `#tachi-btc-x402`), create markdown/CSV specs in Drive, and route agent reasoning across Claude, OpenAI, Gemini, or ZRoute (`zroute.ai`) without exposing secrets.

**How It's Made:**
Dopa is built on a TypeScript, Bun, Hono, PGlite/Postgres, Drizzle, and React `@agenteschat/ui` stack integrated with `viem` v2.58.8:
1. `apps/server/src/zen/ensv2.ts` implements ENS `namehash`, UniversalResolver (`0xeeeEEBeE14D718C2B47D9923Deab1335E144EeEe`) RPC resolution on Sepolia and Mainnet, VerifiableFactory (`0xda70306c98e97ece36f997a21368e53298572991`) and UserRegistryImpl (`0x9bd8a88719068d09ecee662f36c0e3856708366a`) 64 bit EAC bitmap encoding and `grantRoles`/`revokeRoles` ABI calldata builders, ERC-7930 compact chain address serialization for ENSIP-25 and ENSIP-31, and real EIP-191 `verifyMessage` signature verification for ENSIP-28.
2. `apps/server/src/zen/dopa-markets.ts` runs the closed loop execution engine (`runEnsEvolutionaryLoop`), Tachi BTC HTTP `402` pay per signal orderflow, Uniswap v4 hook enforcement, Hedera HTS/HCS treasury ledger, and post quantum `ML-DSA-65` receipt chaining (`verifyZenLedger`).
3. `apps/server/src/zen/module.ts` exposes live public A2A agent cards (`/api/markets/ens/agent/:ensName/a2a`) and MCP manifests (`/api/markets/ens/agent/:ensName/mcp`) matching ENSIP-26 text records.
4. `apps/web/src/pages/DopaEnsPanel.tsx` provides 4 interactive tabs (`Fleet & Policy`, `EAC Permissions`, `ENSIP 25/26/28/31`, `Live Resolver`) including 1 click Closed Loop execution and EIP-1193 wallet broadcasting on Sepolia and Mainnet.
5. `contracts/src/DopaRiskGuardHook.sol` implements the Solidity Uniswap v4 `beforeSwap` risk guard aligned with ENSv2 parameters.

**Recommended Partner Prizes to Select on ETHGlobal (Max 3):**
1. **ENS (`$5,000`)**: Best Integration of AI Agents with ENSv2
2. **Hedera (`$15,000`)**: Self Sustaining Agentic Treasury & HCS Audit Trail
3. **Uniswap Foundation (`$5,000`)**: ENSv2 Bounded `DopaRiskGuardHook` Swap Firewall

## 2. Demo Video Script & Shotlist (2 Minutes 45 Seconds, English)

### Scene 1: The Hook (`0:00 to 0:18`, Screen: `/updates` -> `/org/<orgId>/markets` Overview)
"AI agents keep getting smarter, yet putting them into live financial markets still breaks in three predictable ways: agents hallucinate outside their permissions, burn capital on unguarded slippage, and stop running when someone forgets to fund their compute. Meet **Dopa Markets**."

### Scene 2: ENSv2 Fleet Subtree, EAC Roles & ENSIP Standards (`0:18 to 0:55`, Screen: `/markets` ENSv2 Panel tabs `Fleet & Policy` -> `EAC Permissions` -> `ENSIP 25/26/28/31`)
"Built on ENSv2, Dopa manages an entire trading fleet as subnames under `dopa.eth`. Every agent has a deterministic wallet, custom risk ceilings, and a real 64 bit Enhanced Access Control role bitmask encoded for `grantRoles` and `revokeRoles`. Agents with admin bits can even delegate scoped permissions to peer bots, while non admin agents fail closed with `ENS_EAC_DELEGATION_DENIED`. In one tab we publish ENSIP-26 live A2A and MCP discovery URLs, ENSIP-25 ERC-7930 agent registry proofs, EIP-191 verified ENSIP-28 owned account consents, and ENSIP-31 multi chain payment preferences."

### Scene 3: The Closed Loop & Andon Halt (`0:55 to 1:35`, Screen: Click `Run Closed Loop`, show `ens-evolve-trace` + `Uniswap v4` + `Hedera Treasury`)
"Watch what happens when I click **Run Closed Loop** right now. First, Dopa checks `ada.dopa.eth`'s live ENSv2 EAC bitmap for `ROLE_EXECUTE_SWAP`. Next, it sends two orders through `DopaRiskGuardHook` on Uniswap v4: a `$220` swap inside `ada.dopa.eth`'s `$500` auto approve ceiling executes immediately, while a `$2,750` swap pulls the Andon cord and pauses inside our human Hold to Approve warrant queue. Third, earned trading fees flow into our self sustaining Hedera HTS treasury, covering compute spend and extending autonomous runway while anchoring an HCS receipt. Finally, evolutionary selection revokes all EAC roles from the weakest bot (`0x0000000000000000`) and spawns a fresh replacement subname `evo1.dopa.eth` with live A2A and MCP discovery endpoints."

### Scene 4: Live Mainnet / Sepolia ENS Resolution & Runtime Revocation (`1:35 to 2:05`, Screen: `Live Resolver` tab resolving `ens.eth`, then `Uniswap v4` block test)
"This is zero mock smoke and mirrors. Inside the Live Resolver tab, Dopa queries ENS `UniversalResolver` directly on Ethereum Mainnet and Sepolia, resolving `ens.eth` live and syncing onchain records into any fleet bot, with 1 click MetaMask transaction broadcasting. And if we revoke `ROLE_EXECUTE_SWAP` on any bot or prune it, its very next Uniswap v4 trade immediately reverts with `ENS_EAC_ROLE_MISSING` or `ENS_AGENT_PRUNED`."

### Scene 5: Multiplayer Workspace, Discord Track Rooms & ZRoute (`2:05 to 2:30`, Screen: Left Sidebar `#ensv2-agents` -> Drive -> Settings `ZRoute`)
"Around the onchain engine is a full Discord style hacker war room where people and `@ada`, `@theo`, `@lia`, and `@astra` collaborate inside track rooms, manage Markdown and CSV specs in Drive with 1 click agent handoff, and plug in OpenAI, Claude, Gemini, or ZRoute API keys without touching secrets."

### Scene 6: Close (`2:30 to 2:45`, Screen: `/markets` Hero + Verified Ledger Pill `100% Signed`)
"ENSv2 identity and EAC permissions, Uniswap v4 execution guardrails, and a self sustaining Hedera treasury, all signed end to end with post quantum `ML-DSA-65` provenance. Check out the live repo and interactive demo below."

## 3. Final Launch Checklist (Before Dec 6, 14:00 UTC / 21:00 ICT)

1. **Ensure Live Sepolia or Mainnet ENS Subname Resolution**: Either click **Broadcast via Wallet** inside `/markets` (`ENSv2` -> `Live Resolver`) with MetaMask connected to Sepolia/Mainnet, or run:
   ```bash
   ENS_PRIVATE_KEY=0xYOUR_KEY node scripts/ensv2-register-fleet.mjs --parent yourname.eth --network sepolia --broadcast
   ```
2. **Deploy Public Demo URL**: Host `/Volumes/Dev/dopa` on a public HTTPS endpoint (Railway / Render / Cloudflare Tunnel pointing to `127.0.0.1:8790` as backup if needed, ensuring `/api/markets/ens/agent/ada.dopa.eth/a2a` resolves publicly).
3. **Record & Upload 2m 45s Demo Video**: Follow the 6 scene shotlist above at `1440x900` with clean voiceover.
4. **Paste Form Copy & Submit on ETHGlobal**: Select **ENS**, **Hedera**, and **Uniswap Foundation**, paste `Project Description` and `How It's Made`, attach repo + live URL + video, and submit cleanly before `21:00 ICT`.
