# Dopa Markets: ETHGlobal Agentic Markets Submission Pack

## 1. ETHGlobal Submission Form Fields (X & Substack Builder Style)

1. **Project Name:** `Dopa Markets`
2. **Short Description (`82` chars, multi-track neutral):** `Scoped onchain permissions that gate every AI agent trade and fund its own compute`
3. **Category:** `Artificial Intelligence`
4. **Emoji:** `🛡️`
5. **Live Demo URL:** `https://dopa-markets-production.up.railway.app`
6. **Public GitHub Repo:** `https://github.com/harrymove-ctrl/dopa-markets`
7. **Logo (`512x512`):** `docs/submission-images/logo-512x512.png`
8. **Screenshots (`1920x1080`):** `docs/submission-images/01-cover-banner-16x9.png` through `05-hedera-closed-loop.png`

### Project Description (Ready to Paste)

If you hand an AI trading bot a raw wallet key today, two things go wrong fast. Either the bot sizes a bad swap that wipes your balance, or you end up manually topping up its API and RPC bills every week.

Dopa Markets is a live trading desk where each AI bot gets its own ENSv2 identity, trades inside a strict Uniswap v4 risk hook, and pays for its own compute from earned swap fees on Hedera.

1. **Scoped bot identities on ENSv2**
Instead of sharing one master private key, each bot gets a subname like `ada.dopa.eth` or `lia.dopa.eth` with a 64-bit permission mask. You choose bit by bit whether a bot can swap, pay HTTP 402 data feeds, or spend treasury funds. Each subname also serves live A2A and MCP endpoints (`ENSIP-26`), links its ERC-8004 agent record (`ENSIP-25`), proves wallet ownership (`ENSIP-28`), and declares preferred settlement tokens (`ENSIP-31`).

2. **Pre-trade firewall on Uniswap v4**
Every swap passes through `DopaRiskGuardHook` before `PoolManager` touches liquidity. The hook checks the bot's ENSv2 swap bit, caps slippage at 35 bps, and requires a stop-loss. Trades up to $500 fill right away. Trades from $501 to $5,000 pause in the web desk until a human holds the approve button for 0.6 seconds. Anything above $5,000 reverts on the spot.

3. **Self-funded compute on Hedera and fleet evolution**
Fees earned from clean swaps flow into a Hedera token treasury that pays the bots' inference and RPC bills, logging each receipt to Hedera Consensus Service. When you trigger a closed-loop cycle, Dopa scores the fleet, revokes ENSv2 permissions from the worst-performing bot, and spawns a fresh `evo.dopa.eth` replacement.

### How It's Made (Ready to Paste)

We built Dopa Markets as a TypeScript monorepo on Bun, Hono, PGlite/Postgres, Drizzle, React, Solidity, and `viem` v2.58.8. We used the open-source `@agenteschat` workspace starter for session auth and base UI components, and wrote all ENSv2, Uniswap v4 hook, Hedera treasury, and Tachi HTTP 402 market modules from scratch during ETHGlobal Agentic Markets.

On the identity side (`apps/server/src/zen/ensv2.ts`), we wired ENS `namehash` and live Ethereum Mainnet and Sepolia `UniversalResolver` reads (`0xeeeEEBeE14D718C2B47D9923Deab1335E144EeEe`) alongside `VerifiableFactory` (`0xda70306c98e97ece36f997a21368e53298572991`) and `UserRegistryImpl` (`0x9bd8a88719068d09ecee662f36c0e3856708366a`) 64-bit role bitmaps. We added ERC-7930 compact chain-address serialization for `ENSIP-25` and `ENSIP-31`, EIP-191 `verifyMessage` checks for `ENSIP-28` consent, and direct MetaMask calldata broadcasting from `DopaEnsPanel.tsx`.

