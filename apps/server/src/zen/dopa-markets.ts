import { type Database, rowsOf, sql } from "@agenteschat/db";
import { requirePermission } from "@agenteschat/engine";
import type { Address, Hex } from "viem";
import { z } from "zod";
import { type AppDeps, createAppRouter } from "../routes/app/context";
import { publishBridgeEvent } from "./bridge-events";
import { sha256Hex } from "./crypto";
import {
  buildEnsip25Record,
  buildEnsip26Records,
  buildGrantRolesCalldata,
  buildRevokeRolesCalldata,
  canDelegateEacRole,
  computeNamehash,
  deriveBotAccount,
  encodeEacBitmap,
  encodeEnsip31PaymentPreferences,
  ENS_EAC_ROLES,
  ENS_UNIVERSAL_RESOLVER,
  ENSV2_SEPOLIA_USER_REGISTRY_IMPL,
  ENSV2_SEPOLIA_VERIFIABLE_FACTORY,
  type EnsEacRole,
  type Ensip25Record,
  type Ensip26Records,
  type Ensip28OwnedAccount,
  type Ensip31Bundle,
  type Ensip31PaymentPreference,
  ERC8004_REGISTRY_SEPOLIA,
  hasEacRole,
  type LiveEnsResolution,
  resolveLiveEnsName,
  signOwnedAccountConsent,
  verifyOwnedAccountConsent,
} from "./ensv2";
import { appendZenReceipt, listZenReceipts, upsertPqEntity, verifyZenLedger } from "./ledger";

export type DopaAgentEns = string;

export interface DopaEnsNamespace {
  parentDomain: string;
  network: "sepolia" | "mainnet";
  universalResolver: string;
  verifiableFactory: string;
  userRegistryImpl: string;
  subregistryNamehash: string;
  ownerAddress: string;
  updatedAt: string;
}

