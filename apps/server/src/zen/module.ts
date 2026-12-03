import { allowsPrivateEndpoints, publicHttpsFetch } from "@agenteschat/engine";
import type { AgentesModule } from "@agenteschat/modules";
import { createModelProviders, PROVIDERS } from "@agenteschat/providers";
import { wrapWithZenDemoProviders } from "./demo-provider";
import { verifyX402SignalRequest, lookupEnsAgentProfile } from "./dopa-markets";
import { seedZenWorkspace, ZEN_DEMO_PERSONAS } from "./seed";

export const zenModule: AgentesModule = {
  name: "dopa-markets",
  adapters(ctx) {
    const coreProviders = createModelProviders({
      endpointFetch: allowsPrivateEndpoints(ctx.config) ? undefined : publicHttpsFetch(),
      version: ctx.version,
    });
    const wrapped = wrapWithZenDemoProviders(ctx.db, coreProviders, ctx.defaults.keyWrapper);
    // Ensure every catalog provider is wrapped
    for (const id of Object.keys(PROVIDERS)) {
      if (!wrapped[id] && coreProviders[id]) {
        wrapped[id] = coreProviders[id];
      }
    }
    return {
      modelProviders: wrapped,
    };
  },
  registerRoutes(api, ctx) {
    api.get("/zen/personas", (c) => {
      if (process.env.ZEN_DEMO_MODE === "false") {
        return c.json({ enabled: false, personas: [] });
      }
      return c.json({
        enabled: true,
        codename: "DOPA",
        workspace: "Dopa Markets · ETHGlobal Agentic Markets",
        personas: ZEN_DEMO_PERSONAS,
      });
    });

    api.get("/markets/x402/signal", async (c) => {
      const proofHeader = c.req.header("X-Payment-Proof") ?? c.req.header("x-payment-proof");
      const orgId = c.req.query("orgId");
      const result = await verifyX402SignalRequest(ctx?.db, proofHeader, orgId);
      if (result.status === 402) {
        c.header("X-Payment-Required", "tachi-btc-x402");
        return c.json(result.body, 402);
      }
      return c.json(result.body, 200);
    });

    api.get("/markets/ens/agent/:ensName/a2a", async (c) => {
      const ensName = decodeURIComponent(c.req.param("ensName"));
      const hit = await lookupEnsAgentProfile(ctx?.db, ensName, c.req.query("orgId"));
      if (!hit) return c.json({ ok: false, error: "ENS_AGENT_NOT_FOUND", ensName }, 404);
      const { policy, namespace } = hit;
      return c.json({
        protocol: "A2A/1.0",
        name: `@${policy.handle}`,
        ensName: policy.ensName,
        parentDomain: namespace.parentDomain,
        network: namespace.network,
        namehash: policy.namehash,
        status: policy.status,
        description: policy.ensip26.agentContext,
        url: policy.ensip26.a2aEndpoint,
        mcpEndpoint: policy.ensip26.mcpEndpoint,
        ensip25: policy.ensip25,
        ensip28: policy.ensip28,
        ensip31: policy.ensip31,
        eacPermissions: policy.eac,
        riskLimits: {
          autoApproveUsd: policy.autoApproveUsd,
          maxNotionalUsd: policy.maxNotionalUsd,
          maxSlippageBps: policy.maxSlippageBps,
          maxDailyDrawdownPct: policy.maxDailyDrawdownPct,
        },
      });
    });

    api.get("/markets/ens/agent/:ensName/mcp", async (c) => {
      const ensName = decodeURIComponent(c.req.param("ensName"));
      const hit = await lookupEnsAgentProfile(ctx?.db, ensName, c.req.query("orgId"));
      if (!hit) return c.json({ ok: false, error: "ENS_AGENT_NOT_FOUND", ensName }, 404);
      const { policy } = hit;
      const roleSet = new Set(policy.status === "active" ? policy.eac.roles : []);
      const tools = [
        roleSet.has("ROLE_EXECUTE_SWAP") && {
          name: "dopa_uniswap_v4_swap",
          description: `Execute or stage a Uniswap v4 swap bounded by ${policy.ensName} (${policy.maxSlippageBps} bps max slippage).`,
        },
        roleSet.has("ROLE_PAY_X402") && {
          name: "dopa_tachi_x402_pay",
          description: "Settle HTTP x402 SatVM orderflow challenge.",
        },
        roleSet.has("ROLE_SET_TEXT") && {
          name: "dopa_ens_update_policy",
          description: "Update ENSIP-26 / ERC-8004 agent text records.",
        },
        roleSet.has("ROLE_TREASURY_SPEND") && {
          name: "dopa_hedera_treasury_tx",
          description: "Record Hedera HTS fee or compute settlement anchored to HCS.",
        },
        roleSet.has("ROLE_REGISTRAR") && {
          name: "dopa_ens_spawn_agent",
          description: "Spawn or prune child subname in ENSv2 fleet subtree.",
        },
      ].filter(Boolean);
      return c.json({
        protocol: "MCP/2025-06",
        serverName: `dopa-${policy.handle}-ensv2`,
        ensName: policy.ensName,
        walletAddress: policy.walletAddress,
        status: policy.status,
        roleBitmapHex: policy.eac.roleBitmapHex,
        tools,
      });
    });
  },
  async onStart(ctx) {
    if (process.env.ZEN_DEMO_MODE === "false") return;
    await seedZenWorkspace(ctx.db, ctx.adapters.keyWrapper, ctx.adapters.platformBlobs);
  },
};