Our favorite hack sits inside the MCP router (`apps/server/src/zen/module.ts`). Each bot's live `/mcp` endpoint reads its 64-bit ENSv2 bitmap on every request. The second you turn off `ROLE_EXECUTE_SWAP` on a losing bot, the swap tool disappears from its MCP manifest and `DopaRiskGuardHook.sol` blocks its address inside `beforeSwap`, with zero server restarts or key rotation.

For execution and accounting (`apps/server/src/zen/dopa-markets.ts`), we linked a 250-sat HTTP 402 orderflow gate on Tachi BTC SatVM, our three-tier Uniswap v4 hook rules, and a Hedera HTS/HCS margin loop (`topic 0.0.5842109`, verified via Mirror Node REST in `scripts/hedera-agent-kit-bridge.mjs`). Every swap, human warrant, compute debit, and bot prune signs a post-quantum `ML-DSA-65` hash chain, tested across 6 integration suites with 175 assertions.

## 2. Track & Prizes Copy (Simple Human Builder Voice)

1. **ENS (`$5,000` Primary Track)**
   We give each trading bot a `*.dopa.eth` subname backed by `VerifiableFactory` and `UserRegistryImpl` 64-bit EAC bitmasks (`ROLE_SET_TEXT`, `ROLE_EXECUTE_SWAP`, `ROLE_PAY_X402`, `ROLE_TREASURY_SPEND`, `ROLE_REGISTRAR`). Each bot serves live `ENSIP-26` A2A and MCP endpoints (`/api/markets/ens/agent/ada.dopa.eth/a2a` and `/mcp`) where MCP tools appear or disappear live based on its EAC bits, plus `ENSIP-25` ERC-8004 links, `ENSIP-28` EIP-191 consent, `ENSIP-31` ERC-7930 payment rails, live Mainnet/Sepolia `UniversalResolver` reads, MetaMask calldata broadcast, and automated `revokeRoles` pruning into `evo*.dopa.eth`.
   `https://github.com/harrymove-ctrl/dopa-markets/blob/main/apps/server/src/zen/ensv2.ts`

2. **Hedera (`$15,000`)**
   Bots fund their own inference and RPC bills through a Hedera HTS treasury (`0.0.5842091`) and log every swap fee, warrant, compute debit, and ENSv2 bot prune to Hedera Consensus Service (`0.0.5842109`), verified against the Hedera Mirror Node REST bridge.
   `https://github.com/harrymove-ctrl/dopa-markets/blob/main/scripts/hedera-agent-kit-bridge.mjs`

3. **Uniswap Foundation (`$5,000`)**
   `DopaRiskGuardHook.sol` checks each bot's ENSv2 `ROLE_EXECUTE_SWAP` bit, 35 bps max slippage, and stop-loss flag inside `beforeSwap`. Swaps up to $500 fill directly, swaps from $501 to $5,000 pause for a 0.6s human Hold-to-Approve warrant, and swaps over $5,000 revert fail-closed.
   `https://github.com/harrymove-ctrl/dopa-markets/blob/main/contracts/src/DopaRiskGuardHook.sol`

## 3. Future Plans (Tab 6)

Next we will deploy our `*.dopa.eth` subregistry contracts onto ENSv2 Namechain L2 so fleet pruning and spawning cost fractions of a cent, connect `DopaRiskGuardHook` to live Uniswap v4 pools on Base and Unichain, wire Hedera HCS receipt streams into automated bot PnL leaderboards, and let users subscribe to verified `.dopa.eth` bots with hard onchain spending caps.

## 4. Demo Video & Assets (`2m16s`, 1080p 30fps, `v4`)

1. **Full 1080p 30fps Video (`36M`)**: [dopa-markets-ethglobal-demo-30fps-v4.mp4](file:///Volumes/Dev/dopa/docs/video/dopa-markets-ethglobal-demo-30fps-v4.mp4)
2. **Fast Share Video (`17M`)**: [dopa-markets-ethglobal-demo-30fps-v4-share.mp4](file:///Volumes/Dev/dopa/docs/video/dopa-markets-ethglobal-demo-30fps-v4-share.mp4)