export interface DopaEnsPolicyRecord {
  ensName: DopaAgentEns;
  handle: string;
  role: string;
  agentId: string;
  status: "active" | "pruned";
  network: "sepolia" | "mainnet";
  namehash: string;
  walletAddress: string;
  autoApproveUsd: number;
  maxNotionalUsd: number;
  maxSlippageBps: number;
  maxDailyDrawdownPct: number;
  eac: {
    roles: EnsEacRole[];
    adminRoles: EnsEacRole[];
    roleBitmapHex: string;
    delegatedBy: string | null;
    lastCalldata: string;
    updatedAt: string;
  };
  ensip25: Ensip25Record;
  ensip26: Ensip26Records;
  ensip28: {
    ownedAccounts: Ensip28OwnedAccount[];
  };
  ensip31: Ensip31Bundle;
  fitness: {
    score: number;
    swapsExecuted: number;
    reverts: number;
    pnlUsd: number;
  };
  onchainSync?: {
    network: "sepolia" | "mainnet";
    syncedName: string;
    resolvedAddress: string | null;
    resolverAddress: string | null;
    blockNumber: string | null;
    syncedAt: string;
  };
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
  ensNamespace: DopaEnsNamespace;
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

const DEFAULT_ENSIP31_PREFERENCES: Ensip31PaymentPreference[] = [
  { chainId: 8453, chainName: "Base", assetSymbol: "USDC", tokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
  { chainId: 11155111, chainName: "Sepolia", assetSymbol: "ETH" },
  { chainId: 1, chainName: "Ethereum", assetSymbol: "USDC", tokenAddress: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" },
];

async function buildEnrichedEnsPolicy(opts: {
  orgId: string;
  handle: string;
  ensName: string;
  role: string;
  agentId?: string;
  numericId: number;
  network?: "sepolia" | "mainnet";
  autoApproveUsd: number;
  maxNotionalUsd: number;
  maxSlippageBps: number;
  maxDailyDrawdownPct: number;
  roles: EnsEacRole[];
  adminRoles: EnsEacRole[];
  delegatedBy?: string | null;
  fitness?: DopaEnsPolicyRecord["fitness"];
  updatedAt?: string;
}): Promise<DopaEnsPolicyRecord> {
  const now = opts.updatedAt ?? new Date().toISOString();
  const network = opts.network ?? "sepolia";
  const chainId = network === "mainnet" ? 1 : 11155111;
  const subNamehash = computeNamehash(opts.ensName);
  const botAccount = deriveBotAccount(`${opts.orgId}:${opts.handle}`);
  const roleBitmapHex = encodeEacBitmap(opts.roles, opts.adminRoles);
  const lastCalldata = buildGrantRolesCalldata(subNamehash, botAccount.address, roleBitmapHex);
  const owned = await signOwnedAccountConsent({
    ensName: opts.ensName,
    chainId,
    seed: `${opts.orgId}:${opts.handle}`,
  });
  const shortAddr = `${botAccount.address.slice(0, 6)}...${botAccount.address.slice(-4)}`;
  return {
    ensName: opts.ensName,
    handle: opts.handle,
    role: opts.role,
    agentId: opts.agentId ?? `erc8004:${chainId}:${shortAddr}#${opts.numericId}`,
    status: "active",
    network,
    namehash: subNamehash,
    walletAddress: botAccount.address,
    autoApproveUsd: opts.autoApproveUsd,
    maxNotionalUsd: opts.maxNotionalUsd,
    maxSlippageBps: opts.maxSlippageBps,
    maxDailyDrawdownPct: opts.maxDailyDrawdownPct,
    eac: {
      roles: [...opts.roles],
      adminRoles: [...opts.adminRoles],
      roleBitmapHex,
      delegatedBy: opts.delegatedBy ?? null,
      lastCalldata,
      updatedAt: now,
    },
    ensip25: buildEnsip25Record(chainId, ERC8004_REGISTRY_SEPOLIA, opts.numericId),
    ensip26: buildEnsip26Records({
      ensName: opts.ensName,
      role: opts.role,
      autoApproveUsd: opts.autoApproveUsd,
      maxNotionalUsd: opts.maxNotionalUsd,
    }),
    ensip28: { ownedAccounts: [owned] },
    ensip31: encodeEnsip31PaymentPreferences(DEFAULT_ENSIP31_PREFERENCES),
    fitness: opts.fitness ?? { score: 86, swapsExecuted: 0, reverts: 0, pnlUsd: 0 },
    updatedAt: now,
  };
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
  const parentDomain = "dopa.eth";
  const ownerAddr = deriveBotAccount(`${orgId}:owner`).address;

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
    ensNamespace: {
      parentDomain,
      network: "sepolia",
      universalResolver: ENS_UNIVERSAL_RESOLVER,
      verifiableFactory: ENSV2_SEPOLIA_VERIFIABLE_FACTORY,
      userRegistryImpl: ENSV2_SEPOLIA_USER_REGISTRY_IMPL,
      subregistryNamehash: computeNamehash(parentDomain),
      ownerAddress: ownerAddr,
      updatedAt: now,
    },
    ensPolicies: {
      "ada.dopa.eth": {
        ensName: "ada.dopa.eth",
        handle: "ada",
        role: "Execution & Swap Engineer",
        agentId: "erc8004:11155111:0x9f4a...ada1#101",
        status: "active",
        network: "sepolia",
        namehash: computeNamehash("ada.dopa.eth"),
        walletAddress: deriveBotAccount(`${orgId}:ada`).address,
        autoApproveUsd: 500,
        maxNotionalUsd: 5000,
        maxSlippageBps: 35,
        maxDailyDrawdownPct: 3,
        eac: {
          roles: ["ROLE_EXECUTE_SWAP", "ROLE_SET_TEXT"],
          adminRoles: [],
          roleBitmapHex: encodeEacBitmap(["ROLE_EXECUTE_SWAP", "ROLE_SET_TEXT"]),
          delegatedBy: "lia.dopa.eth",
          lastCalldata: buildGrantRolesCalldata(
            computeNamehash("ada.dopa.eth"),
            deriveBotAccount(`${orgId}:ada`).address,
            encodeEacBitmap(["ROLE_EXECUTE_SWAP", "ROLE_SET_TEXT"]),
          ),
          updatedAt: now,
        },
        ensip25: buildEnsip25Record(11155111, ERC8004_REGISTRY_SEPOLIA, 101),
        ensip26: buildEnsip26Records({
          ensName: "ada.dopa.eth",
          role: "Execution & Swap Engineer",
          autoApproveUsd: 500,
          maxNotionalUsd: 5000,
        }),
        ensip28: { ownedAccounts: [] },
        ensip31: encodeEnsip31PaymentPreferences(DEFAULT_ENSIP31_PREFERENCES),
        fitness: { score: 92, swapsExecuted: 1, reverts: 0, pnlUsd: 18.5 },
        updatedAt: now,
      },
      "theo.dopa.eth": {
        ensName: "theo.dopa.eth",
        handle: "theo",
        role: "Slippage & Hook Verifier",
        agentId: "erc8004:11155111:0x4b12...the0#102",
        status: "active",
        network: "sepolia",
        namehash: computeNamehash("theo.dopa.eth"),
        walletAddress: deriveBotAccount(`${orgId}:theo`).address,
        autoApproveUsd: 250,
        maxNotionalUsd: 2500,
        maxSlippageBps: 25,
        maxDailyDrawdownPct: 2,
        eac: {
          roles: ["ROLE_SET_TEXT", "ROLE_SET_RESOLVER"],
          adminRoles: ["ROLE_SET_TEXT"],
          roleBitmapHex: encodeEacBitmap(["ROLE_SET_TEXT", "ROLE_SET_RESOLVER"], ["ROLE_SET_TEXT"]),
          delegatedBy: "lia.dopa.eth",
          lastCalldata: buildGrantRolesCalldata(
            computeNamehash("theo.dopa.eth"),
            deriveBotAccount(`${orgId}:theo`).address,
            encodeEacBitmap(["ROLE_SET_TEXT", "ROLE_SET_RESOLVER"], ["ROLE_SET_TEXT"]),
          ),
          updatedAt: now,
        },
        ensip25: buildEnsip25Record(11155111, ERC8004_REGISTRY_SEPOLIA, 102),
        ensip26: buildEnsip26Records({
          ensName: "theo.dopa.eth",
          role: "Slippage & Hook Verifier",
          autoApproveUsd: 250,
          maxNotionalUsd: 2500,
        }),
        ensip28: { ownedAccounts: [] },
        ensip31: encodeEnsip31PaymentPreferences(DEFAULT_ENSIP31_PREFERENCES),
        fitness: { score: 88, swapsExecuted: 0, reverts: 0, pnlUsd: 0 },
        updatedAt: now,
      },
      "lia.dopa.eth": {
        ensName: "lia.dopa.eth",
        handle: "lia",
        role: "Risk Officer & Liquidity Desk",
        agentId: "erc8004:11155111:0x7e21...lia9#103",
        status: "active",
        network: "sepolia",
        namehash: computeNamehash("lia.dopa.eth"),
        walletAddress: deriveBotAccount(`${orgId}:lia`).address,
        autoApproveUsd: 1000,
        maxNotionalUsd: 10000,
        maxSlippageBps: 45,
        maxDailyDrawdownPct: 4,
        eac: {
          roles: ["ROLE_REGISTRAR", "ROLE_SET_TEXT", "ROLE_EXECUTE_SWAP", "ROLE_PAY_X402", "ROLE_TREASURY_SPEND"],
          adminRoles: ["ROLE_REGISTRAR", "ROLE_SET_TEXT", "ROLE_EXECUTE_SWAP", "ROLE_PAY_X402", "ROLE_TREASURY_SPEND"],
          roleBitmapHex: encodeEacBitmap(
            ["ROLE_REGISTRAR", "ROLE_SET_TEXT", "ROLE_EXECUTE_SWAP", "ROLE_PAY_X402", "ROLE_TREASURY_SPEND"],
            ["ROLE_REGISTRAR", "ROLE_SET_TEXT", "ROLE_EXECUTE_SWAP", "ROLE_PAY_X402", "ROLE_TREASURY_SPEND"],
          ),
          delegatedBy: null,
          lastCalldata: buildGrantRolesCalldata(
            computeNamehash("lia.dopa.eth"),
            deriveBotAccount(`${orgId}:lia`).address,
            encodeEacBitmap(
              ["ROLE_REGISTRAR", "ROLE_SET_TEXT", "ROLE_EXECUTE_SWAP", "ROLE_PAY_X402", "ROLE_TREASURY_SPEND"],
              ["ROLE_REGISTRAR", "ROLE_SET_TEXT", "ROLE_EXECUTE_SWAP", "ROLE_PAY_X402", "ROLE_TREASURY_SPEND"],
            ),
          ),
          updatedAt: now,
        },
        ensip25: buildEnsip25Record(11155111, ERC8004_REGISTRY_SEPOLIA, 103),
        ensip26: buildEnsip26Records({
          ensName: "lia.dopa.eth",
          role: "Risk Officer & Liquidity Desk",
          autoApproveUsd: 1000,
          maxNotionalUsd: 10000,
        }),
        ensip28: { ownedAccounts: [] },
        ensip31: encodeEnsip31PaymentPreferences(DEFAULT_ENSIP31_PREFERENCES),
        fitness: { score: 96, swapsExecuted: 0, reverts: 0, pnlUsd: 45 },
        updatedAt: now,
      },
      "astra.dopa.eth": {
        ensName: "astra.dopa.eth",
        handle: "astra",
        role: "x402 Orderflow & Treasury",
        agentId: "erc8004:11155111:0x3c89...ast4#104",
        status: "active",
        network: "sepolia",
        namehash: computeNamehash("astra.dopa.eth"),
        walletAddress: deriveBotAccount(`${orgId}:astra`).address,
        autoApproveUsd: 300,
        maxNotionalUsd: 3500,
        maxSlippageBps: 30,
        maxDailyDrawdownPct: 2.5,
        eac: {
          roles: ["ROLE_PAY_X402", "ROLE_TREASURY_SPEND"],
          adminRoles: ["ROLE_PAY_X402"],
          roleBitmapHex: encodeEacBitmap(["ROLE_PAY_X402", "ROLE_TREASURY_SPEND"], ["ROLE_PAY_X402"]),
          delegatedBy: "lia.dopa.eth",
          lastCalldata: buildGrantRolesCalldata(
            computeNamehash("astra.dopa.eth"),
            deriveBotAccount(`${orgId}:astra`).address,
            encodeEacBitmap(["ROLE_PAY_X402", "ROLE_TREASURY_SPEND"], ["ROLE_PAY_X402"]),
          ),
          updatedAt: now,
        },
        ensip25: buildEnsip25Record(11155111, ERC8004_REGISTRY_SEPOLIA, 104),
        ensip26: buildEnsip26Records({
          ensName: "astra.dopa.eth",
          role: "x402 Orderflow & Treasury",
          autoApproveUsd: 300,
          maxNotionalUsd: 3500,
        }),
        ensip28: { ownedAccounts: [] },
        ensip31: encodeEnsip31PaymentPreferences(DEFAULT_ENSIP31_PREFERENCES),
        fitness: { score: 84, swapsExecuted: 0, reverts: 0, pnlUsd: 0 },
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

async function hydrateEnsState(orgId: string, state: DopaMarketsState): Promise<boolean> {
  let dirty = false;
  const defaults = buildSeededMarketState(orgId);
  if (!state.ensNamespace) {
    state.ensNamespace = defaults.ensNamespace;
    dirty = true;
  }
  const numericByHandle: Record<string, number> = { ada: 101, theo: 102, lia: 103, astra: 104 };
  let idx = 105;
  for (const [key, pol] of Object.entries(state.ensPolicies)) {
    const seed = defaults.ensPolicies[key] ?? defaults.ensPolicies["ada.dopa.eth"];
    const numericId = numericByHandle[pol.handle] ?? idx++;
    if (!pol.status || !pol.eac || !pol.ensip25 || !pol.ensip26 || !pol.ensip31 || !pol.fitness || !pol.walletAddress) {
      const rebuilt = await buildEnrichedEnsPolicy({
        orgId,
        handle: pol.handle,
        ensName: pol.ensName,
        role: pol.role,
        agentId: pol.agentId,
        numericId,
        network: pol.network ?? state.ensNamespace.network,
        autoApproveUsd: pol.autoApproveUsd,
        maxNotionalUsd: pol.maxNotionalUsd,
        maxSlippageBps: pol.maxSlippageBps,
        maxDailyDrawdownPct: pol.maxDailyDrawdownPct,
        roles: seed?.eac.roles ?? ["ROLE_SET_TEXT", "ROLE_EXECUTE_SWAP"],
        adminRoles: seed?.eac.adminRoles ?? [],
        delegatedBy: seed?.eac.delegatedBy ?? null,
        fitness: pol.fitness ?? seed?.fitness,
        updatedAt: pol.updatedAt,
      });
      state.ensPolicies[key] = rebuilt;
      dirty = true;
    } else if (!pol.ensip28 || pol.ensip28.ownedAccounts.length === 0) {
      const chainId = (pol.network ?? "sepolia") === "mainnet" ? 1 : 11155111;
      const signed = await signOwnedAccountConsent({
        ensName: pol.ensName,
        chainId,
        seed: `${orgId}:${pol.handle}`,
      });
      pol.ensip28 = { ownedAccounts: [signed] };
      dirty = true;
    }
  }
  return dirty;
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
    const dirty = await hydrateEnsState(orgId, parsed);
    if (dirty) {
      await persistMarketState(db, orgId, parsed);
    } else {
      orgMarketCache.set(orgId, parsed);
    }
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
  await hydrateEnsState(orgId, seeded);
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
    const policy = state.ensPolicies[input.agentEns];
    if (!policy) {
      return {
        ok: false as const,
        httpStatus: 422 as const,
        code: "ENS_AGENT_UNKNOWN",
        message: `Unknown ENS agent ${input.agentEns}.`,
        state,
      };
    }
    if (policy.status === "pruned") {
      return {
        ok: false as const,
        httpStatus: 422 as const,
        code: "ENS_AGENT_PRUNED",
        message: `Agent ${input.agentEns} has been pruned from the fleet and cannot settle x402 payments.`,
        state,
      };
    }
    if (!hasEacRole(policy.eac.roleBitmapHex, "ROLE_PAY_X402")) {
      return {
        ok: false as const,
        httpStatus: 422 as const,
        code: "ENS_EAC_ROLE_MISSING",
        message: `ENSv2 EAC blocked x402 settlement: ${input.agentEns} lacks ROLE_PAY_X402.`,
        state,
      };
    }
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
    if (!prev) {
      throw new Error(`Unknown ENS agent ${input.ensName}`);
    }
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
    if (!policy) {
      return {
        ok: false as const,
        httpStatus: 422 as const,
        code: "ENS_AGENT_UNKNOWN",
        message: `Unknown ENS agent ${input.agentEns}.`,
        state,
      };
    }
    const handle = policy.handle;
    const actorId = `agent:${handle}`;
    await ensureActorIdentity(db, input.orgId, actorId, "agent", `@${handle}`, policy.role);
    const now = new Date().toISOString();

    let violationCode:
      | "ENS_AGENT_PRUNED"
      | "ENS_EAC_ROLE_MISSING"
      | "MISSING_STOP_LOSS_BOUND"
      | "ENS_SLIPPAGE_EXCEEDED"
      | "ENS_NOTIONAL_CAP_EXCEEDED"
      | null = null;
    let violationMsg = "";
    if (policy.status === "pruned") {
      violationCode = "ENS_AGENT_PRUNED";
      violationMsg = `DopaRiskGuardHook reverted ${input.pair}: ${input.agentEns} was pruned from the ENSv2 fleet.`;
    } else if (!hasEacRole(policy.eac.roleBitmapHex, "ROLE_EXECUTE_SWAP")) {
      violationCode = "ENS_EAC_ROLE_MISSING";
      violationMsg = `ENSv2 EAC blocked ${input.pair}: ${input.agentEns} lacks ROLE_EXECUTE_SWAP.`;
    } else if (!input.stopLossBound) {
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
      policy.fitness.reverts += 1;
      policy.fitness.score = Math.max(0, policy.fitness.score - 8);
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
    policy.fitness.swapsExecuted += 1;
    policy.fitness.pnlUsd = roundMoney(policy.fitness.pnlUsd + 18.5);
    policy.fitness.score = Math.min(100, policy.fitness.score + 4);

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

const agentEnsSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{0,31}(?:\.[a-z0-9-]+)*\.eth$/, "Must be a valid .eth ENS subname");

const parentEnsSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{0,31}(?:\.[a-z0-9-]+)*\.eth$/, "Must be a valid parent .eth domain");

const eacRoleSchema = z.enum(ENS_EAC_ROLES);

export async function updateEnsNamespace(
  db: Database,
  input: {
    orgId: string;
    parentDomain: string;
    network: "sepolia" | "mainnet";
    actorUserId: string;
    actorName: string;
  },
) {
  return withOrgMarketLock(input.orgId, async () => {
    const state = await loadDopaMarketsState(db, input.orgId);
    const now = new Date().toISOString();
    const chainId = input.network === "mainnet" ? 1 : 11155111;
    state.ensNamespace = {
      ...state.ensNamespace,
      parentDomain: input.parentDomain,
      network: input.network,
      subregistryNamehash: computeNamehash(input.parentDomain),
      updatedAt: now,
    };
    const nextPolicies: Record<string, DopaEnsPolicyRecord> = {};
    for (const pol of Object.values(state.ensPolicies)) {
      const nextName = `${pol.handle}.${input.parentDomain}`;
      const nh = computeNamehash(nextName);
      const acct = deriveBotAccount(`${input.orgId}:${pol.handle}`);
      const owned = await signOwnedAccountConsent({ ensName: nextName, chainId, seed: `${input.orgId}:${pol.handle}` });
      nextPolicies[nextName] = {
        ...pol,
        ensName: nextName,
        network: input.network,
        namehash: nh,
        eac: {
          ...pol.eac,
          lastCalldata: buildGrantRolesCalldata(nh, acct.address, pol.eac.roleBitmapHex),
        },
        ensip25: buildEnsip25Record(chainId, ERC8004_REGISTRY_SEPOLIA, pol.ensip25.numericId),
        ensip26: buildEnsip26Records({
          ensName: nextName,
          role: pol.role,
          autoApproveUsd: pol.autoApproveUsd,
          maxNotionalUsd: pol.maxNotionalUsd,
        }),
        ensip28: { ownedAccounts: [owned] },
        updatedAt: now,
      };
    }
    state.ensPolicies = nextPolicies;
    await ensureActorIdentity(db, input.orgId, input.actorUserId, "person", input.actorName, "ENS Owner");
    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "dopa.ens_namespace_updated",
      epicRef: "ETHG-ENS",
      targetRef: input.parentDomain,
      summary: `${input.actorName} pointed agent subtree to ${input.parentDomain} (${input.network})`,
      payload: state.ensNamespace,
    });
    await persistMarketState(db, input.orgId, state);
    const verification = await verifyZenLedger(db, input.orgId);
    return { ok: true as const, receiptId: receipt.receiptId, state, verification };
  });
}

export async function spawnEnsFleetAgent(
  db: Database,
  input: {
    orgId: string;
    label: string;
    role: string;
    autoApproveUsd: number;
    maxNotionalUsd: number;
    maxSlippageBps: number;
    maxDailyDrawdownPct: number;
    roles: EnsEacRole[];
    adminRoles?: EnsEacRole[];
    actorUserId: string;
    actorName: string;
  },
) {
  return withOrgMarketLock(input.orgId, async () => {
    const state = await loadDopaMarketsState(db, input.orgId);
    const handle = input.label.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (!handle) {
      return { ok: false as const, httpStatus: 400 as const, code: "INVALID_LABEL", message: "Invalid subname label." };
    }
    const ensName = `${handle}.${state.ensNamespace.parentDomain}`;
    if (state.ensPolicies[ensName]) {
      return {
        ok: false as const,
        httpStatus: 409 as const,
        code: "ENS_SUBNAME_EXISTS",
        message: `Agent ${ensName} already exists in the fleet.`,
      };
    }
    const numericId = 101 + Object.keys(state.ensPolicies).length;
    const policy = await buildEnrichedEnsPolicy({
      orgId: input.orgId,
      handle,
      ensName,
      role: input.role,
      numericId,
      network: state.ensNamespace.network,
      autoApproveUsd: input.autoApproveUsd,
      maxNotionalUsd: input.maxNotionalUsd,
      maxSlippageBps: input.maxSlippageBps,
      maxDailyDrawdownPct: input.maxDailyDrawdownPct,
      roles: input.roles,
      adminRoles: input.adminRoles ?? [],
      delegatedBy: "lia." + state.ensNamespace.parentDomain,
    });
    state.ensPolicies[ensName] = policy;

    await ensureActorIdentity(db, input.orgId, `agent:${handle}`, "agent", `@${handle}`, input.role);
    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: `agent:${handle}`,
      actorKind: "agent",
      actionType: "dopa.ens_agent_spawned",
      epicRef: "ETHG-ENS",
      targetRef: ensName,
      summary: `Spawned ${ensName} (${input.role}) with ENSv2 roles [${input.roles.join(", ")}]`,
      payload: { ensName, namehash: policy.namehash, eac: policy.eac, ensip25: policy.ensip25 },
    });

    state.hedera.hcsSeq += 1;
    state.hedera.feed.unshift({
      seq: state.hedera.hcsSeq,
      topicId: state.hedera.hcsTopicId,
      event: `dopa.ens_agent_spawned · ${ensName} (${input.roles.length} EAC roles)`,
      hash: receipt.receiptHash.slice(0, 16),
      amountUsd: 0,
      kind: "policy",
      createdAt: policy.updatedAt,
    });
    state.hedera.feed = state.hedera.feed.slice(0, 12);

    await persistMarketState(db, input.orgId, state);
    const verification = await verifyZenLedger(db, input.orgId);
    return { ok: true as const, policy, receiptId: receipt.receiptId, state, verification };
  });
}

export async function pruneEnsFleetAgent(
  db: Database,
  input: { orgId: string; ensName?: string; mode?: "specific" | "weakest"; actorUserId: string; actorName: string },
) {
  return withOrgMarketLock(input.orgId, async () => {
    const state = await loadDopaMarketsState(db, input.orgId);
    const active = Object.values(state.ensPolicies).filter((p) => p.status === "active");
    let target: DopaEnsPolicyRecord | undefined;
    if (input.mode === "weakest") {
      target = [...active]
        .filter((p) => !p.eac.adminRoles.includes("ROLE_REGISTRAR"))
        .sort((a, b) => a.fitness.score - b.fitness.score)[0];
    } else if (input.ensName) {
      target = state.ensPolicies[input.ensName];
    }
    if (!target) {
      return {
        ok: false as const,
        httpStatus: 404 as const,
        code: "NO_PRUNABLE_AGENT",
        message: "No matching active non-registrar agent found to prune.",
      };
    }
    const now = new Date().toISOString();
    const revokeCalldata = buildRevokeRolesCalldata(
      target.namehash,
      target.walletAddress as Address,
      target.eac.roleBitmapHex,
    );
    target.status = "pruned";
    target.eac = {
      roles: [],
      adminRoles: [],
      roleBitmapHex: "0x0000000000000000",
      delegatedBy: target.eac.delegatedBy,
      lastCalldata: revokeCalldata,
      updatedAt: now,
    };
    target.updatedAt = now;

    await ensureActorIdentity(db, input.orgId, input.actorUserId, "person", input.actorName, "Fleet Commander");
    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "dopa.ens_agent_pruned",
      epicRef: "ETHG-ENS",
      targetRef: target.ensName,
      summary: `Pruned ${target.ensName} (fitness ${target.fitness.score}) and revoked all ENSv2 EAC roles`,
      payload: { ensName: target.ensName, revokeCalldata, fitness: target.fitness },
    });

    await persistMarketState(db, input.orgId, state);
    const verification = await verifyZenLedger(db, input.orgId);
    return { ok: true as const, pruned: target, receiptId: receipt.receiptId, state, verification };
  });
}

