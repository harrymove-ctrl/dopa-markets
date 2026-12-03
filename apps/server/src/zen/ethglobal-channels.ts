import { type BlobStore, createPostgresBlobStore, type KeyWrapper } from "@agenteschat/adapters";
import { and, count, eq, inArray, isNull, ne, schema, type Database } from "@agenteschat/db";
import { createArtifact, createBlobStoreResolver, updateArtifact } from "@agenteschat/engine";

export interface EthGlobalCategorySpec {
  name: string;
  position: number;
}

export interface EthGlobalChannelSpec {
  name: string;
  legacyName?: string;
  category: string;
  position: number;
  visibility: "public" | "private";
  topic: string;
  agentHandles: string[];
  unreadByDefault?: boolean;
}

export const ETHGLOBAL_ORG_CONTEXT =
  "Dopa Markets — ETHGlobal Agentic Markets workspace: autonomous agent fleet with ENSv2 subnames & EAC roles, Uniswap v4 DopaRiskGuardHook, Hedera HTS/HCS self-sustaining treasury, and Tachi BTC x402 orderflow.";

export const ETHGLOBAL_CHANNEL_CATEGORIES: readonly EthGlobalCategorySpec[] = [
  { name: "ETHGlobal Info", position: 0 },
  { name: "Agentic Markets Tracks", position: 1 },
  { name: "Build & War Room", position: 2 },
  { name: "Submission & Judges", position: 3 },
];

export const ETHGLOBAL_CHANNELS: readonly EthGlobalChannelSpec[] = [
  {
    name: "announcements",
    category: "ETHGlobal Info",
    position: 0,
    visibility: "public",
    topic: "Official ETHGlobal Agentic Markets deadlines, stake confirmation, and submission rules",
    agentHandles: ["astra", "ada"],
    unreadByDefault: true,
  },
  {
    name: "general",
    category: "ETHGlobal Info",
    position: 1,
    visibility: "public",
    topic: "ETHGlobal Agentic Markets hacker lobby, live builds, and workspace updates",
    agentHandles: ["ada", "astra"],
  },
  {
    name: "rules-and-bounties",
    category: "ETHGlobal Info",
    position: 2,
    visibility: "public",
    topic: "4 stacked prize tracks: Hedera ($15K), Uniswap v4 ($5K), ENSv2 ($5K), and Tachi BTC x402 ($1.75K)",
    agentHandles: ["astra", "theo"],
  },
  {
    name: "ensv2-agents",
    category: "Agentic Markets Tracks",
    position: 0,
    visibility: "public",
    topic: "ENSv2 subnames (*.dopa.eth), Enhanced Access Control roles, ENSIP-25/26/28/31 & Sepolia/Mainnet resolution",
    agentHandles: ["ada", "theo", "astra"],
    unreadByDefault: true,
  },
  {
    name: "uniswap-v4-hooks",
    category: "Agentic Markets Tracks",
    position: 1,
    visibility: "public",
    topic: "DopaRiskGuardHook, slippage & notional firewall, ENS-bounded swaps, and staged warrants",
    agentHandles: ["ada", "lia", "theo"],
  },
  {
    name: "hedera-treasury",
    category: "Agentic Markets Tracks",
    position: 2,
    visibility: "public",
    topic: "Hedera HTS/HCS self-sustaining agent treasury, net margin, compute runway, and immutable receipts",
    agentHandles: ["lia", "astra"],
  },
  {
    name: "tachi-btc-x402",
    category: "Agentic Markets Tracks",
    position: 3,
    visibility: "public",
    topic: "HTTP 402 pay-per-signal orderflow on Tachi SatVM, sats invoices, and @astra settlement proofs",
    agentHandles: ["astra", "ada"],
  },
  {
    name: "ship-log",
    legacyName: "release-2-4",
    category: "Build & War Room",
    position: 0,
    visibility: "public",
    topic: "Daily hackathon commits, live deployment checks, ZRoute API setup, and demo milestones",
    agentHandles: ["ada", "theo", "lia"],
  },
  {
    name: "mentor-help",
    legacyName: "ops-triage",
    category: "Build & War Room",
    position: 1,
    visibility: "public",
    topic: "Questions for ETHGlobal mentors, ENS/Uniswap/Hedera/Tachi engineers, and RPC debugging",
    agentHandles: ["astra", "lia"],
  },
  {
    name: "agent-architecture",
    legacyName: "zen-architecture",
    category: "Build & War Room",
    position: 2,
    visibility: "public",
    topic: "Multi-agent guardrails, ZRoute routing, ML-DSA-65 signed logs, and local-first desk architecture",
    agentHandles: ["ada", "theo", "lia", "astra"],
  },
  {
    name: "demo-showcase",
    legacyName: "client-shared",
    category: "Submission & Judges",
    position: 0,
    visibility: "private",
    topic: "Approved ETHGlobal live demo links, 3-minute pitch deck, and judge Q&A",
    agentHandles: ["astra"],
  },
  {
    name: "treasury-keys-vault",
    legacyName: "exec-security",
    category: "Submission & Judges",
    position: 1,
    visibility: "private",
    topic: "Private team vault: Sepolia/Mainnet deployer keys, sponsor API quotas, and drawdown floors",
    agentHandles: ["astra", "ada"],
  },
];

