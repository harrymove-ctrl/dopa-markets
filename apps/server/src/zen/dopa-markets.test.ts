import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createMemoryPubSub } from "@agenteschat/adapters";
import { and, count, eq, isNull, schema } from "@agenteschat/db";
import { createTestDatabase } from "@agenteschat/db/testing";
import { createLocalKeyWrapper, listArtifacts } from "@agenteschat/engine";
import { Hono } from "hono";
import { verifyMessage } from "viem";
import { signOwnedAccountConsent } from "./ensv2";
import {
  ETHGLOBAL_DRIVE_ARTIFACTS,
  ensureEthGlobalDiscordChannels,
  ensureEthGlobalDriveArtifacts,
} from "./ethglobal-channels";
import { zenModule } from "./module";
import { verifyX402SignalRequest } from "./dopa-markets";
import { verifyZenLedger } from "./ledger";
import { zenAppRoutes } from "./routes";
import { seedZenWorkspace } from "./seed";

function createRouterForUser(
  db: Parameters<typeof zenAppRoutes>[0]["db"],
  keyWrapper: ReturnType<typeof createLocalKeyWrapper>,
  user: { id: string; name: string; email: string },
) {
  const mockDeps = {
    db,
    auth: {
      api: {
        getSession: async () => ({
          user,
          session: { id: `sess_${user.id}` },
        }),
      },
    },
    config: { PUBLIC_URL: "http://127.0.0.1:8790", NODE_ENV: "test", AGENTES_SECRET: "test-secret" },
    adapters: {
      keyWrapper,
      legacyKeyWrappers: [],
      pubsub: createMemoryPubSub(),
    },
  } as unknown as Parameters<typeof zenAppRoutes>[0];
  return zenAppRoutes(mockDeps);
}