export async function updateEnsEacPermissions(
  db: Database,
  input:
    | {
        orgId: string;
        action: "set";
        ensName: string;
        roles: EnsEacRole[];
        adminRoles?: EnsEacRole[];
        actorUserId: string;
        actorName: string;
      }
    | {
        orgId: string;
        action: "delegate";
        fromEns: string;
        toEns: string;
        role: EnsEacRole;
        actorUserId: string;
        actorName: string;
      },
) {
  return withOrgMarketLock(input.orgId, async () => {
    const state = await loadDopaMarketsState(db, input.orgId);
    const now = new Date().toISOString();
    if (input.action === "delegate") {
      const from = state.ensPolicies[input.fromEns];
      const to = state.ensPolicies[input.toEns];
      if (!from || !to) {
        return { ok: false as const, httpStatus: 404 as const, code: "ENS_AGENT_UNKNOWN", message: "Unknown ENS agent." };
      }
      if (from.status !== "active" || !canDelegateEacRole(from.eac.roleBitmapHex, input.role)) {
        return {
          ok: false as const,
          httpStatus: 403 as const,
          code: "ENS_EAC_DELEGATION_DENIED",
          message: `${input.fromEns} lacks admin authority to delegate ${input.role}.`,
        };
      }
      const nextRoles = [...new Set([...to.eac.roles, input.role])];
      const roleBitmapHex = encodeEacBitmap(nextRoles, to.eac.adminRoles);
      const calldata = buildGrantRolesCalldata(to.namehash, to.walletAddress as Address, encodeEacBitmap([input.role]));
      to.status = "active";
      to.eac = {
        roles: nextRoles,
        adminRoles: to.eac.adminRoles,
        roleBitmapHex,
        delegatedBy: input.fromEns,
        lastCalldata: calldata,
        updatedAt: now,
      };
      to.updatedAt = now;
      await ensureActorIdentity(db, input.orgId, `agent:${from.handle}`, "agent", `@${from.handle}`, from.role);
      const receipt = await appendZenReceipt(db, {
        orgId: input.orgId,
        actorId: `agent:${from.handle}`,
        actorKind: "agent",
        actionType: "dopa.ens_eac_delegated",
        epicRef: "ETHG-ENS",
        targetRef: to.ensName,
        summary: `${from.ensName} delegated ${input.role} to ${to.ensName} via ENSv2 EAC`,
        payload: { fromEns: from.ensName, toEns: to.ensName, role: input.role, calldata, roleBitmapHex },
      });
      await persistMarketState(db, input.orgId, state);
      const verification = await verifyZenLedger(db, input.orgId);
      return { ok: true as const, policy: to, receiptId: receipt.receiptId, state, verification };
    }

    const target = state.ensPolicies[input.ensName];
    if (!target) {
      return { ok: false as const, httpStatus: 404 as const, code: "ENS_AGENT_UNKNOWN", message: "Unknown ENS agent." };
    }
    const adminRoles = input.adminRoles ?? target.eac.adminRoles;
    const roleBitmapHex = encodeEacBitmap(input.roles, adminRoles);
    const calldata =
      input.roles.length > 0
        ? buildGrantRolesCalldata(target.namehash, target.walletAddress as Address, roleBitmapHex)
        : buildRevokeRolesCalldata(target.namehash, target.walletAddress as Address, target.eac.roleBitmapHex);
    target.eac = {
      roles: [...input.roles],
      adminRoles: [...adminRoles],
      roleBitmapHex,
      delegatedBy: input.actorName,
      lastCalldata: calldata,
      updatedAt: now,
    };
    target.updatedAt = now;
    await ensureActorIdentity(db, input.orgId, input.actorUserId, "person", input.actorName, "ENS Owner");
    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "dopa.ens_eac_updated",
      epicRef: "ETHG-ENS",
      targetRef: target.ensName,
      summary: `${input.actorName} updated ENSv2 EAC bitmap (${roleBitmapHex}) for ${target.ensName}`,
      payload: { ensName: target.ensName, eac: target.eac },
    });
    await persistMarketState(db, input.orgId, state);
    const verification = await verifyZenLedger(db, input.orgId);
    return { ok: true as const, policy: target, receiptId: receipt.receiptId, state, verification };
  });
}