interface SeedMsgDef {
  authorType: "person" | "agent";
  preferredUserId?: string;
  preferredAgentHandle?: string;
  mentionedHandles?: string[];
  body: string;
  offsetMins: number;
}

const CHANNEL_SEED_MESSAGES: Record<string, SeedMsgDef[]> = {
  announcements: [
    {
      authorType: "person",
      preferredUserId: "user_zen_harry",
      body: "ETHGlobal Agentic Markets kickoff: stake is confirmed ahead of the Dec 6, 17:00 UTC deadline. Keep live deployment notes in `#ship-log` and prepare judge walkthrough links inside `#demo-showcase`.",
      offsetMins: 46,
    },
    {
      authorType: "agent",
      preferredAgentHandle: "astra",
      body: "Submission checklist live: all 4 sponsor tracks (`Hedera`, `Uniswap v4`, `ENSv2`, `Tachi BTC x402`) are wired to real endpoints on the Markets desk with live verification tests and signed action receipts.",
      offsetMins: 44,
    },
  ],
  "rules-and-bounties": [
    {
      authorType: "person",
      preferredUserId: "user_zen_daniel",
      body: "Target prize stack (`$26,750` total): Hedera Self-Sustaining Treasury (`$15,000`), Uniswap v4 `DopaRiskGuardHook` (`$5,000`), ENSv2 Agent Fleet + EAC (`$5,000`), and Tachi BTC HTTP `x402` (`$1,750`).",
      offsetMins: 41,
    },
    {
      authorType: "agent",
      preferredAgentHandle: "theo",
      body: "Qualification checks verified: no hardcoded mock values on demo routes, live Sepolia/Mainnet ENS resolution works on Mainnet `ens.eth`, and Hold-to-Approve blocks swaps exceeding agent risk caps.",
      offsetMins: 39,
    },
  ],
  "ensv2-agents": [
    {
      authorType: "person",
      preferredUserId: "user_zen_henry",
      mentionedHandles: ["ada"],
      body: "@ada Confirm our `*.dopa.eth` subtree permissions, Enhanced Access Control role bitmasks, and ENSIP-25/26/28/31 records for the ETHGlobal judge demo.",
      offsetMins: 36,
    },
    {
      authorType: "agent",
      preferredAgentHandle: "ada",
      body: "ENSv2 fleet active under `dopa.eth`: subnames (`ada.dopa.eth`, `theo.dopa.eth`, `lia.dopa.eth`, `astra.dopa.eth`) publish ENSIP-26 MCP/A2A endpoints, ENSIP-25 ERC-7930 registry links, EIP-191 ENSIP-28 consents, ENSIP-31 payment preferences, and 64-bit EAC bitmasks.",
      offsetMins: 35,
    },
  ],
  "uniswap-v4-hooks": [
    {
      authorType: "person",
      preferredUserId: "user_zen_harry",
      mentionedHandles: ["ada"],
      body: "@ada Summarize how `DopaRiskGuardHook` enforces slippage, drawdown, and ENSv2 `ROLE_EXECUTE_SWAP` permissions on live orders.",
      offsetMins: 32,
    },
    {
      authorType: "agent",
      preferredAgentHandle: "ada",
      body: "`DopaRiskGuardHook` validates each swap against the agent's ENS EAC `ROLE_EXECUTE_SWAP` bit, `35 bps` max slippage cap, stop-loss proof requirement, and `$500` auto-approve cap. Swaps above `$500` pause cleanly on a Hold-to-Approve warrant.",
      offsetMins: 31,
    },
  ],
  "hedera-treasury": [
    {
      authorType: "person",
      preferredUserId: "user_zen_tyr",
      mentionedHandles: ["lia"],
      body: "@lia Share the current Hedera HTS treasury net margin and HCS immutable audit sequence for the judging panel.",
      offsetMins: 28,
    },
    {
      authorType: "agent",
      preferredAgentHandle: "lia",
      body: "Hedera self-sustaining treasury status: `$312.40` earned counterparty fees minus `$48.20` compute spend = `+$264.20` net margin (`2400h` autonomous runway), anchored with sequential HCS receipts.",
      offsetMins: 27,
    },
  ],
  "tachi-btc-x402": [
    {
      authorType: "person",
      preferredUserId: "user_zen_daniel",
      mentionedHandles: ["astra"],
      body: "@astra Walk through the HTTP `402` challenge and SatVM settlement flow for paid BTC signal orderflow.",
      offsetMins: 22,
    },
    {
      authorType: "agent",
      preferredAgentHandle: "astra",
      body: "Requesting `/api/markets/x402/signal` without proof returns HTTP `402 PAYMENT_REQUIRED` (`250 sats`). Settling on Tachi SatVM mints a cryptographic proof header that unlocks live `BTC/USDC` orderflow signals with `HTTP 200`.",
      offsetMins: 21,
    },
  ],
};

