import { type Database, rowsOf, sql } from "@agenteschat/db";
import { requirePermission } from "@agenteschat/engine";
import { z } from "zod";
import { type AppDeps, createAppRouter } from "../routes/app/context";
import { publishBridgeEvent } from "./bridge-events";
import { sha256Hex } from "./crypto";
import { appendZenReceipt, listZenReceipts, upsertPqEntity, verifyZenLedger } from "./ledger";

export type DopaAgentEns = "ada.dopa.eth" | "theo.dopa.eth" | "lia.dopa.eth" | "astra.dopa.eth";

export interface DopaEnsPolicyRecord {
  ensName: DopaAgentEns;
  handle: "ada" | "theo" | "lia" | "astra";
  role: string;
  agentId: string;
  autoApproveUsd: number;
  maxNotionalUsd: number;
  maxSlippageBps: number;
  maxDailyDrawdownPct: number;
  updatedAt: string;
}

export interface DopaUniswapSwapRecord {
  id: string;
  agentEns: DopaAgentEns;
  pair: string;
  notionalUsd: number;
  slippageBps: number;
  stopLossBound: boolean;
  status: "executed" | "staged_warrant" | "reverted";
  reasonCode: string;
  summary: string;
  receiptId: string;
  createdAt: string;
}

export interface DopaStagedWarrant {
  id: string;
  agentEns: DopaAgentEns;
  pair: string;
  notionalUsd: number;
  slippageBps: number;
  status: "pending" | "approved";
  receiptId: string;
  createdAt: string;
}

export interface DopaHcsReceiptEntry {
  seq: number;
  topicId: string;
  event: string;
  hash: string;
  amountUsd: number;
  kind: "fee" | "compute" | "swap" | "x402" | "policy";
  createdAt: string;
}

export interface DopaMarketsState {
  orgId: string;
  x402: {
    endpoint: string;
    asset: string;
    priceSats: number;
    settledCount: number;
    totalSatsPaid: number;
    lastInvoiceId: string;
    lastProof: string | null;
    lastPaidBy: DopaAgentEns;
    lastPaidAt: string | null;
  };
  uniswap: {
    hookAddress: string;
    chain: string;
    executedCount: number;
    stagedCount: number;
    revertedCount: number;
    lastStatus: "ready" | "executed" | "staged_warrant" | "reverted";
    lastReason: string;
    swaps: DopaUniswapSwapRecord[];
    warrants: DopaStagedWarrant[];
  };
  ensPolicies: Record<DopaAgentEns, DopaEnsPolicyRecord>;
  hedera: {
    htsTokenId: string;
    hcsTopicId: string;
    earnedFeesUsd: number;
    computeSpendUsd: number;
    netMarginUsd: number;
    runwayHours: number;
    hcsSeq: number;
    feed: DopaHcsReceiptEntry[];
  };
}

interface StoredProof {
  proofToken: string;
  orgId: string;
  invoiceId: string;
  agentEns: DopaAgentEns;
  amountSats: number;
  settledAt: string;
}

const orgMarketCache = new Map<string, DopaMarketsState>();
const orgMarketLocks = new Map<string, Promise<unknown>>();
const initializedMarketDbs = new WeakSet<object>();
const inMemoryProofs = new Map<string, StoredProof>();

