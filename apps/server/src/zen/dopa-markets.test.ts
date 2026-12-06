import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createMemoryPubSub } from "@agenteschat/adapters";
import { eq, schema } from "@agenteschat/db";
import { createTestDatabase } from "@agenteschat/db/testing";
import { createLocalKeyWrapper } from "@agenteschat/engine";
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
});