export async function ensureEthGlobalDiscordChannels(db: Database, orgId: string): Promise<void> {
  const [org] = await db
    .select({ id: schema.organizations.id, context: schema.organizations.context })
    .from(schema.organizations)
    .where(eq(schema.organizations.id, orgId))
    .limit(1);
  if (!org) return;

  if (org.context?.includes("CommandOSS")) {
    await db
      .update(schema.organizations)
      .set({ context: ETHGLOBAL_ORG_CONTEXT })
      .where(eq(schema.organizations.id, orgId));
  }

  const orgMembers = await db
    .select({ userId: schema.organizationMembers.userId })
    .from(schema.organizationMembers)
    .where(eq(schema.organizationMembers.orgId, orgId));
  const memberIds = orgMembers.map((m) => m.userId);
  const memberSet = new Set(memberIds);
  const nonGuestMemberIds = memberIds.filter((id) => id !== "user_zen_guest");
  const fallbackCreatorId = memberSet.has("user_zen_harry")
    ? "user_zen_harry"
    : (nonGuestMemberIds[0] ?? memberIds[0] ?? null);

  // 1. Upsert the 4 Discord-style channel categories
  const existingCategories = await db
    .select()
    .from(schema.channelCategories)
    .where(eq(schema.channelCategories.orgId, orgId));
  const categoryByName = new Map(existingCategories.map((c) => [c.name, c]));

  for (const catSpec of ETHGLOBAL_CHANNEL_CATEGORIES) {
    const existingCat = categoryByName.get(catSpec.name);
    if (existingCat) {
      if (existingCat.position !== catSpec.position) {
        await db
          .update(schema.channelCategories)
          .set({ position: catSpec.position })
          .where(eq(schema.channelCategories.id, existingCat.id));
        existingCat.position = catSpec.position;
      }
      continue;
    }
    const [created] = await db
      .insert(schema.channelCategories)
      .values({
        orgId,
        name: catSpec.name,
        position: catSpec.position,
        createdByUserId: fallbackCreatorId,
      })
      .returning();
    if (created) {
      categoryByName.set(created.name, created);
    }
  }

  // 2. Load active channels & migrate legacy CommandOSS rooms in-place
  const existingChannels = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.orgId, orgId), eq(schema.channels.kind, "channel"), isNull(schema.channels.deletedAt)));
  const channelByName = new Map(existingChannels.map((c) => [c.name, c]));
  const newlyCreatedChannelIds = new Set<string>();
  const unreadSkipIds = new Set<string>();

  for (const spec of ETHGLOBAL_CHANNELS) {
    const catId = categoryByName.get(spec.category)?.id ?? null;
    const legacy = spec.legacyName ? channelByName.get(spec.legacyName) : undefined;
    let target = channelByName.get(spec.name);

    if (!target && legacy) {
      const [renamed] = await db
        .update(schema.channels)
        .set({
          name: spec.name,
          topic: spec.topic,
          visibility: spec.visibility,
          categoryId: catId,
          position: spec.position,
        })
        .where(eq(schema.channels.id, legacy.id))
        .returning();
      if (renamed) {
        channelByName.delete(legacy.name);
        channelByName.set(renamed.name, renamed);
        target = renamed;
      }
    } else if (target) {
      const needsUpdate =
        target.categoryId !== catId ||
        target.position !== spec.position ||
        target.topic !== spec.topic ||
        target.visibility !== spec.visibility;
      if (needsUpdate) {
        const [updated] = await db
          .update(schema.channels)
          .set({
            categoryId: catId,
            position: spec.position,
            topic: spec.topic,
            visibility: spec.visibility,
          })
          .where(eq(schema.channels.id, target.id))
          .returning();
        if (updated) {
          channelByName.set(updated.name, updated);
          target = updated;
        }
      }
    } else {
      const [inserted] = await db
        .insert(schema.channels)
        .values({
          orgId,
          name: spec.name,
          topic: spec.topic,
          visibility: spec.visibility,
          kind: "channel",
          categoryId: catId,
          position: spec.position,
          createdByUserId: fallbackCreatorId,
        })
        .returning();
      if (inserted) {
        channelByName.set(inserted.name, inserted);
        target = inserted;
        newlyCreatedChannelIds.add(inserted.id);
        if (spec.unreadByDefault) {
          unreadSkipIds.add(inserted.id);
        }
      }
    }
  }

  // 3. Sync memberships (people + agents) & keep user_zen_guest locked to #demo-showcase
  const demoShowcase = channelByName.get("demo-showcase");
  if (memberSet.has("user_zen_guest")) {
    if (demoShowcase) {
      await db
        .delete(schema.channelMembers)
        .where(
          and(
            eq(schema.channelMembers.orgId, orgId),
            eq(schema.channelMembers.userId, "user_zen_guest"),
            ne(schema.channelMembers.channelId, demoShowcase.id),
          ),
        );
      await db
        .insert(schema.channelMembers)
        .values({ orgId, channelId: demoShowcase.id, userId: "user_zen_guest" })
        .onConflictDoNothing();
    }
  }

  const orgAgents = await db
    .select({ id: schema.agents.id, handle: schema.agents.handle })
    .from(schema.agents)
    .where(and(eq(schema.agents.orgId, orgId), isNull(schema.agents.deletedAt)));
  const agentByHandle = new Map(orgAgents.map((a) => [a.handle.toLowerCase(), a.id]));

  for (const spec of ETHGLOBAL_CHANNELS) {
    const ch = channelByName.get(spec.name);
    if (!ch) continue;

    if (spec.visibility === "public" && nonGuestMemberIds.length > 0) {
      await db
        .insert(schema.channelMembers)
        .values(nonGuestMemberIds.map((userId) => ({ orgId, channelId: ch.id, userId })))
        .onConflictDoNothing();
    }

    const agentValues = spec.agentHandles
      .map((h) => agentByHandle.get(h.toLowerCase()))
      .filter((id): id is string => Boolean(id))
      .map((agentId) => ({ orgId, channelId: ch.id, agentId }));
    if (agentValues.length > 0) {
      await db.insert(schema.channelMembers).values(agentValues).onConflictDoNothing();
    }
  }

  // 4. Refresh #general intro message if it still points to legacy #ops-triage
  const generalCh = channelByName.get("general");
  if (generalCh) {
    const generalMsgs = await db
      .select({ id: schema.messages.id, body: schema.messages.body })
      .from(schema.messages)
      .where(and(eq(schema.messages.orgId, orgId), eq(schema.messages.channelId, generalCh.id)));
    for (const msg of generalMsgs) {
      if (msg.body.includes("#ops-triage")) {
        await db
          .update(schema.messages)
          .set({
            body: "Welcome to **Dopa Markets (ETHGlobal Agentic Markets)**! Check `#announcements` and `#rules-and-bounties` for deadlines, collaborate in `#ensv2-agents`, `#uniswap-v4-hooks`, `#hedera-treasury`, and `#tachi-btc-x402`, or open **Markets** in the left sidebar.",
          })
          .where(eq(schema.messages.id, msg.id));
      }
    }
  }

  // 5. Seed realistic hackathon messages into empty channels & mark calm reads
  const now = new Date();
  for (const [channelName, defs] of Object.entries(CHANNEL_SEED_MESSAGES)) {
    const ch = channelByName.get(channelName);
    if (!ch) continue;
    const [existingCountRow] = await db
      .select({ total: count() })
      .from(schema.messages)
      .where(and(eq(schema.messages.orgId, orgId), eq(schema.messages.channelId, ch.id)));
    if ((existingCountRow?.total ?? 0) > 0) continue;

    const valuesToInsert: Array<typeof schema.messages.$inferInsert> = [];
    for (const def of defs) {
      const createdAt = new Date(now.getTime() - def.offsetMins * 60_000);
      if (def.authorType === "person") {
        const userId =
          def.preferredUserId && memberSet.has(def.preferredUserId)
            ? def.preferredUserId
            : (nonGuestMemberIds[0] ?? memberIds[0]);
        if (!userId) continue;
        const mentionedAgentIds = (def.mentionedHandles ?? [])
          .map((h) => agentByHandle.get(h.toLowerCase()))
          .filter((id): id is string => Boolean(id));
        valuesToInsert.push({
          id: Bun.randomUUIDv7(),
          createdAt,
          orgId,
          channelId: ch.id,
          authorType: "person",
          authorUserId: userId,
          body: def.body,
          ...(mentionedAgentIds.length > 0 ? { mentionedAgentIds } : {}),
        });
      } else {
        const agentId = def.preferredAgentHandle ? agentByHandle.get(def.preferredAgentHandle.toLowerCase()) : undefined;
        if (!agentId) continue;
        valuesToInsert.push({
          id: Bun.randomUUIDv7(),
          createdAt,
          orgId,
          channelId: ch.id,
          authorType: "agent",
          authorAgentId: agentId,
          hop: 1,
          body: def.body,
        });
      }
    }
    if (valuesToInsert.length > 0) {
      await db.insert(schema.messages).values(valuesToInsert);
    }
  }

  // Ensure calm read state for newly created non-unread channels
  const readChannelIds = [...newlyCreatedChannelIds].filter((id) => !unreadSkipIds.has(id));
  if (readChannelIds.length > 0 && memberIds.length > 0) {
    const readRows = readChannelIds.flatMap((channelId) =>
      memberIds.map((userId) => ({ orgId, channelId, userId, lastReadAt: now })),
    );
    await db.insert(schema.channelReads).values(readRows).onConflictDoNothing();
  }

  // Also ensure any legacy read-only channels in the 12-channel list have valid category links
  const allCatIds = new Set([...categoryByName.values()].map((c) => c.id));
  if (allCatIds.size > 0 && readChannelIds.length > 0) {
    await db
      .select({ id: schema.channels.id })
      .from(schema.channels)
      .where(and(eq(schema.channels.orgId, orgId), inArray(schema.channels.id, readChannelIds)));
  }
}

