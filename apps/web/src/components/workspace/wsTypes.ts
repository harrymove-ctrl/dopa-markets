import type {
  ActionStepPreview,
  ApprovalCheckpoint,
  DemoChatResponse,
  WorkspaceResponse,
} from "../../types";

export type WorkspaceSection =
  | "channels"
  | "home"
  | "markets"
  | "approvals"
  | "templates"
  | "runs"
  | "threads"
  | "drive"
  | "team"
  | "compute"
  | "wiki"
  | "routines"
  | "calendar"
  | "dashboards"
  | "staff"
  | "agent"
  | "dm";

export interface StreamPreviewState {
  thinking: boolean;
  agentHandle: string;
  label: string;
  steps: ActionStepPreview[];
}

export interface WorkspaceViewProps {
  workspace: WorkspaceResponse | null;
  loading: boolean;
  loadError: string | null;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onNavigate: (path: string) => void;
  onOpenDocs: (tab?: "epics" | "decisions" | "proof" | "team" | "updates") => void;
  onNotify: (message: string, tone?: "success" | "error") => void;
  onRefreshWorkspace: () => Promise<WorkspaceResponse | null>;
  activeTurn: DemoChatResponse | null;
  streamState: StreamPreviewState;
  chatBusy: boolean;
  onRunChat: (payload: {
    agentHandle: string;
    prompt: string;
    channelId?: string;
    actorId?: string;
  }) => Promise<boolean>;
  approvalBusy: boolean;
  onApproveCheckpoint: (
    checkpoint: ApprovalCheckpoint,
    decision: "approved" | "rejected",
    reviewerId?: string,
  ) => Promise<boolean>;
  stageBusy: boolean;
  onStageCheckpoint: (payload?: {
    title?: string;
    channelId?: string;
    actorId?: string;
  }) => Promise<ApprovalCheckpoint | null>;
}

export interface ParsedWorkspaceRoute {
  section: WorkspaceSection;
  channelId: string;
  agentHandle: string;
  memberId: string;
}

export function normalizeSectionFromQuery(rawView: string | null): WorkspaceSection {
  switch (rawView) {
    case "home":
    case "markets":
    case "approvals":
    case "templates":
    case "runs":
    case "threads":
    case "drive":
    case "team":
    case "compute":
    case "wiki":
    case "routines":
    case "calendar":
    case "dashboards":
    case "staff":
    case "agent":
    case "dm":
    case "channels":
      return rawView;
    case "tasks":
      return "runs";
    default:
      return "home";
  }
}

export function readInitialWorkspaceRoute(): ParsedWorkspaceRoute {
  if (typeof window === "undefined") {
    return { section: "home", channelId: "ch_uniswap_v4", agentHandle: "@ada", memberId: "usr_daniel" };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    section: normalizeSectionFromQuery(params.get("view")),
    channelId: params.get("channel") || "ch_uniswap_v4",
    agentHandle: params.get("agent") || "@ada",
    memberId: params.get("dm") || "usr_daniel",
  };
}

export interface WorkspaceTourStep {
  id: string;
  stepNumber: string;
  title: string;
  summary: string;
  section: WorkspaceSection;
  channelId?: string;
  icon: "threads" | "lock" | "approvals" | "compute";
}

export const WORKSPACE_TOUR_STEPS: WorkspaceTourStep[] = [
  {
    id: "tour-chat",
    stepNumber: "01",
    title: "Execute on Uniswap v4 via ENS",
    summary:
      "Open the Market Desk or mention @ada in #uniswap-v4 to quote, guard slippage, and anchor to Hedera.",
    section: "markets",
    icon: "threads",
  },
  {
    id: "tour-privacy",
    stepNumber: "02",
    title: "Lock private vaults & LP rooms",
    summary:
      "Keep drawdown limits and treasury keys inside #hedera-treasury while #lp-shared shows only verified proofs.",
    section: "channels",
    channelId: "ch_hedera_treasury",
    icon: "lock",
  },
  {
    id: "tour-approvals",
    stepNumber: "03",
    title: "Hold 0.6s to approve swaps",
    summary:
      "Trades above autoApproveUsd pause in Approvals behind a canonical SHA-256 warrant check.",
    section: "approvals",
    icon: "approvals",
  },
  {
    id: "tour-apps",
    stepNumber: "04",
    title: "Inspect node, HCS & Tachi",
    summary:
      "Review Hedera HCS sequences, Tachi SatVM x402 payments, and zero-port execution compute.",
    section: "compute",
    icon: "compute",
  },
];

export function handleSlugForMember(memberId: string, name: string): string {
  switch (memberId) {
    case "usr_daniel":
      return "@daniel";
    case "usr_tyr":
      return "@tyr";
    case "usr_harry":
      return "@harry";
    case "usr_henry":
      return "@henry";
    case "usr_nikola":
      return "@nikola";
    case "usr_uy":
      return "@uy";
    case "usr_ben":
      return "@ben";
    case "usr_hulk":
      return "@hulk";
    case "usr_rowan":
      return "@rowan";
    case "usr_ikaris":
      return "@ikaris";
    case "usr_toan":
      return "@toan";
    case "usr_guest":
      return "@partner-guest";
    default:
      return `@${name.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
  }
}

export function canMemberViewChannel(role: string, visibility: string): boolean {
  if (role === "guest") return visibility === "guest";
  if (visibility === "private") return role === "owner" || role === "admin";
  return true;
}

export function formatShortTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(11, 16) || "Now";
  return dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}
