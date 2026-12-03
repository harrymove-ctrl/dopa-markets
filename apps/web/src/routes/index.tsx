import { meQuery } from "@agenteschat/client";
import { landingFor } from "@agenteschat/client/lib/guards";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { showWorkspace } from "@/lib/start";
import { STORAGE_KEYS, storage } from "@/lib/storage";
import { LandingPage } from "@/pages/LandingPage";

/**
 * Entry point: signed in -> opens the active organization (or onboarding when incomplete);
 * signed out -> renders the public Dopa Landing Page directly instead of forcing an immediate login wall.
 */
export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { open?: "jev" | "password" } =>
    search.open === "jev" || search.open === "password" ? { open: search.open } : {},
  beforeLoad: async ({ context, search, preload }) => {
    const me = await context.queryClient.ensureQueryData(meQuery(context.api));
    if (!me) return;
    const landing = landingFor(me, storage.get(STORAGE_KEYS.lastOrg));
    if ("to" in landing) throw redirect({ to: landing.to });
    if (search.open === "jev") {
      throw redirect({
        to: "/org/$orgId/settings/$section",
        params: { orgId: landing.orgId, section: "usage" },
        hash: "jev",
      });
    }
    if (search.open === "password") {
      throw redirect({ to: "/org/$orgId", params: { orgId: landing.orgId }, search: { account: "password" } as never });
    }
    if (!preload) showWorkspace(null);
    throw redirect({ to: "/org/$orgId", params: { orgId: landing.orgId } });
  },
  component: LandingPage,
});