async function withOrgMarketLock<T>(orgId: string, fn: () => Promise<T>): Promise<T> {
  const prev = orgMarketLocks.get(orgId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  orgMarketLocks.set(orgId, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (orgMarketLocks.get(orgId) === chained) {
      orgMarketLocks.delete(orgId);
    }
  }
}

export async function ensureDopaMarketTables(db: Database): Promise<void> {
  if (initializedMarketDbs.has(db as object)) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS dopa_markets_state (
      org_id TEXT PRIMARY KEY,
      state_json TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS dopa_x402_proofs (
      proof_token TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      invoice_id TEXT NOT NULL,
      agent_ens TEXT NOT NULL,
      amount_sats INTEGER NOT NULL,
      settled_at TEXT NOT NULL
    )
  `);
  initializedMarketDbs.add(db as object);
}

function roundMoney(v: number): number {
  return Math.round(v * 100) / 100;
}

function computeRunwayHours(earnedFeesUsd: number, computeSpendUsd: number): number {
  const net = earnedFeesUsd - computeSpendUsd;
  if (net <= 0) return 0;
  // Burn rate baseline of $0.11/hr compute gives ~2400h at +$264.20 margin
  return Math.max(24, Math.round(net / 0.11));
}

function recalculateHedera(hedera: DopaMarketsState["hedera"]): void {
  hedera.earnedFeesUsd = roundMoney(hedera.earnedFeesUsd);
  hedera.computeSpendUsd = roundMoney(hedera.computeSpendUsd);
  hedera.netMarginUsd = roundMoney(hedera.earnedFeesUsd - hedera.computeSpendUsd);
  hedera.runwayHours = computeRunwayHours(hedera.earnedFeesUsd, hedera.computeSpendUsd);
}

function buildSeededMarketState(orgId: string): DopaMarketsState {
  const now = new Date().toISOString();
  const initialProof = `tachi_x402_${sha256Hex(`seed-x402:${orgId}`).slice(0, 16)}`;
  const initialInvoice = `inv_${sha256Hex(`seed-inv:${orgId}`).slice(0, 10)}`;
  inMemoryProofs.set(initialProof, {
    proofToken: initialProof,
    orgId,
    invoiceId: initialInvoice,
    agentEns: "astra.dopa.eth",
    amountSats: 250,
    settledAt: now,
  });

  return {
    orgId,
    x402: {
      endpoint: "/api/markets/x402/signal",
      asset: "BTC-SATVM",
      priceSats: 250,
      settledCount: 1,
      totalSatsPaid: 250,
      lastInvoiceId: initialInvoice,
      lastProof: initialProof,
      lastPaidBy: "astra.dopa.eth",
      lastPaidAt: now,
    },
    uniswap: {
      hookAddress: "0xD09A0000000000000000000000000000000080C4",
      chain: "Unichain Sepolia / Base Sepolia",
      executedCount: 1,
      stagedCount: 1,
      revertedCount: 0,
      lastStatus: "ready",
      lastReason: "Uniswap v4 PoolManager beforeSwap policy hook verified",
      swaps: [
        {
          id: "swp_seed_01",
          agentEns: "ada.dopa.eth",
          pair: "ETH/USDC",
          notionalUsd: 420,
          slippageBps: 18,
          stopLossBound: true,
          status: "executed",
          reasonCode: "AUTONOMOUS_WITHIN_ENS_CAP",
          summary: "Autonomous ETH/USDC fill within ada.dopa.eth $500 autoApproveUsd",
          receiptId: "rcpt_seed_univ4_01",
          createdAt: now,
        },
      ],
      warrants: [
        {
          id: "war_seed_1850",
          agentEns: "lia.dopa.eth",
          pair: "ETH/USDC",
          notionalUsd: 1850,
          slippageBps: 25,
          status: "pending",
          receiptId: "rcpt_seed_univ4_02",
          createdAt: now,
        },
      ],
    },
    ensPolicies: {
      "ada.dopa.eth": {
        ensName: "ada.dopa.eth",
        handle: "ada",
        role: "Execution & Swap Engineer",
        agentId: "erc8004:8453:0x9f4a...ada1",
        autoApproveUsd: 500,
        maxNotionalUsd: 5000,
        maxSlippageBps: 35,
        maxDailyDrawdownPct: 3,
        updatedAt: now,
      },
      "theo.dopa.eth": {
        ensName: "theo.dopa.eth",
        handle: "theo",
        role: "Slippage & Hook Verifier",
        agentId: "erc8004:8453:0x4b12...the0",
        autoApproveUsd: 250,
        maxNotionalUsd: 2500,
        maxSlippageBps: 25,
        maxDailyDrawdownPct: 2,
        updatedAt: now,
      },
      "lia.dopa.eth": {
        ensName: "lia.dopa.eth",
        handle: "lia",
        role: "Risk Officer & Liquidity Desk",
        agentId: "erc8004:8453:0x7e21...lia9",
        autoApproveUsd: 1000,
        maxNotionalUsd: 10000,
        maxSlippageBps: 45,
        maxDailyDrawdownPct: 4,
        updatedAt: now,
      },
      "astra.dopa.eth": {
        ensName: "astra.dopa.eth",
        handle: "astra",
        role: "x402 Orderflow & Treasury",
        agentId: "erc8004:8453:0x3c89...ast4",
        autoApproveUsd: 300,
        maxNotionalUsd: 3500,
        maxSlippageBps: 30,
        maxDailyDrawdownPct: 2.5,
        updatedAt: now,
      },
    },
    hedera: {
      htsTokenId: "0.0.5842091",
      hcsTopicId: "0.0.5842109",
      earnedFeesUsd: 312.4,
      computeSpendUsd: 48.2,
      netMarginUsd: 264.2,
      runwayHours: 2402,
      hcsSeq: 6,
      feed: [
        {
          seq: 6,
          topicId: "0.0.5842109",
          event: "dopa.receipt_anchored · $45.00 LP Counterparty Fee",
          hash: "aad70fa951dc2e94",
          amountUsd: 45,
          kind: "fee",
          createdAt: now,
        },
        {
          seq: 5,
          topicId: "0.0.5842109",
          event: "dopa.receipt_anchored · $6.00 Compute & Inference Lease",
          hash: "ddf3490bff788f12",
          amountUsd: 6,
          kind: "compute",
          createdAt: now,
        },
        {
          seq: 4,
          topicId: "0.0.5842109",
          event: "dopa.receipt_anchored · Tachi x402 Signal Settlement",
          hash: "552dd2202e9bab44",
          amountUsd: 0.25,
          kind: "x402",
          createdAt: now,
        },
        {
          seq: 3,
          topicId: "0.0.5842109",
          event: "dopa.receipt_anchored · ENS Policy Snapshot Anchored",
          hash: "884760d550092c18",
          amountUsd: 0,
          kind: "policy",
          createdAt: now,
        },
      ],
    },
  };
}

async function persistMarketState(db: Database, orgId: string, state: DopaMarketsState): Promise<void> {
  await ensureDopaMarketTables(db);
  orgMarketCache.set(orgId, structuredClone(state));
  const encoded = JSON.stringify(state);
  await db.execute(sql`
    INSERT INTO dopa_markets_state (org_id, state_json, updated_at)
    VALUES (${orgId}, ${encoded}, now())
    ON CONFLICT (org_id) DO UPDATE
      SET state_json = EXCLUDED.state_json,
          updated_at = now()
  `);
}

export async function loadDopaMarketsState(db: Database, orgId: string): Promise<DopaMarketsState> {
  const cached = orgMarketCache.get(orgId);
  if (cached) return structuredClone(cached);
  await ensureDopaMarketTables(db);
  const rows = rowsOf<{ state_json: string }>(
    await db.execute(sql`SELECT state_json FROM dopa_markets_state WHERE org_id = ${orgId} LIMIT 1`),
  );
  if (rows[0]) {
    const parsed = JSON.parse(rows[0].state_json) as DopaMarketsState;
    orgMarketCache.set(orgId, parsed);
    if (parsed.x402.lastProof) {
      inMemoryProofs.set(parsed.x402.lastProof, {
        proofToken: parsed.x402.lastProof,
        orgId,
        invoiceId: parsed.x402.lastInvoiceId,
        agentEns: parsed.x402.lastPaidBy,
        amountSats: parsed.x402.priceSats,
        settledAt: parsed.x402.lastPaidAt ?? new Date().toISOString(),
      });
    }
    return structuredClone(parsed);
  }
  const seeded = buildSeededMarketState(orgId);
  await persistMarketState(db, orgId, seeded);
  return structuredClone(seeded);
}

async function ensureActorIdentity(
  db: Database,
  orgId: string,
  actorId: string,
  actorKind: "person" | "agent",
  displayName: string,
  roleLabel: string,
): Promise<void> {
  await upsertPqEntity(db, {
    entityId: actorId,
    orgId,
    entityKind: actorKind,
    displayName,
    roleLabel,
  });
}

function nextInvoiceId(orgId: string, seq: number): string {
  return `inv_${sha256Hex(`${orgId}:x402:${seq}:${Date.now()}`).slice(0, 12)}`;
}

async function resolveStoredProof(db: Database | undefined, proofToken: string): Promise<StoredProof | null> {
  const mem = inMemoryProofs.get(proofToken);
  if (mem) return mem;
  if (!db) return null;
  await ensureDopaMarketTables(db);
  const rows = rowsOf<{
    proof_token: string;
    org_id: string;
    invoice_id: string;
    agent_ens: DopaAgentEns;
    amount_sats: number;
    settled_at: string;
  }>(
    await db.execute(
      sql`SELECT proof_token, org_id, invoice_id, agent_ens, amount_sats, settled_at FROM dopa_x402_proofs WHERE proof_token = ${proofToken} LIMIT 1`,
    ),
  );
  if (!rows[0]) return null;
  const r = rows[0];
  const record: StoredProof = {
    proofToken: r.proof_token,
    orgId: r.org_id,
    invoiceId: r.invoice_id,
    agentEns: r.agent_ens,
    amountSats: r.amount_sats,
    settledAt: r.settled_at,
  };
  inMemoryProofs.set(proofToken, record);
  return record;
}

export async function verifyX402SignalRequest(
  db: Database | undefined,
  proofHeader: string | undefined,
  orgId?: string,
): Promise<
  | {
      status: 200;
      body: {
        ok: true;
        track: string;
        settledBy: DopaAgentEns;
        proofToken: string;
        invoiceId: string;
        signal: {
          pair: string;
          regime: string;
          bias: string;
          confidence: number;
          vwDelta: string;
          entryZone: string;
          stopLoss: string;
          target: string;
          settledAt: string;
        };
      };
    }
  | {
      status: 402;
      body: {
        ok: false;
        error: "PAYMENT_REQUIRED";
        protocol: "HTTP-x402";
        network: "Tachi BTC SatVM";
        amountSats: number;
        asset: "BTC-SATVM";
        invoiceId: string;
        payEndpoint: string;
        message: string;
      };
    }
> {
  const token = proofHeader?.trim();
  if (token) {
    const proof = await resolveStoredProof(db, token);
    if (proof) {
      return {
        status: 200,
        body: {
          ok: true,
          track: "Tachi BTC · HTTP x402",
          settledBy: proof.agentEns,
          proofToken: proof.proofToken,
          invoiceId: proof.invoiceId,
          signal: {
            pair: "BTC/USDC",
            regime: "ACCUMULATION",
            bias: "LONG",
            confidence: 0.87,
            vwDelta: "+412.8 BTC",
            entryZone: "$96,420 - $96,880",
            stopLoss: "$95,150",
            target: "$99,400",
            settledAt: proof.settledAt,
          },
        },
      };
    }
  }
  const invoiceId = nextInvoiceId(orgId ?? "public", 0);
  return {
    status: 402,
    body: {
      ok: false,
      error: "PAYMENT_REQUIRED",
      protocol: "HTTP-x402",
      network: "Tachi BTC SatVM",
      amountSats: 250,
      asset: "BTC-SATVM",
      invoiceId,
      payEndpoint: orgId ? `/api/app/organizations/${orgId}/zen/markets/x402/pay` : "/api/app/organizations/:orgId/zen/markets/x402/pay",
      message: "Attach a settled X-Payment-Proof header from @astra (250 sats) to unlock live orderflow telemetry.",
    },
  };
}

export async function settleX402Payment(
  db: Database,
  input: { orgId: string; agentEns: DopaAgentEns; amountSats: number; actorUserId: string; actorName: string },
) {
  return withOrgMarketLock(input.orgId, async () => {
    const state = await loadDopaMarketsState(db, input.orgId);
    const settledAt = new Date().toISOString();
    const invoiceId = nextInvoiceId(input.orgId, state.x402.settledCount + 1);
    const proofToken = `tachi_x402_${sha256Hex(`${input.orgId}:${invoiceId}:${settledAt}`).slice(0, 20)}`;

    await ensureDopaMarketTables(db);
    await db.execute(sql`
      INSERT INTO dopa_x402_proofs (proof_token, org_id, invoice_id, agent_ens, amount_sats, settled_at)
      VALUES (${proofToken}, ${input.orgId}, ${invoiceId}, ${input.agentEns}, ${input.amountSats}, ${settledAt})
      ON CONFLICT (proof_token) DO NOTHING
    `);
    inMemoryProofs.set(proofToken, {
      proofToken,
      orgId: input.orgId,
      invoiceId,
      agentEns: input.agentEns,
      amountSats: input.amountSats,
      settledAt,
    });

    const handle = input.agentEns.split(".")[0] ?? "astra";
    const actorId = `agent:${handle}`;
    await ensureActorIdentity(db, input.orgId, actorId, "agent", `@${handle}`, "x402 Autonomous Desk Agent");
    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId,
      actorKind: "agent",
      actionType: "dopa.x402_settled",
      epicRef: "ETHG-X402",
      targetRef: invoiceId,
      summary: `${input.agentEns} settled ${input.amountSats} sats for Tachi BTC orderflow telemetry (${input.actorName})`,
      payload: { invoiceId, proofToken, amountSats: input.amountSats, agentEns: input.agentEns },
    });

    state.x402.settledCount += 1;
    state.x402.totalSatsPaid += input.amountSats;
    state.x402.lastInvoiceId = invoiceId;
    state.x402.lastProof = proofToken;
    state.x402.lastPaidBy = input.agentEns;
    state.x402.lastPaidAt = settledAt;

    state.hedera.hcsSeq += 1;
    state.hedera.feed.unshift({
      seq: state.hedera.hcsSeq,
      topicId: state.hedera.hcsTopicId,
      event: `dopa.x402_settled · ${input.amountSats} sats via ${input.agentEns}`,
      hash: receipt.receiptHash.slice(0, 16),
      amountUsd: roundMoney(input.amountSats * 0.001),
      kind: "x402",
      createdAt: settledAt,
    });
    state.hedera.feed = state.hedera.feed.slice(0, 12);

    await persistMarketState(db, input.orgId, state);
    const verification = await verifyZenLedger(db, input.orgId);
    return { ok: true as const, paymentProof: proofToken, invoiceId, receiptId: receipt.receiptId, state, verification };
  });
}

export async function updateEnsAgentPolicy(
  db: Database,
  input: {
    orgId: string;
    ensName: DopaAgentEns;
    autoApproveUsd: number;
    maxNotionalUsd: number;
    maxSlippageBps: number;
    maxDailyDrawdownPct: number;
    actorUserId: string;
    actorName: string;
  },
) {
  return withOrgMarketLock(input.orgId, async () => {
    const state = await loadDopaMarketsState(db, input.orgId);
    const prev = state.ensPolicies[input.ensName];
    const now = new Date().toISOString();
    const updated: DopaEnsPolicyRecord = {
      ...prev,
      autoApproveUsd: input.autoApproveUsd,
      maxNotionalUsd: input.maxNotionalUsd,
      maxSlippageBps: input.maxSlippageBps,
      maxDailyDrawdownPct: input.maxDailyDrawdownPct,
      updatedAt: now,
    };
    state.ensPolicies[input.ensName] = updated;

    await ensureActorIdentity(db, input.orgId, input.actorUserId, "person", input.actorName, "Risk Officer");
    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "dopa.ens_policy_updated",
      epicRef: "ETHG-ENS",
      targetRef: input.ensName,
      summary: `${input.actorName} updated ENS ERC-8004 caps for ${input.ensName} (auto $${input.autoApproveUsd}, max $${input.maxNotionalUsd}, ${input.maxSlippageBps} bps)`,
      payload: updated,
    });

    state.hedera.hcsSeq += 1;
    state.hedera.feed.unshift({
      seq: state.hedera.hcsSeq,
      topicId: state.hedera.hcsTopicId,
      event: `dopa.ens_policy_updated · ${input.ensName} ($${input.autoApproveUsd}/$${input.maxNotionalUsd}, ${input.maxSlippageBps} bps)`,
      hash: receipt.receiptHash.slice(0, 16),
      amountUsd: 0,
      kind: "policy",
      createdAt: now,
    });
    state.hedera.feed = state.hedera.feed.slice(0, 12);

    await persistMarketState(db, input.orgId, state);
    const verification = await verifyZenLedger(db, input.orgId);
    return { ok: true as const, policy: updated, receiptId: receipt.receiptId, state, verification };
  });
}

export async function evaluateUniswapV4Swap(
  db: Database,
  input: {
    orgId: string;
    agentEns: DopaAgentEns;
    pair: string;
    notionalUsd: number;
    slippageBps: number;
    stopLossBound: boolean;
    actorUserId: string;
    actorName: string;
  },
) {
  return withOrgMarketLock(input.orgId, async () => {
    const state = await loadDopaMarketsState(db, input.orgId);
    const policy = state.ensPolicies[input.agentEns];
    const handle = input.agentEns.split(".")[0] ?? "ada";
    const actorId = `agent:${handle}`;
    await ensureActorIdentity(db, input.orgId, actorId, "agent", `@${handle}`, policy.role);
    const now = new Date().toISOString();

    let violationCode: "MISSING_STOP_LOSS_BOUND" | "ENS_SLIPPAGE_EXCEEDED" | "ENS_NOTIONAL_CAP_EXCEEDED" | null = null;
    let violationMsg = "";
    if (!input.stopLossBound) {
      violationCode = "MISSING_STOP_LOSS_BOUND";
      violationMsg = `DopaRiskGuardHook reverted ${input.pair}: missing mandatory stop-loss bound.`;
    } else if (input.slippageBps > policy.maxSlippageBps) {
      violationCode = "ENS_SLIPPAGE_EXCEEDED";
      violationMsg = `DopaRiskGuardHook reverted ${input.pair}: ${input.slippageBps} bps exceeds ${input.agentEns} cap (${policy.maxSlippageBps} bps).`;
    } else if (input.notionalUsd > policy.maxNotionalUsd) {
      violationCode = "ENS_NOTIONAL_CAP_EXCEEDED";
      violationMsg = `DopaRiskGuardHook reverted ${input.pair}: $${input.notionalUsd} exceeds ${input.agentEns} hard notional cap ($${policy.maxNotionalUsd}).`;
    }

    if (violationCode) {
      const receipt = await appendZenReceipt(db, {
        orgId: input.orgId,
        actorId,
        actorKind: "agent",
        actionType: "dopa.hook_reverted",
        epicRef: "ETHG-UNIV4",
        targetRef: `${input.agentEns}:${input.pair}`,
        summary: violationMsg,
        payload: { ...input, code: violationCode, policy },
      });
      state.uniswap.revertedCount += 1;
      state.uniswap.lastStatus = "reverted";
      state.uniswap.lastReason = violationMsg;
      state.uniswap.swaps.unshift({
        id: `swp_${sha256Hex(`${input.orgId}:${now}:${input.pair}`).slice(0, 10)}`,
        agentEns: input.agentEns,
        pair: input.pair,
        notionalUsd: input.notionalUsd,
        slippageBps: input.slippageBps,
        stopLossBound: input.stopLossBound,
        status: "reverted",
        reasonCode: violationCode,
        summary: violationMsg,
        receiptId: receipt.receiptId,
        createdAt: now,
      });
      state.uniswap.swaps = state.uniswap.swaps.slice(0, 10);
      await persistMarketState(db, input.orgId, state);
      const verification = await verifyZenLedger(db, input.orgId);
      return {
        ok: false as const,
        httpStatus: 422 as const,
        code: violationCode,
        message: violationMsg,
        receiptId: receipt.receiptId,
        state,
        verification,
      };
    }

    if (input.notionalUsd > policy.autoApproveUsd) {
      const summary = `Staged warrant for ${input.pair} ($${input.notionalUsd}) above ${input.agentEns} auto-approve cap ($${policy.autoApproveUsd}).`;
      const receipt = await appendZenReceipt(db, {
        orgId: input.orgId,
        actorId,
        actorKind: "agent",
        actionType: "dopa.swap_staged",
        epicRef: "ETHG-UNIV4",
        targetRef: `${input.agentEns}:${input.pair}`,
        summary,
        payload: { ...input, autoApproveUsd: policy.autoApproveUsd },
      });
      const warrant: DopaStagedWarrant = {
        id: `war_${sha256Hex(`${input.orgId}:war:${now}:${input.notionalUsd}`).slice(0, 10)}`,
        agentEns: input.agentEns,
        pair: input.pair,
        notionalUsd: input.notionalUsd,
        slippageBps: input.slippageBps,
        status: "pending",
        receiptId: receipt.receiptId,
        createdAt: now,
      };
      state.uniswap.stagedCount += 1;
      state.uniswap.lastStatus = "staged_warrant";
      state.uniswap.lastReason = summary;
      state.uniswap.warrants.unshift(warrant);
      state.uniswap.warrants = state.uniswap.warrants.slice(0, 8);
      state.uniswap.swaps.unshift({
        id: `swp_${sha256Hex(`${input.orgId}:${now}:stg`).slice(0, 10)}`,
        agentEns: input.agentEns,
        pair: input.pair,
        notionalUsd: input.notionalUsd,
        slippageBps: input.slippageBps,
        stopLossBound: input.stopLossBound,
        status: "staged_warrant",
        reasonCode: "HUMAN_WARRANT_REQUIRED",
        summary,
        receiptId: receipt.receiptId,
        createdAt: now,
      });
      state.uniswap.swaps = state.uniswap.swaps.slice(0, 10);
      await persistMarketState(db, input.orgId, state);
      const verification = await verifyZenLedger(db, input.orgId);
      return {
        ok: true as const,
        status: "staged_warrant" as const,
        warrant,
        receiptId: receipt.receiptId,
        state,
        verification,
      };
    }

    const summary = `Executed autonomous Uniswap v4 swap ${input.pair} ($${input.notionalUsd}, ${input.slippageBps} bps) via ${input.agentEns}`;
    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId,
      actorKind: "agent",
      actionType: "dopa.swap_executed",
      epicRef: "ETHG-UNIV4",
      targetRef: `${input.agentEns}:${input.pair}`,
      summary,
      payload: { ...input, feeEarnedUsd: 18.5 },
    });
    const swap: DopaUniswapSwapRecord = {
      id: `swp_${sha256Hex(`${input.orgId}:${now}:ok`).slice(0, 10)}`,
      agentEns: input.agentEns,
      pair: input.pair,
      notionalUsd: input.notionalUsd,
      slippageBps: input.slippageBps,
      stopLossBound: input.stopLossBound,
      status: "executed",
      reasonCode: "AUTONOMOUS_WITHIN_ENS_CAP",
      summary,
      receiptId: receipt.receiptId,
      createdAt: now,
    };
    state.uniswap.executedCount += 1;
    state.uniswap.lastStatus = "executed";
    state.uniswap.lastReason = summary;
    state.uniswap.swaps.unshift(swap);
    state.uniswap.swaps = state.uniswap.swaps.slice(0, 10);

    state.hedera.earnedFeesUsd += 18.5;
    recalculateHedera(state.hedera);
    state.hedera.hcsSeq += 1;
    state.hedera.feed.unshift({
      seq: state.hedera.hcsSeq,
      topicId: state.hedera.hcsTopicId,
      event: `dopa.swap_executed · ${input.pair} ($18.50 fee earned)`,
      hash: receipt.receiptHash.slice(0, 16),
      amountUsd: 18.5,
      kind: "swap",
      createdAt: now,
    });
    state.hedera.feed = state.hedera.feed.slice(0, 12);

    await persistMarketState(db, input.orgId, state);
    const verification = await verifyZenLedger(db, input.orgId);
    return {
      ok: true as const,
      status: "executed" as const,
      swap,
      receiptId: receipt.receiptId,
      state,
      verification,
    };
  });
}

export async function recordHederaTreasuryTx(
  db: Database,
  input: {
    orgId: string;
    kind: "fee" | "compute";
    amountUsd: number;
    memo: string;
    actorUserId: string;
    actorName: string;
  },
) {
  return withOrgMarketLock(input.orgId, async () => {
    const state = await loadDopaMarketsState(db, input.orgId);
    const now = new Date().toISOString();
    if (input.kind === "fee") {
      state.hedera.earnedFeesUsd += input.amountUsd;
    } else {
      state.hedera.computeSpendUsd += input.amountUsd;
    }
    recalculateHedera(state.hedera);

    await ensureActorIdentity(db, input.orgId, input.actorUserId, "person", input.actorName, "Treasury Operator");
    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "dopa.hedera_treasury_tx",
      epicRef: "ETHG-HEDERA",
      targetRef: state.hedera.htsTokenId,
      summary: `${input.actorName} recorded Hedera ${input.kind === "fee" ? "+Fee" : "-Compute"} $${input.amountUsd.toFixed(2)}: ${input.memo}`,
      payload: { kind: input.kind, amountUsd: input.amountUsd, memo: input.memo, htsTokenId: state.hedera.htsTokenId },
    });

    state.hedera.hcsSeq += 1;
    state.hedera.feed.unshift({
      seq: state.hedera.hcsSeq,
      topicId: state.hedera.hcsTopicId,
      event: `dopa.receipt_anchored · ${input.kind === "fee" ? `+$${input.amountUsd.toFixed(2)}` : `-$${input.amountUsd.toFixed(2)}`} ${input.memo}`,
      hash: receipt.receiptHash.slice(0, 16),
      amountUsd: input.amountUsd,
      kind: input.kind,
      createdAt: now,
    });
    state.hedera.feed = state.hedera.feed.slice(0, 12);

    await persistMarketState(db, input.orgId, state);
    const verification = await verifyZenLedger(db, input.orgId);
    return { ok: true as const, hcsSeq: state.hedera.hcsSeq, receiptId: receipt.receiptId, state, verification };
  });
}

const agentEnsSchema = z.enum(["ada.dopa.eth", "theo.dopa.eth", "lia.dopa.eth", "astra.dopa.eth"]);

export function registerDopaMarketAppRoutes(
  app: ReturnType<typeof createAppRouter>,
  deps: AppDeps,
  ensureNonGuest: (db: AppDeps["db"], userId: string, orgId: string) => Promise<boolean>,
) {
  app.get("/organizations/:orgId/zen/markets/state", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    await requirePermission(deps.db, user.id, orgId, "read");
    const [state, verification, receipts] = await Promise.all([
      loadDopaMarketsState(deps.db, orgId),
      verifyZenLedger(deps.db, orgId),
      listZenReceipts(deps.db, orgId, 16),
    ]);
    return c.json({ state, verification, receipts });
  });

  app.post("/organizations/:orgId/zen/markets/x402/pay", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuest(deps.db, user.id, orgId))) {
      return c.json(
        {
          ok: false,
          code: "FORBIDDEN_GUEST",
          message: "External guests have read-only access and cannot settle x402 payments.",
        },
        403,
      );
    }
    const raw = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({
        agentEns: agentEnsSchema.default("astra.dopa.eth"),
        amountSats: z.number().int().min(1).max(100000).default(250),
      })
      .parse(raw);

    const res = await settleX402Payment(deps.db, {
      orgId,
      agentEns: parsed.agentEns,
      amountSats: parsed.amountSats,
      actorUserId: user.id,
      actorName: user.name,
    });
    publishBridgeEvent(orgId, "dopa_markets_updated", { track: "x402", invoiceId: res.invoiceId });
    return c.json(res);
  });

  app.post("/organizations/:orgId/zen/markets/uniswap/swap", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuest(deps.db, user.id, orgId))) {
      return c.json(
        {
          ok: false,
          code: "FORBIDDEN_GUEST",
          message: "External guests have read-only access and cannot execute Uniswap swaps.",
        },
        403,
      );
    }
    const raw = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({
        agentEns: agentEnsSchema.default("ada.dopa.eth"),
        pair: z.string().min(3).max(32).default("ETH/USDC"),
        notionalUsd: z.number().positive().max(1000000),
        slippageBps: z.number().min(0).max(5000),
        stopLossBound: z.boolean().default(true),
      })
      .parse(raw);

    const res = await evaluateUniswapV4Swap(deps.db, {
      orgId,
      ...parsed,
      actorUserId: user.id,
      actorName: user.name,
    });
    publishBridgeEvent(orgId, "dopa_markets_updated", { track: "uniswap", ok: res.ok });
    if (!res.ok) {
      return c.json(res, 422);
    }
    return c.json(res);
  });

  app.post("/organizations/:orgId/zen/markets/ens/policy", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuest(deps.db, user.id, orgId))) {
      return c.json(
        {
          ok: false,
          code: "FORBIDDEN_GUEST",
          message: "External guests have read-only access and cannot modify ENS policies.",
        },
        403,
      );
    }
    const raw = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({
        ensName: agentEnsSchema,
        autoApproveUsd: z.number().min(0).max(500000),
        maxNotionalUsd: z.number().positive().max(1000000),
        maxSlippageBps: z.number().int().min(1).max(500),
        maxDailyDrawdownPct: z.number().min(0.1).max(25),
      })
      .refine((v) => v.autoApproveUsd <= v.maxNotionalUsd, {
        message: "autoApproveUsd cannot exceed maxNotionalUsd",
      })
      .parse(raw);

    const res = await updateEnsAgentPolicy(deps.db, {
      orgId,
      ...parsed,
      actorUserId: user.id,
      actorName: user.name,
    });
    publishBridgeEvent(orgId, "dopa_markets_updated", { track: "ens", ensName: parsed.ensName });
    return c.json(res);
  });

  app.post("/organizations/:orgId/zen/markets/hedera/tx", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuest(deps.db, user.id, orgId))) {
      return c.json(
        {
          ok: false,
          code: "FORBIDDEN_GUEST",
          message: "External guests have read-only access and cannot record treasury transactions.",
        },
        403,
      );
    }
    const raw = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({
        kind: z.enum(["fee", "compute"]),
        amountUsd: z.number().positive().max(100000),
        memo: z.string().min(1).max(160),
      })
      .parse(raw);

    const res = await recordHederaTreasuryTx(deps.db, {
      orgId,
      ...parsed,
      actorUserId: user.id,
      actorName: user.name,
    });
    publishBridgeEvent(orgId, "dopa_markets_updated", { track: "hedera", hcsSeq: res.hcsSeq });
    return c.json(res);
  });
}