export async function updateEnsRecords(
  db: Database,
  input: {
    orgId: string;
    ensName: string;
    agentContext?: string;
    mcpEndpoint?: string;
    a2aEndpoint?: string;
    ownedAccount?: { address: string; chainId: number; signature: string };
    paymentPreferences?: Ensip31PaymentPreference[];
    actorUserId: string;
    actorName: string;
  },
) {
  return withOrgMarketLock(input.orgId, async () => {
    const state = await loadDopaMarketsState(db, input.orgId);
    const target = state.ensPolicies[input.ensName];
    if (!target) {
      return { ok: false as const, httpStatus: 404 as const, code: "ENS_AGENT_UNKNOWN", message: "Unknown ENS agent." };
    }
    const now = new Date().toISOString();
    if (input.agentContext !== undefined) target.ensip26.agentContext = input.agentContext;
    if (input.mcpEndpoint !== undefined) target.ensip26.mcpEndpoint = input.mcpEndpoint;
    if (input.a2aEndpoint !== undefined) target.ensip26.a2aEndpoint = input.a2aEndpoint;
    if (input.paymentPreferences) {
      target.ensip31 = encodeEnsip31PaymentPreferences(input.paymentPreferences);
    }
    if (input.ownedAccount) {
      const check = await verifyOwnedAccountConsent({
        ensName: target.ensName,
        address: input.ownedAccount.address,
        chainId: input.ownedAccount.chainId,
        signature: input.ownedAccount.signature as Hex,
      });
      if (!check.valid) {
        return {
          ok: false as const,
          httpStatus: 422 as const,
          code: "INVALID_CONSENT_SIGNATURE",
          message: "ENSIP-28 owned account consent signature verification failed.",
        };
      }
      target.ensip28.ownedAccounts.push({
        address: input.ownedAccount.address as Address,
        chainId: input.ownedAccount.chainId,
        consentMessage: check.consentMessage,
        signature: input.ownedAccount.signature as Hex,
        verified: true,
        signedAt: now,
      });
    }
    target.updatedAt = now;
    await ensureActorIdentity(db, input.orgId, input.actorUserId, "person", input.actorName, "ENS Owner");
    const receipt = await appendZenReceipt(db, {
      orgId: input.orgId,
      actorId: input.actorUserId,
      actorKind: "person",
      actionType: "dopa.ens_records_updated",
      epicRef: "ETHG-ENS",
      targetRef: target.ensName,
      summary: `${input.actorName} updated ENSIP-26/28/31 records for ${target.ensName}`,
      payload: { ensName: target.ensName, ensip26: target.ensip26, ensip31: target.ensip31 },
    });
    await persistMarketState(db, input.orgId, state);
    const verification = await verifyZenLedger(db, input.orgId);
    return { ok: true as const, policy: target, receiptId: receipt.receiptId, state, verification };
  });
}

