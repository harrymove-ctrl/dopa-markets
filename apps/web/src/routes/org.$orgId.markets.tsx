import { createFileRoute } from "@tanstack/react-router";
import { Main } from "@/components/Main";
import { DopaMarketsPage } from "@/pages/DopaMarketsPage";

/**
 * ETHGlobal Agentic Markets (`/org/$orgId/markets`): Tachi BTC HTTP x402 orderflow gate,
 * Uniswap v4 DopaRiskGuardHook, ENS v2 ERC-8004 policy registry, and Hedera HTS/HCS self-sustaining treasury.
 */
export const Route = createFileRoute("/org/$orgId/markets")({
  component: function DopaMarketsRoute() {
    return (
      <Main>
        <DopaMarketsPage />
      </Main>
    );
  },
});