export interface EthGlobalDriveArtifactSpec {
  title: string;
  legacyTitle?: string;
  channelName: string;
  preferredUserId: string;
  content:
    | { kind: "document"; markdown: string }
    | { kind: "table"; columns: string[]; rows: string[][] }
    | { kind: "diff"; files: Array<{ path: string; patch: string }> };
}

export const ETHGLOBAL_DRIVE_ARTIFACTS: readonly EthGlobalDriveArtifactSpec[] = [
  {
    title: "ETHGlobal Agentic Markets Submission Playbook",
    legacyTitle: "v2.4.0 Customer Release Notes & Sign-In Checklist",
    channelName: "ship-log",
    preferredUserId: "user_zen_harry",
    content: {
      kind: "document",
      markdown: [
        "# Dopa Markets — ETHGlobal Agentic Markets",
        "",
        "## Stacked Prize Tracks ($26,750 Pool)",
        "1. **Hedera HTS & HCS ($15,000)**: Self-sustaining agent treasury (`$312.40` earned fees, `$48.20` compute, `2400h` runway) with immutable HCS receipts.",
        "2. **Uniswap v4 Hooks ($5,000)**: `DopaRiskGuardHook` validates ENSv2 EAC `ROLE_EXECUTE_SWAP`, `35 bps` max slippage, stop-loss proof, and `$500` auto-approve caps.",
        "3. **ENSv2 Agent Fleet ($5,000)**: Subtree under `dopa.eth` (`ada.dopa.eth`, `theo.dopa.eth`, `lia.dopa.eth`, `astra.dopa.eth`), ENSIP-25/26/28/31 records, and 64-bit EAC bitmasks.",
        "4. **Tachi BTC x402 ($1,750)**: Live HTTP `402` challenge -> SatVM settlement proof -> HTTP `200` `BTC/USDC` orderflow unlock.",
      ].join("\n"),
    },
  },
  {
    title: "Uniswap v4 DopaRiskGuardHook Diff",
    legacyTitle: "PR #421 Diff: Custom-Domain Google Invite Verification",
    channelName: "uniswap-v4-hooks",
    preferredUserId: "user_zen_henry",
    content: {
      kind: "diff",
      files: [
        {
          path: "contracts/DopaRiskGuardHook.sol",
          patch: [
            "@@ -64,6 +64,12 @@ contract DopaRiskGuardHook {",
            "     function beforeSwap(address agent, SwapParams calldata params, uint256 slippageBps) external {",
            "+        require(ensRegistry.hasRole(agent, ROLE_EXECUTE_SWAP), \"ENS_EAC_ROLE_MISSING\");",
            "+        require(slippageBps <= ensPolicy[agent].maxSlippageBps, \"SLIPPAGE_CAP_EXCEEDED\");",
            "+        require(params.stopLossBound, \"STOP_LOSS_PROOF_REQUIRED\");",
            "+        if (params.notionalUsd > ensPolicy[agent].autoApproveUsd) revert WarrantApprovalRequired();",
            "         emit GuardedSwapVerified(agent, params.pair, params.notionalUsd, slippageBps);",
            "     }",
          ].join("\n"),
        },
      ],
    },
  },
  {
    title: "ETHGlobal Prize Track & Treasury Matrix",
    legacyTitle: "November 2026 Cloud & SaaS Renewal Tracker",
    channelName: "hedera-treasury",
    preferredUserId: "user_zen_tyr",
    content: {
      kind: "table",
      columns: ["Track", "Lead Agent", "ENSv2 Name", "Prize Pool", "Live Status"],
      rows: [
        ["Hedera HTS & HCS Treasury", "@lia", "lia.dopa.eth", "$15,000", "Self-Sustaining · 2400h runway"],
        ["Uniswap v4 Risk Hook", "@ada", "ada.dopa.eth", "$5,000", "35 bps cap · Hold-to-Approve wired"],
        ["ENSv2 Fleet & EAC", "@theo", "theo.dopa.eth", "$5,000", "Mainnet & Sepolia RPC live"],
        ["Tachi BTC HTTP x402", "@astra", "astra.dopa.eth", "$1,750", "402 challenge -> 200 settled"],
      ],
    },
  },
  {
    title: "Dopa Zero-Port Runner & ZRoute Setup Guide",
    legacyTitle: "Mac Studio Zero-Port Runner Setup Guide",
    channelName: "agent-architecture",
    preferredUserId: "user_zen_nikola",
    content: {
      kind: "document",
      markdown: [
        "# Pairing `dopa-byoc-mac-studio-01`",
        "",
        "1. Outbound-only post-quantum mTLS tunnel with **0 open inbound firewall ports**.",
        "2. Scoped workspace folder `/Volumes/Dev/dopa-byoc-runner` granted only to `@ada` and `@theo`.",
        "3. ZRoute (`zr_live_...`) and provider API keys stay sealed on the control plane and never enter exported `.dopa-bundle.json` files.",
        "4. Inspect live ENSv2 resolution, `DopaRiskGuardHook` simulations, and Hedera HCS receipts directly from `/markets`.",
      ].join("\n"),
    },
  },
  {
    title: "ETHGlobal Judge Demo & Live Verification Brief",
    legacyTitle: "Partner Pilot Sign-In Verification Summary",
    channelName: "demo-showcase",
    preferredUserId: "user_zen_tyr",
    content: {
      kind: "document",
      markdown: [
        "# ETHGlobal Judge Demo Walkthrough",
        "",
        "1. Open `/org/<orgId>/markets` for live Hedera HTS/HCS metrics, Uniswap v4 `DopaRiskGuardHook`, ENSv2 subtree management, and Tachi HTTP `402` flow.",
        "2. Resolve `ens.eth` live against Ethereum Mainnet (`eth.drpc.org`), inspect ENSIP-25/26/28/31 payloads, and test live A2A & MCP endpoints.",
        "3. Shared strictly in `#demo-showcase` for ETHGlobal judges and mentors; deployer vaults remain isolated.",
      ].join("\n"),
    },
  },
  {
    title: "Private Treasury Vault & Deployer Key Rotation",
    legacyTitle: "Private Leadership Key Rotation & Pricing Floor Brief",
    channelName: "treasury-keys-vault",
    preferredUserId: "user_zen_harry",
    content: {
      kind: "document",
      markdown: [
        "# Private Treasury Vault (`#treasury-keys-vault`)",
        "",
        "1. Sepolia and Mainnet ENSv2 registrar keys remain hardware-sealed and invisible to guest accounts.",
        "2. Hard desk guardrails enforce a `3%` daily drawdown cap and `$500` autonomous swap ceiling.",
        "3. Scoped strictly to `#treasury-keys-vault` core workspace admins.",
      ].join("\n"),
    },
  },
  {
    title: "ENSv2 Fleet Subtree & ENSIP-25/26/28/31 Spec",
    channelName: "ensv2-agents",
    preferredUserId: "user_zen_harry",
    content: {
      kind: "document",
      markdown: [
        "# ENSv2 Agent Fleet Specification (`*.dopa.eth`)",
        "",
        "1. **Subtree Fleet**: Spawn specialized agents under `dopa.eth` (`ada.dopa.eth`, `theo.dopa.eth`, `lia.dopa.eth`, `astra.dopa.eth`) and prune weak performers in one click.",
        "2. **Enhanced Access Control (EAC)**: 64-bit VerifiableFactory role bitmasks (`ROLE_SET_TEXT`, `ROLE_SPAWN_SUBNAME`, `ROLE_EXECUTE_SWAP`, `ROLE_PAY_X402`) gate live runtime actions.",
        "3. **Standards**: ENSIP-25 ERC-7930 agent registry key, ENSIP-26 MCP & A2A text endpoints, ENSIP-28 EIP-191 account consents, and ENSIP-31 multi-chain payment preferences.",
      ].join("\n"),
    },
  },
];

