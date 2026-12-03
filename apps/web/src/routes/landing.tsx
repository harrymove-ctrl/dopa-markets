import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/pages/LandingPage";

/** Public product landing page highlighting ETHGlobal tracks and 5-step workspace onboarding. */
export const Route = createFileRoute("/landing")({
  component: LandingPage,
});