describe("Dopa ETHGlobal Agentic Markets 4-track integration", () => {
  let handle: Awaited<ReturnType<typeof createTestDatabase>>;
  let seededOrgId = "";
  const keyWrapper = createLocalKeyWrapper("dopa-markets-test-secret-0001");
  let ownerUser: { id: string; name: string; email: string };
  let guestUser: { id: string; name: string; email: string };

  beforeAll(async () => {
    handle = await createTestDatabase();
    const res = await seedZenWorkspace(handle.db, keyWrapper);
    expect(res.seeded).toBe(true);
    seededOrgId = res.orgId;

    const [owner] = await handle.db
      .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email })
      .from(schema.users)
      .where(eq(schema.users.email, "harry.phan@commandoss.com"))
      .limit(1);
    const [guest] = await handle.db
      .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email })
      .from(schema.users)
      .where(eq(schema.users.email, "guest@partner.example"))
      .limit(1);
    expect(owner).toBeDefined();
    expect(guest).toBeDefined();
    ownerUser = owner!;
    guestUser = guest!;
  });

  afterAll(async () => {
    await handle?.close();
  });

  test("Allow paths: x402 402->pay->200, ENS update, Uniswap v4 execute & stage warrant, Hedera treasury, and ML-DSA-65 chain", async () => {
    const ownerRouter = createRouterForUser(handle.db, keyWrapper, ownerUser);

    // 1. x402 unauthenticated signal returns 402; settlement mints proof that unlocks 200
    const challenge = await verifyX402SignalRequest(handle.db, undefined, seededOrgId);
    expect(challenge.status).toBe(402);
    if (challenge.status === 402) {
      expect(challenge.body.error).toBe("PAYMENT_REQUIRED");
    }

    const payRes = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/x402/pay`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({ agentEns: "astra.dopa.eth", amountSats: 250 }),
    });
    expect(payRes.status).toBe(200);
    const payJson = (await payRes.json()) as { ok: boolean; paymentProof: string };
    expect(payJson.ok).toBe(true);
    expect(payJson.paymentProof).toStartWith("tachi_x402_");

    const unlocked = await verifyX402SignalRequest(handle.db, payJson.paymentProof, seededOrgId);
    expect(unlocked.status).toBe(200);
    if (unlocked.status === 200) {
      expect(unlocked.body.ok).toBe(true);
      expect(unlocked.body.signal.pair).toBe("BTC/USDC");
    }

    // 2. ENS v2 ERC-8004 policy update
    const ensRes = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/ens/policy`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        ensName: "ada.dopa.eth",
        autoApproveUsd: 600,
        maxNotionalUsd: 5500,
        maxSlippageBps: 40,
        maxDailyDrawdownPct: 3,
      }),
    });
    expect(ensRes.status).toBe(200);
    const ensJson = (await ensRes.json()) as { ok: boolean; policy: { autoApproveUsd: number; maxSlippageBps: number } };
    expect(ensJson.policy.autoApproveUsd).toBe(600);
    expect(ensJson.policy.maxSlippageBps).toBe(40);

    // 3. Uniswap v4 swap inside autoApproveUsd executes autonomously (+$18.50 fee)
    const execSwapRes = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/uniswap/swap`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        agentEns: "ada.dopa.eth",
        pair: "ETH/USDC",
        notionalUsd: 450,
        slippageBps: 20,
        stopLossBound: true,
      }),
    });
    expect(execSwapRes.status).toBe(200);
    const execSwapJson = (await execSwapRes.json()) as { status: string; state: { hedera: { earnedFeesUsd: number } } };
    expect(execSwapJson.status).toBe("executed");
    expect(execSwapJson.state.hedera.earnedFeesUsd).toBeCloseTo(330.9, 2);

    // 4. Uniswap v4 swap above autoApproveUsd stages warrant
    const stageSwapRes = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/uniswap/swap`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        agentEns: "ada.dopa.eth",
        pair: "ETH/USDC",
        notionalUsd: 1850,
        slippageBps: 25,
        stopLossBound: true,
      }),
    });
    expect(stageSwapRes.status).toBe(200);
    const stageSwapJson = (await stageSwapRes.json()) as { status: string; warrant: { notionalUsd: number } };
    expect(stageSwapJson.status).toBe("staged_warrant");
    expect(stageSwapJson.warrant.notionalUsd).toBe(1850);

    // 5. Hedera treasury tx
    const hederaRes = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/hedera/tx`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({ kind: "fee", amountUsd: 45, memo: "LP Fee Settlement" }),
    });
    expect(hederaRes.status).toBe(200);
    const hederaJson = (await hederaRes.json()) as { state: { hedera: { earnedFeesUsd: number } } };
    expect(hederaJson.state.hedera.earnedFeesUsd).toBeCloseTo(375.9, 2);

    const verification = await verifyZenLedger(handle.db, seededOrgId);
    expect(verification.ok).toBe(true);
    expect(verification.verifiedReceipts).toBeGreaterThan(5);
  });

  test("Failure paths: Uniswap v4 hook 422 reverts and External Guest 403 isolation", async () => {
    const ownerRouter = createRouterForUser(handle.db, keyWrapper, ownerUser);
    const guestRouter = createRouterForUser(handle.db, keyWrapper, guestUser);

    const missingSl = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/uniswap/swap`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        agentEns: "ada.dopa.eth",
        pair: "ETH/USDC",
        notionalUsd: 400,
        slippageBps: 15,
        stopLossBound: false,
      }),
    });
    expect(missingSl.status).toBe(422);
    expect(((await missingSl.json()) as { code: string }).code).toBe("MISSING_STOP_LOSS_BOUND");

    const badSlippage = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/uniswap/swap`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        agentEns: "ada.dopa.eth",
        pair: "ETH/USDC",
        notionalUsd: 400,
        slippageBps: 90,
        stopLossBound: true,
      }),
    });
    expect(badSlippage.status).toBe(422);
    expect(((await badSlippage.json()) as { code: string }).code).toBe("ENS_SLIPPAGE_EXCEEDED");

    const overCap = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/uniswap/swap`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        agentEns: "ada.dopa.eth",
        pair: "ETH/USDC",
        notionalUsd: 9500,
        slippageBps: 20,
        stopLossBound: true,
      }),
    });
    expect(overCap.status).toBe(422);
    expect(((await overCap.json()) as { code: string }).code).toBe("ENS_NOTIONAL_CAP_EXCEEDED");

    // External guest blocked (403 FORBIDDEN_GUEST) on all mutating endpoints
    for (const ep of [
      { path: "x402/pay", body: { agentEns: "astra.dopa.eth", amountSats: 250 } },
      { path: "uniswap/swap", body: { agentEns: "ada.dopa.eth", pair: "ETH/USDC", notionalUsd: 100, slippageBps: 10, stopLossBound: true } },
      { path: "ens/policy", body: { ensName: "ada.dopa.eth", autoApproveUsd: 100, maxNotionalUsd: 1000, maxSlippageBps: 20, maxDailyDrawdownPct: 2 } },
      { path: "ens/namespace", body: { parentDomain: "hack.eth", network: "sepolia" } },
      { path: "ens/fleet/spawn", body: { label: "guestbot", role: "Blocked" } },
      { path: "ens/fleet/prune", body: { mode: "weakest" } },
      { path: "ens/eac", body: { action: "set", ensName: "ada.dopa.eth", roles: [] } },
      { path: "ens/records", body: { ensName: "ada.dopa.eth", agentContext: "blocked" } },
      { path: "ens/sync", body: { targetEns: "ada.dopa.eth", resolveName: "ens.eth", network: "mainnet" } },
      { path: "hedera/tx", body: { kind: "fee", amountUsd: 10, memo: "guest probe" } },
    ]) {
      const guestRes = await guestRouter.request(`/organizations/${seededOrgId}/zen/markets/${ep.path}`, {
        method: "POST",
        headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
        body: JSON.stringify(ep.body),
      });
      expect(guestRes.status).toBe(403);
      expect(((await guestRes.json()) as { code: string }).code).toBe("FORBIDDEN_GUEST");
    }
  });

  test("ENSv2 fleet spawn/prune, EAC role delegation & swap gating, ENSIP 25/26/28/31, and live A2A/MCP discovery", async () => {
    const ownerRouter = createRouterForUser(handle.db, keyWrapper, ownerUser);

    // 1. Spawn new bot subname arb.dopa.eth
    const spawnRes = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/ens/fleet/spawn`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        label: "arb",
        role: "Cross-DEX Arbitrage Bot",
        autoApproveUsd: 350,
        maxNotionalUsd: 3000,
        maxSlippageBps: 20,
        roles: ["ROLE_EXECUTE_SWAP", "ROLE_SET_TEXT"],
      }),
    });
    expect(spawnRes.status).toBe(200);
    const spawnJson = (await spawnRes.json()) as {
      ok: boolean;
      policy: {
        ensName: string;
        namehash: string;
        walletAddress: `0x${string}`;
        eac: { roles: string[]; roleBitmapHex: string; lastCalldata: string };
        ensip25: { textKey: string; value: string };
        ensip26: { a2aEndpoint: string; mcpEndpoint: string };
        ensip28: { ownedAccounts: Array<{ address: `0x${string}`; consentMessage: string; signature: `0x${string}`; verified: boolean }> };
        ensip31: { encodedHex: string; preferences: Array<{ assetSymbol: string }> };
      };
    };
    const arb = spawnJson.policy;
    expect(arb.ensName).toBe("arb.dopa.eth");
    expect(arb.namehash).toStartWith("0x");
    expect(arb.ensip25.textKey).toStartWith("agent-registration[0x00010000");
    expect(arb.ensip25.value).toBe("1");
    expect(arb.ensip31.encodedHex).toStartWith("0x");
    expect(arb.ensip31.preferences[0]?.assetSymbol).toBe("USDC");

    // Verify ENSIP-28 EIP-191 signature cryptographically using viem
    const owned = arb.ensip28.ownedAccounts[0]!;
    expect(owned.verified).toBe(true);
    const sigValid = await verifyMessage({
      address: owned.address,
      message: owned.consentMessage,
      signature: owned.signature,
    });
    expect(sigValid).toBe(true);

    // 2. Agent-to-agent EAC delegation: lia.dopa.eth (has ROLE_PAY_X402 admin) delegates to arb.dopa.eth
    const delOk = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/ens/eac`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        action: "delegate",
        fromEns: "lia.dopa.eth",
        toEns: "arb.dopa.eth",
        role: "ROLE_PAY_X402",
      }),
    });
    expect(delOk.status).toBe(200);
    const delJson = (await delOk.json()) as { policy: { eac: { roles: string[]; lastCalldata: string } } };
    expect(delJson.policy.eac.roles).toContain("ROLE_PAY_X402");
    expect(delJson.policy.eac.lastCalldata).toStartWith("0x");

    // Failure path: ada.dopa.eth has NO admin roles so delegating fails with 403 ENS_EAC_DELEGATION_DENIED
    const delDenied = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/ens/eac`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        action: "delegate",
        fromEns: "ada.dopa.eth",
        toEns: "arb.dopa.eth",
        role: "ROLE_TREASURY_SPEND",
      }),
    });
    expect(delDenied.status).toBe(403);
    expect(((await delDenied.json()) as { code: string }).code).toBe("ENS_EAC_DELEGATION_DENIED");

    // 3. Public ENSIP-26 A2A & MCP endpoints reflect live EAC permissions
    const pubRouter = new Hono();
    zenModule.registerRoutes!(
      pubRouter as unknown as Parameters<NonNullable<typeof zenModule.registerRoutes>>[0],
      { db: handle.db, adapters: { keyWrapper } } as unknown as Parameters<NonNullable<typeof zenModule.registerRoutes>>[1],
    );
    const a2aRes = await pubRouter.request("/markets/ens/agent/arb.dopa.eth/a2a");
    expect(a2aRes.status).toBe(200);
    const a2aJson = (await a2aRes.json()) as { protocol: string; ensName: string; eacPermissions: { roles: string[] } };
    expect(a2aJson.protocol).toBe("A2A/1.0");
    expect(a2aJson.ensName).toBe("arb.dopa.eth");
    expect(a2aJson.eacPermissions.roles).toContain("ROLE_PAY_X402");

    const mcpRes = await pubRouter.request("/markets/ens/agent/arb.dopa.eth/mcp");
    expect(mcpRes.status).toBe(200);
    const mcpJson = (await mcpRes.json()) as { tools: Array<{ name: string }> };
    expect(mcpJson.tools.some((t) => t.name === "dopa_uniswap_v4_swap")).toBe(true);
    expect(mcpJson.tools.some((t) => t.name === "dopa_tachi_x402_pay")).toBe(true);

    // 4. Failure path: bad ENSIP-28 consent signature fails closed (422 INVALID_CONSENT_SIGNATURE)
    const legitSigned = await signOwnedAccountConsent({ ensName: "arb.dopa.eth", chainId: 11155111, seed: "extra-wallet" });
    const badConsentRes = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/ens/records`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        ensName: "arb.dopa.eth",
        ownedAccount: {
          address: legitSigned.address,
          chainId: 11155111,
          signature: "0x" + "11".repeat(65),
        },
      }),
    });
    expect(badConsentRes.status).toBe(422);
    expect(((await badConsentRes.json()) as { code: string }).code).toBe("INVALID_CONSENT_SIGNATURE");

    // 5. EAC enforcement on swap: revoke ROLE_EXECUTE_SWAP -> swap blocked (422 ENS_EAC_ROLE_MISSING)
    const revokeRes = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/ens/eac`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        action: "set",
        ensName: "arb.dopa.eth",
        roles: ["ROLE_SET_TEXT"],
      }),
    });
    expect(revokeRes.status).toBe(200);

    const blockedSwap = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/uniswap/swap`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        agentEns: "arb.dopa.eth",
        pair: "ETH/USDC",
        notionalUsd: 200,
        slippageBps: 10,
        stopLossBound: true,
      }),
    });
    expect(blockedSwap.status).toBe(422);
    expect(((await blockedSwap.json()) as { code: string }).code).toBe("ENS_EAC_ROLE_MISSING");

    // 6. Prune bot -> revokes all roles and fails future swaps (422 ENS_AGENT_PRUNED)
    const pruneRes = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/ens/fleet/prune`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({ mode: "specific", ensName: "arb.dopa.eth" }),
    });
    expect(pruneRes.status).toBe(200);

    const prunedSwap = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/uniswap/swap`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({
        agentEns: "arb.dopa.eth",
        pair: "ETH/USDC",
        notionalUsd: 200,
        slippageBps: 10,
        stopLossBound: true,
      }),
    });
    expect(prunedSwap.status).toBe(422);
    expect(((await prunedSwap.json()) as { code: string }).code).toBe("ENS_AGENT_PRUNED");
  });

  test("ETHGlobal Hackathon Discord categories, channels, idempotency, and private vault isolation", async () => {
    const categories = await handle.db
      .select()
      .from(schema.channelCategories)
      .where(eq(schema.channelCategories.orgId, seededOrgId));
    const orderedCats = [...categories].sort((a, b) => a.position - b.position).map((c) => c.name);
    expect(orderedCats).toEqual([
      "ETHGlobal Info",
      "Agentic Markets Tracks",
      "Build & War Room",
      "Submission & Judges",
    ]);

    const catById = new Map(categories.map((c) => [c.id, c.name]));
    const activeChannels = await handle.db
      .select()
      .from(schema.channels)
      .where(
        and(
          eq(schema.channels.orgId, seededOrgId),
          eq(schema.channels.kind, "channel"),
          isNull(schema.channels.deletedAt),
        ),
      );

    const names = activeChannels.map((c) => c.name);
    for (const legacy of ["release-2-4", "ops-triage", "zen-architecture", "exec-security", "client-shared"]) {
      expect(names).not.toContain(legacy);
    }

    const expectedByCat = new Map<string, string>([
      ["announcements", "ETHGlobal Info"],
      ["general", "ETHGlobal Info"],
      ["rules-and-bounties", "ETHGlobal Info"],
      ["ensv2-agents", "Agentic Markets Tracks"],
      ["uniswap-v4-hooks", "Agentic Markets Tracks"],
      ["hedera-treasury", "Agentic Markets Tracks"],
      ["tachi-btc-x402", "Agentic Markets Tracks"],
      ["ship-log", "Build & War Room"],
      ["mentor-help", "Build & War Room"],
      ["agent-architecture", "Build & War Room"],
      ["demo-showcase", "Submission & Judges"],
      ["treasury-keys-vault", "Submission & Judges"],
    ]);
    for (const [channelName, catName] of expectedByCat.entries()) {
      const ch = activeChannels.find((c) => c.name === channelName);
      expect(ch).toBeDefined();
      expect(catById.get(ch!.categoryId ?? "")).toBe(catName);
    }

    const ensChannel = activeChannels.find((c) => c.name === "ensv2-agents")!;
    const [beforeEnsMsgs] = await handle.db
      .select({ total: count() })
      .from(schema.messages)
      .where(and(eq(schema.messages.orgId, seededOrgId), eq(schema.messages.channelId, ensChannel.id)));

    // Re-running must be strictly idempotent (zero duplicate categories, channels, or messages)
    await ensureEthGlobalDiscordChannels(handle.db, seededOrgId);

    const afterCategories = await handle.db
      .select()
      .from(schema.channelCategories)
      .where(eq(schema.channelCategories.orgId, seededOrgId));
    const afterChannels = await handle.db
      .select()
      .from(schema.channels)
      .where(
        and(
          eq(schema.channels.orgId, seededOrgId),
          eq(schema.channels.kind, "channel"),
          isNull(schema.channels.deletedAt),
        ),
      );
    const [afterEnsMsgs] = await handle.db
      .select({ total: count() })
      .from(schema.messages)
      .where(and(eq(schema.messages.orgId, seededOrgId), eq(schema.messages.channelId, ensChannel.id)));

    expect(afterCategories.length).toBe(categories.length);
    expect(afterChannels.length).toBe(activeChannels.length);
    expect(afterEnsMsgs?.total ?? 0).toBe(beforeEnsMsgs?.total ?? 0);
    expect(afterEnsMsgs?.total ?? 0).toBeGreaterThanOrEqual(2);

    // Failure / isolation check: guest sees #demo-showcase ONLY, never #treasury-keys-vault or #ensv2-agents
    const guestMemberships = await handle.db
      .select({ channelId: schema.channelMembers.channelId })
      .from(schema.channelMembers)
      .where(and(eq(schema.channelMembers.orgId, seededOrgId), eq(schema.channelMembers.userId, guestUser.id)));
    const guestChanIds = new Set(guestMemberships.map((m) => m.channelId));
    const showcaseCh = activeChannels.find((c) => c.name === "demo-showcase")!;
    const vaultCh = activeChannels.find((c) => c.name === "treasury-keys-vault")!;

    expect(guestChanIds.has(showcaseCh.id)).toBe(true);
    expect(guestChanIds.has(vaultCh.id)).toBe(false);
    expect(guestChanIds.has(ensChannel.id)).toBe(false);
  });

  test("ETHGlobal Drive artifacts migration, idempotency, zero-ergo content, and guest isolation", async () => {
    const driveRows = await handle.db
      .select({
        id: schema.artifacts.id,
        title: schema.artifacts.title,
        excerpt: schema.artifacts.excerpt,
        currentVersion: schema.artifacts.currentVersion,
      })
      .from(schema.artifacts)
      .where(and(eq(schema.artifacts.orgId, seededOrgId), isNull(schema.artifacts.deletedAt)));

    const titles = driveRows.map((r) => r.title);
    for (const spec of ETHGLOBAL_DRIVE_ARTIFACTS) {
      expect(titles).toContain(spec.title);
    }
    for (const r of driveRows) {
      expect(r.excerpt).not.toContain("ergo-byoc-mac-studio-01");
      expect(r.excerpt).not.toContain(".ergo-bundle");
      expect(r.excerpt).not.toContain("Figma Organization");
      expect(r.excerpt).not.toContain("#client-shared");
    }

    // Running Drive artifact migration a second time must be strictly idempotent
    await ensureEthGlobalDriveArtifacts(handle.db, seededOrgId, { keyWrapper });
    const afterRows = await handle.db
      .select({ id: schema.artifacts.id, title: schema.artifacts.title, currentVersion: schema.artifacts.currentVersion })
      .from(schema.artifacts)
      .where(and(eq(schema.artifacts.orgId, seededOrgId), isNull(schema.artifacts.deletedAt)));
    expect(afterRows.length).toBe(driveRows.length);
    for (const before of driveRows) {
      const match = afterRows.find((r) => r.id === before.id);
      expect(match?.currentVersion).toBe(before.currentVersion);
    }

    // Guest isolation: External Guest sees Judge Demo Brief, never Private Treasury Vault
    const guestVisible = await listArtifacts(handle.db, { type: "person", userId: guestUser.id }, seededOrgId, {});
    const guestTitles = guestVisible.map((a) => a.title);
    expect(guestTitles).toContain("ETHGlobal Judge Demo & Live Verification Brief");
    expect(guestTitles).not.toContain("Private Treasury Vault & Deployer Key Rotation");
  });

  test("Closed-loop ENSv2 evolution: EAC -> Uniswap v4 hook -> Hedera treasury -> prune & regrow + guest 403", async () => {
    const ownerRouter = createRouterForUser(handle.db, keyWrapper, ownerUser);
    const guestRouter = createRouterForUser(handle.db, keyWrapper, guestUser);
    const pubRouter = new Hono();
    zenModule.registerRoutes!(
      pubRouter as unknown as Parameters<NonNullable<typeof zenModule.registerRoutes>>[0],
      { db: handle.db, adapters: { keyWrapper } } as unknown as Parameters<NonNullable<typeof zenModule.registerRoutes>>[1],
    );

    const evolveRes = await ownerRouter.request(`/organizations/${seededOrgId}/zen/markets/ens/evolve`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({ regrowPrefix: "evo" }),
    });
    expect(evolveRes.status).toBe(200);
    const json = (await evolveRes.json()) as {
      ok: boolean;
      trace: {
        actorEns: string;
        executedSwap: { status: string; notionalUsd: number };
        stagedWarrant: { status: string; warrantStatus: string; notionalUsd: number };
        hederaNetDeltaUsd: number;
        hederaRunwayHours: number;
        prunedEns: string | null;
        regrownEns: string;
      };
      state: {
        ensPolicies: Record<
          string,
          {
            status: string;
            eac: { roleBitmapHex: string; roles: string[] };
            ensip26: { a2aEndpoint: string; mcpEndpoint: string };
            ensip28: { ownedAccounts: Array<{ signature: string; verified: boolean }> };
          }
        >;
      };
    };
    expect(json.ok).toBe(true);
    expect(json.trace.executedSwap.status).toBe("executed");
    expect(json.trace.stagedWarrant.status).toBe("staged_warrant");
    expect(json.trace.stagedWarrant.warrantStatus).toBe("pending");
    expect(json.trace.hederaNetDeltaUsd).toBeGreaterThan(0);
    expect(json.trace.hederaRunwayHours).toBeGreaterThan(0);
    expect(json.trace.prunedEns).toBeTruthy();
    if (json.trace.prunedEns) {
      expect(json.state.ensPolicies[json.trace.prunedEns]?.status).toBe("pruned");
      expect(json.state.ensPolicies[json.trace.prunedEns]?.eac.roleBitmapHex).toBe("0x0000000000000000");
    }

    const regrown = json.state.ensPolicies[json.trace.regrownEns];
    expect(regrown).toBeDefined();
    expect(regrown!.status).toBe("active");
    expect(regrown!.eac.roles).toContain("ROLE_EXECUTE_SWAP");
    expect(regrown!.ensip28.ownedAccounts[0]?.verified).toBe(true);

    const a2aCheck = await pubRouter.request(`/markets/ens/agent/${encodeURIComponent(json.trace.regrownEns)}/a2a`);
    expect(a2aCheck.status).toBe(200);

    // Failure path: external guest cannot trigger closed-loop evolution
    const guestDeny = await guestRouter.request(`/organizations/${seededOrgId}/zen/markets/ens/evolve`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:8790", "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(guestDeny.status).toBe(403);
    expect(((await guestDeny.json()) as { code: string }).code).toBe("FORBIDDEN_GUEST");
  });
});