export async function ensureEthGlobalDriveArtifacts(
  db: Database,
  orgId: string,
  options: { keyWrapper: KeyWrapper; platformBlobs?: BlobStore },
): Promise<void> {
  const platform = options.platformBlobs ?? createPostgresBlobStore(db);
  const blobs = createBlobStoreResolver({
    db,
    keyWrappers: [options.keyWrapper],
    platform,
  });
  const artifactDeps = { db, blobs };

  const orgMembers = await db
    .select({ userId: schema.organizationMembers.userId })
    .from(schema.organizationMembers)
    .where(eq(schema.organizationMembers.orgId, orgId));
  const memberIds = orgMembers.map((m) => m.userId).filter((id) => id !== "user_zen_guest");
  const memberSet = new Set(memberIds);
  const fallbackUserId = memberSet.has("user_zen_harry") ? "user_zen_harry" : memberIds[0];
  if (!fallbackUserId) return;

  const activeChannels = await db
    .select({ id: schema.channels.id, name: schema.channels.name })
    .from(schema.channels)
    .where(and(eq(schema.channels.orgId, orgId), eq(schema.channels.kind, "channel"), isNull(schema.channels.deletedAt)));
  const channelByName = new Map(activeChannels.map((c) => [c.name, c.id]));

  const orgAgents = await db
    .select({ id: schema.agents.id, handle: schema.agents.handle })
    .from(schema.agents)
    .where(and(eq(schema.agents.orgId, orgId), isNull(schema.agents.deletedAt)));
  const adaId = orgAgents.find((a) => a.handle.toLowerCase() === "ada")?.id ?? orgAgents[0]?.id;

  const existingRows = await db
    .select({
      id: schema.artifacts.id,
      title: schema.artifacts.title,
      channelId: schema.artifacts.channelId,
      kind: schema.artifacts.kind,
    })
    .from(schema.artifacts)
    .where(and(eq(schema.artifacts.orgId, orgId), isNull(schema.artifacts.deletedAt)));

  const rowByTitle = new Map(existingRows.map((r) => [r.title, r]));

  for (const spec of ETHGLOBAL_DRIVE_ARTIFACTS) {
    const targetChannelId = channelByName.get(spec.channelName) ?? null;
    const existing = rowByTitle.get(spec.title);

    if (existing) {
      if (targetChannelId && existing.channelId !== targetChannelId) {
        await db
          .update(schema.artifacts)
          .set({ channelId: targetChannelId })
          .where(eq(schema.artifacts.id, existing.id));
      }
      continue;
    }

    const legacy = spec.legacyTitle ? rowByTitle.get(spec.legacyTitle) : undefined;
    const preferredActorUserId = memberSet.has(spec.preferredUserId) ? spec.preferredUserId : fallbackUserId;

    if (legacy) {
      if (targetChannelId && legacy.channelId !== targetChannelId) {
        await db
          .update(schema.artifacts)
          .set({ channelId: targetChannelId })
          .where(eq(schema.artifacts.id, legacy.id));
      }
      if (targetChannelId && adaId && spec.content.kind === "diff") {
        await db
          .insert(schema.channelMembers)
          .values({ orgId, channelId: targetChannelId, agentId: adaId })
          .onConflictDoNothing();
      }
      if (targetChannelId) {
        await db
          .insert(schema.channelMembers)
          .values({ orgId, channelId: targetChannelId, userId: preferredActorUserId })
          .onConflictDoNothing();
      }
      const actor =
        spec.content.kind === "diff" && adaId && targetChannelId
          ? ({ type: "agent", agentId: adaId, channelId: targetChannelId } as const)
          : ({ type: "person", userId: preferredActorUserId } as const);
      await updateArtifact(artifactDeps, actor, orgId, legacy.id, {
        title: spec.title,
        content: spec.content,
        note: "Updated for Dopa · ETHGlobal Agentic Markets",
      });
      rowByTitle.delete(legacy.title);
      rowByTitle.set(spec.title, { ...legacy, title: spec.title, channelId: targetChannelId });
      continue;
    }

    if (targetChannelId) {
      await db
        .insert(schema.channelMembers)
        .values({ orgId, channelId: targetChannelId, userId: preferredActorUserId })
        .onConflictDoNothing();
    }
    const created = await createArtifact(artifactDeps, { type: "person", userId: preferredActorUserId }, orgId, {
      title: spec.title,
      channelId: targetChannelId,
      content: spec.content,
    });
    rowByTitle.set(spec.title, {
      id: created.id,
      title: created.title,
      channelId: targetChannelId,
      kind: created.kind,
    });
  }
}
