import { allowsPrivateEndpoints, publicHttpsFetch } from "@agenteschat/engine";
import type { AgentesModule } from "@agenteschat/modules";
import { createModelProviders, PROVIDERS } from "@agenteschat/providers";
import { wrapWithZenDemoProviders } from "./demo-provider";
import { verifyX402SignalRequest } from "./dopa-markets";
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
  },
  async onStart(ctx) {
    if (process.env.ZEN_DEMO_MODE === "false") return;
    await seedZenWorkspace(ctx.db, ctx.adapters.keyWrapper, ctx.adapters.platformBlobs);
  },
};
