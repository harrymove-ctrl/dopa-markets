import { createFileRoute } from "@tanstack/react-router";
import { Main } from "@/components/Main";
import { AiStaffPage } from "@/pages/AiStaffPage";

/**
 * 24/7 AI Staff (`/org/$orgId/staff`): remote Claude Code & Codex sessions, live device handoff,
 * standing Agent Pass & 3-scope Warrants, Linear Issue-to-Draft-PR role, and offline-verifiable Evidence Packs.
 */
export const Route = createFileRoute("/org/$orgId/staff")({
  component: function AiStaffRoute() {
    return (
      <Main>
        <AiStaffPage />
      </Main>
    );
  },
});