export async function syncEnsFromOnchain(
  db: Database,
  input: { orgId: string; targetEns: string; resolveName: string; network: "sepolia" | "mainnet"; actorUserId: string; actorName: string },
  opts?: { mock?: Partial<LiveEnsResolution> },
) {
  const resolution = await resolveLiveEnsName(input.resolveName, input.network, opts);
  return withOrgMarketLock(input.orgId, async () => {
    const state = await loadDopaMarketsState(db, input.orgId);
    const target = state.ensPolicies[input.targetEns];
    if (!target) {
      return { ok: false as const, httpStatus: 404 as const, code: "ENS_AGENT_UNKNOWN", message: "Unknown target agent." };
    }
    const num = (key: string) => {
      const raw = resolution.records[key];
      const n = raw ? Number(raw) : NaN;
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const auto = num("com.dopa.policy.autoApproveUsd");
    const maxN = num("com.dopa.policy.maxNotionalUsd");
    const slip = num("com.dopa.policy.maxSlippageBps");
    const dd = num("com.dopa.policy.maxDailyDrawdownPct");
    if (auto !== null) target.autoApproveUsd = auto;
    if (maxN !== null) target.maxNotionalUsd = Math.max(maxN, target.autoApproveUsd);
    if (slip !== null) target.maxSlippageBps = slip;
    if (dd !== null) target.maxDailyDrawdownPct = dd;
    if (resolution.records["agent-context"]) target.ensip26.agentContext = resolution.records["agent-context"];
    if (resolution.records["agent-endpoint[mcp]"]) target.ensip26.mcpEndpoint = resolution.records["agent-endpoint[mcp]"];
    if (resolution.records["agent-endpoint[a2a]"]) target.ensip26.a2aEndpoint = resolution.records["agent-endpoint[a2a]"];
    target.onchainSync = {
      network: resolution.network,
      syncedName: resolution.normalized,
      resolvedAddress: resolution.resolvedAddress,
      resolverAddress: resolution.resolverAddress,
      blockNumber: resolution.blockNumber,
      syncedAt: resolution.checkedAt,
    };
    target.updatedAt = resolution.checkedAt;
    await persistMarketState(db, input.orgId, state);
    const verification = await verifyZenLedger(db, input.orgId);
    return { ok: true as const, resolution, policy: target, state, verification };
  });
}

export async function runEnsEvolutionaryLoop(
  db: Database,
  input: { orgId: string; actorUserId: string; actorName: string; regrowPrefix?: string },
) {
  // 1. Identify highest-fitness active bot with ENSv2 EAC ROLE_EXECUTE_SWAP
  const initialState = await loadDopaMarketsState(db, input.orgId);
  const swapCapable = Object.values(initialState.ensPolicies)
    .filter((p) => p.status === "active" && hasEacRole(p.eac.roleBitmapHex, "ROLE_EXECUTE_SWAP"))
    .sort((a, b) => b.fitness.score - a.fitness.score);
  const runner = swapCapable[0];
  if (!runner) {
    return {
      ok: false as const,
      httpStatus: 422 as const,
      code: "NO_SWAP_CAPABLE_AGENT",
      message: "No active ENSv2 agent holds ROLE_EXECUTE_SWAP.",
    };
  }

  // 2. Uniswap v4 DopaRiskGuardHook: 1 autonomous swap + 1 Andon staged warrant
  const autoNotional = Math.max(50, Math.min(220, Math.floor(runner.autoApproveUsd)));
  const execRes = await evaluateUniswapV4Swap(db, {
    orgId: input.orgId,
    agentEns: runner.ensName,
    pair: "ETH/USDC",
    notionalUsd: autoNotional,
    slippageBps: Math.min(12, runner.maxSlippageBps),
    stopLossBound: true,
    actorUserId: input.actorUserId,
    actorName: input.actorName,
  });
  if (!execRes.ok || execRes.status !== "executed") {
    return {
      ok: false as const,
      httpStatus: 422 as const,
      code: execRes.ok ? "EXPECTED_EXECUTED_SWAP" : execRes.code,
      message: execRes.ok ? "Autonomous swap did not execute inside ENS policy bounds." : execRes.message,
    };
  }

  const headroom = runner.maxNotionalUsd - runner.autoApproveUsd;
  const stagedNotional =
    headroom > 1
      ? Math.min(runner.maxNotionalUsd, runner.autoApproveUsd + Math.max(500, Math.floor(headroom / 2)))
      : runner.autoApproveUsd + 500;
  const stagedRes = await evaluateUniswapV4Swap(db, {
    orgId: input.orgId,
    agentEns: runner.ensName,
    pair: "ETH/USDC",
    notionalUsd: stagedNotional,
    slippageBps: Math.min(15, runner.maxSlippageBps),
    stopLossBound: true,
    actorUserId: input.actorUserId,
    actorName: input.actorName,
  });
  if (!stagedRes.ok || stagedRes.status !== "staged_warrant") {
    return {
      ok: false as const,
      httpStatus: 422 as const,
      code: stagedRes.ok ? "EXPECTED_STAGED_WARRANT" : stagedRes.code,
      message: stagedRes.ok ? "High-notional swap did not trigger Hold-to-Approve warrant." : stagedRes.message,
    };
  }

  // 3. Hedera HTS/HCS Self-Sustaining Treasury: credit fee and deduct compute
  await recordHederaTreasuryTx(db, {
    orgId: input.orgId,
    kind: "fee",
    amountUsd: 24.5,
    memo: `Uniswap v4 swap fee earned by ${runner.ensName}`,
    actorUserId: input.actorUserId,
    actorName: input.actorName,
  });
  const computeRes = await recordHederaTreasuryTx(db, {
    orgId: input.orgId,
    kind: "compute",
    amountUsd: 4.0,
    memo: `Autonomous inference & RPC compute for ${runner.ensName}`,
    actorUserId: input.actorUserId,
    actorName: input.actorName,
  });

  // 4. Evolutionary Prune Weakest + Regrow Fresh Replacement Subname
  const pruneRes = await pruneEnsFleetAgent(db, {
    orgId: input.orgId,
    mode: "weakest",
    actorUserId: input.actorUserId,
    actorName: input.actorName,
  });

  const postPruneState = await loadDopaMarketsState(db, input.orgId);
  const rawPrefix = (input.regrowPrefix ?? "evo").trim().toLowerCase().replace(/[^a-z0-9-]/g, "") || "evo";
  let idx = 1;
  while (postPruneState.ensPolicies[`${rawPrefix}${idx}.${postPruneState.ensNamespace.parentDomain}`]) {
    idx += 1;
  }
  const freshLabel = `${rawPrefix}${idx}`;
  const spawnRes = await spawnEnsFleetAgent(db, {
    orgId: input.orgId,
    label: freshLabel,
    role: "Evolved ENSv2 Swap Executor",
    roles: ["ROLE_SET_TEXT", "ROLE_EXECUTE_SWAP"],
    autoApproveUsd: 450,
    maxNotionalUsd: 4500,
    maxSlippageBps: 30,
    maxDailyDrawdownPct: 3,
    actorUserId: input.actorUserId,
    actorName: input.actorName,
  });
  if (!spawnRes.ok) {
    return spawnRes;
  }

  await ensureActorIdentity(db, input.orgId, input.actorUserId, "person", input.actorName, "Fleet Commander");
  const loopReceipt = await appendZenReceipt(db, {
    orgId: input.orgId,
    actorId: input.actorUserId,
    actorKind: "person",
    actionType: "dopa.ens_evolution_cycle",
    epicRef: "ETHG-ENS",
    targetRef: spawnRes.policy.ensName,
    summary: `Closed loop: ${runner.ensName} EAC -> Uniswap v4 (1 exec, 1 staged) -> Hedera +$20.50 -> pruned ${pruneRes.ok ? pruneRes.pruned.ensName : "none"} -> regrew ${spawnRes.policy.ensName}`,
    payload: {
      actorEns: runner.ensName,
      executedSwapId: execRes.swap.id,
      stagedWarrantId: stagedRes.warrant.id,
      hederaRunwayHours: computeRes.state.hedera.runwayHours,
      prunedEns: pruneRes.ok ? pruneRes.pruned.ensName : null,
      regrownEns: spawnRes.policy.ensName,
    },
  });
  const verification = await verifyZenLedger(db, input.orgId);

  return {
    ok: true as const,
    receiptId: loopReceipt.receiptId,
    trace: {
      actorEns: runner.ensName,
      executedSwap: {
        id: execRes.swap.id,
        status: execRes.status,
        notionalUsd: execRes.swap.notionalUsd,
        receiptId: execRes.receiptId,
      },
      stagedWarrant: {
        id: stagedRes.warrant.id,
        status: stagedRes.status,
        warrantStatus: stagedRes.warrant.status,
        notionalUsd: stagedRes.warrant.notionalUsd,
        receiptId: stagedRes.receiptId,
      },
      hederaNetDeltaUsd: 20.5,
      hederaRunwayHours: spawnRes.state.hedera.runwayHours,
      prunedEns: pruneRes.ok ? pruneRes.pruned.ensName : null,
      regrownEns: spawnRes.policy.ensName,
    },
    state: spawnRes.state,
    verification,
  };
}

export async function lookupEnsAgentProfile(db: Database | undefined, ensName: string, orgId?: string) {
  if (!db) return null;
  await ensureDopaMarketTables(db);
  let resolvedOrgId = orgId;
  if (!resolvedOrgId) {
    const rows = rowsOf<{ org_id: string }>(
      await db.execute(sql`SELECT org_id FROM dopa_markets_state ORDER BY updated_at DESC LIMIT 1`),
    );
    resolvedOrgId = rows[0]?.org_id;
  }
  if (!resolvedOrgId) return null;
  const state = await loadDopaMarketsState(db, resolvedOrgId);
  const clean = ensName.trim().toLowerCase();
  const policy = state.ensPolicies[clean];
  return policy ? { orgId: resolvedOrgId, namespace: state.ensNamespace, policy } : null;
}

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
    if (!res.ok) {
      return c.json(res, res.httpStatus);
    }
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

  app.post("/organizations/:orgId/zen/markets/ens/namespace", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuest(deps.db, user.id, orgId))) {
      return c.json({ ok: false, code: "FORBIDDEN_GUEST", message: "External guests cannot update ENS namespace." }, 403);
    }
    const raw = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({
        parentDomain: parentEnsSchema,
        network: z.enum(["sepolia", "mainnet"]).default("sepolia"),
      })
      .parse(raw);
    const res = await updateEnsNamespace(deps.db, { orgId, ...parsed, actorUserId: user.id, actorName: user.name });
    publishBridgeEvent(orgId, "dopa_markets_updated", { track: "ens", parentDomain: parsed.parentDomain });
    return c.json(res);
  });

  app.post("/organizations/:orgId/zen/markets/ens/fleet/spawn", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuest(deps.db, user.id, orgId))) {
      return c.json({ ok: false, code: "FORBIDDEN_GUEST", message: "External guests cannot spawn ENS agents." }, 403);
    }
    const raw = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({
        label: z.string().min(2).max(32),
        role: z.string().min(2).max(80).default("Arbitrage & Execution Bot"),
        autoApproveUsd: z.number().min(0).max(500000).default(400),
        maxNotionalUsd: z.number().positive().max(1000000).default(4000),
        maxSlippageBps: z.number().int().min(1).max(500).default(30),
        maxDailyDrawdownPct: z.number().min(0.1).max(25).default(3),
        roles: z.array(eacRoleSchema).default(["ROLE_EXECUTE_SWAP", "ROLE_SET_TEXT"]),
        adminRoles: z.array(eacRoleSchema).default([]),
      })
      .parse(raw);
    const res = await spawnEnsFleetAgent(deps.db, { orgId, ...parsed, actorUserId: user.id, actorName: user.name });
    if (!res.ok) return c.json(res, res.httpStatus);
    publishBridgeEvent(orgId, "dopa_markets_updated", { track: "ens", spawned: res.policy.ensName });
    return c.json(res);
  });

  app.post("/organizations/:orgId/zen/markets/ens/fleet/prune", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuest(deps.db, user.id, orgId))) {
      return c.json({ ok: false, code: "FORBIDDEN_GUEST", message: "External guests cannot prune ENS agents." }, 403);
    }
    const raw = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({
        ensName: agentEnsSchema.optional(),
        mode: z.enum(["specific", "weakest"]).default("weakest"),
      })
      .parse(raw);
    const res = await pruneEnsFleetAgent(deps.db, { orgId, ...parsed, actorUserId: user.id, actorName: user.name });
    if (!res.ok) return c.json(res, res.httpStatus);
    publishBridgeEvent(orgId, "dopa_markets_updated", { track: "ens", pruned: res.pruned.ensName });
    return c.json(res);
  });

  app.post("/organizations/:orgId/zen/markets/ens/eac", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuest(deps.db, user.id, orgId))) {
      return c.json({ ok: false, code: "FORBIDDEN_GUEST", message: "External guests cannot delegate ENS EAC roles." }, 403);
    }
    const raw = await c.req.json().catch(() => ({}));
    const setSchema = z.object({
      action: z.literal("set").default("set"),
      ensName: agentEnsSchema,
      roles: z.array(eacRoleSchema),
      adminRoles: z.array(eacRoleSchema).optional(),
    });
    const delegateSchema = z.object({
      action: z.literal("delegate"),
      fromEns: agentEnsSchema,
      toEns: agentEnsSchema,
      role: eacRoleSchema,
    });
    const parsed = z.union([delegateSchema, setSchema]).parse(raw);
    const res = await updateEnsEacPermissions(deps.db, { orgId, ...parsed, actorUserId: user.id, actorName: user.name });
    if (!res.ok) return c.json(res, res.httpStatus);
    publishBridgeEvent(orgId, "dopa_markets_updated", { track: "ens", eacUpdated: res.policy.ensName });
    return c.json(res);
  });

  app.post("/organizations/:orgId/zen/markets/ens/records", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuest(deps.db, user.id, orgId))) {
      return c.json({ ok: false, code: "FORBIDDEN_GUEST", message: "External guests cannot update ENSIP records." }, 403);
    }
    const raw = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({
        ensName: agentEnsSchema,
        agentContext: z.string().min(2).max(500).optional(),
        mcpEndpoint: z.string().url().max(300).optional(),
        a2aEndpoint: z.string().url().max(300).optional(),
        ownedAccount: z
          .object({
            address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
            chainId: z.number().int().positive(),
            signature: z.string().regex(/^0x[a-fA-F0-9]+$/),
          })
          .optional(),
        paymentPreferences: z
          .array(
            z.object({
              chainId: z.number().int().positive(),
              chainName: z.string().min(1).max(32),
              assetSymbol: z.string().min(1).max(16),
              tokenAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional(),
            }),
          )
          .min(1)
          .max(6)
          .optional(),
      })
      .parse(raw);
    const res = await updateEnsRecords(deps.db, { orgId, ...parsed, actorUserId: user.id, actorName: user.name });
    if (!res.ok) return c.json(res, res.httpStatus);
    publishBridgeEvent(orgId, "dopa_markets_updated", { track: "ens", ensName: res.policy.ensName });
    return c.json(res);
  });

  app.get("/organizations/:orgId/zen/markets/ens/resolve", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    await requirePermission(deps.db, user.id, orgId, "read");
    const name = c.req.query("name")?.trim() || "ens.eth";
    const network = c.req.query("network") === "mainnet" ? "mainnet" : "sepolia";
    const resolution = await resolveLiveEnsName(name, network);
    return c.json({ ok: true, resolution });
  });

  app.post("/organizations/:orgId/zen/markets/ens/sync", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuest(deps.db, user.id, orgId))) {
      return c.json({ ok: false, code: "FORBIDDEN_GUEST", message: "External guests cannot sync ENS records." }, 403);
    }
    const raw = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({
        targetEns: agentEnsSchema,
        resolveName: z.string().min(3).max(120),
        network: z.enum(["sepolia", "mainnet"]).default("sepolia"),
      })
      .parse(raw);
    const res = await syncEnsFromOnchain(deps.db, { orgId, ...parsed, actorUserId: user.id, actorName: user.name });
    if (!res.ok) return c.json(res, res.httpStatus);
    return c.json(res);
  });

  app.post("/organizations/:orgId/zen/markets/ens/evolve", async (c) => {
    const orgId = c.req.param("orgId");
    const user = c.get("user");
    if (!(await ensureNonGuest(deps.db, user.id, orgId))) {
      return c.json(
        {
          ok: false,
          code: "FORBIDDEN_GUEST",
          message: "External guests cannot execute the ENSv2 evolutionary loop.",
        },
        403,
      );
    }
    const raw = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({
        regrowPrefix: z.string().min(2).max(20).optional(),
      })
      .parse(raw);
    const res = await runEnsEvolutionaryLoop(deps.db, {
      orgId,
      regrowPrefix: parsed.regrowPrefix,
      actorUserId: user.id,
      actorName: user.name,
    });
    if (!res.ok) return c.json(res, res.httpStatus);
    publishBridgeEvent(orgId, "dopa_markets_updated", {
      track: "ens",
      pruned: res.trace.prunedEns,
      regrown: res.trace.regrownEns,
    });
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
