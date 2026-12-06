import {
  Alert,
  Button,
  Card,
  CardFooter,
  CardHeader,
  Chip,
  ComputerPortrait,
  CountChip,
  FactStrip,
  Icon,
  Input,
  List,
  ListRow,
  Meter,
  PageHeader,
  type PortraitKind,
  Select,
  StepTrack,
  TabPanel,
  Tabs,
} from "@agenteschat/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ErrorState, LoadingList } from "@/components/Loading";
import { useOrg } from "@/components/org-context";
import { type GatewayPublicResponse, ZRouteGatewayPanel } from "@/components/ZRouteGatewayPanel";
import {
  downloadEvidencePackJson,
  type OfflineEvidencePack,
  verifyEvidencePackOffline,
} from "@/lib/evidence-pack-verify";
import "./ai-staff.css";

type StaffLocation = "laptop" | "always_on_mac" | "cloud" | "iphone" | "android";
type ExecutionLocation = "laptop" | "always_on_mac" | "cloud";
type ControllingDeviceId = "dev_macbook_pro" | "dev_mac_mini" | "dev_cloud_sandbox" | "dev_iphone" | "dev_android";
type WarrantScope = "action" | "session" | "always";
type CodingAgent = "Claude Code" | "Codex";
type OriginDevice = "macbook" | "iphone" | "android";
type PlanTier = "Free ($0/mo)" | "Pro ($20/mo)" | "Team ($40/seat)";
type StaffTab = "sessions" | "pass" | "issueToPr" | "evidence";

interface StaffJournalStep {
  seq: number;
  label: string;
  status: "done" | "now" | "after";
  time: string;
  isWrite: boolean;
}

interface SessionAddon {
  id: string;
  name: string;
  kind: "skill" | "mcp";
  approved: boolean;
  addedBy: string;
  addedAt: string;
}

interface PrTestSuiteResult {
  suite: string;
  passed: number;
  total: number;
  status: "passed" | "failed";
}

interface StaffSession {
  id: string;
  title: string;
  codingAgent: CodingAgent;
  authMode: string;
  location: ExecutionLocation;
  sandboxProvider: string;
  controllingDeviceId: ControllingDeviceId;
  controllingDevice: string;
  watchingDevices: string[];
  status: "running" | "waiting_warrant" | "paused_offline" | "completed" | "failed" | "blocked";
  outcome: "done" | "failed" | "blocked" | null;
  outcomeReason: string | null;
  currentStep: number;
  lastCompletedStep: string;
  wipBranch: string;
  uncommittedFiles: string[];
  conversationSummary: string;
  memoryItems: string[];
  terminalHistory: string[];
  skills: SessionAddon[];
  mcpServers: SessionAddon[];
  journalSteps: StaffJournalStep[];
  secretsSource: string;
  secretsTransferred: boolean;
  encryptedEnvelope: {
    cipher: string;
    keyWrapping: string;
    orgKeyId: string;
    ciphertextB64: string;
    payloadSha256: string;
    serverBlind: boolean;
    operatorReadable: boolean;
  };
  handoffCount: number;
  issueKey: string | null;
  draftPr: {
    issueId: string;
    number: number;
    url: string;
    isDraft: boolean;
    branch: string;
    whatChanged: string;
    testsSummary: string;
    tests: PrTestSuiteResult[];
  } | null;
}

interface StaffWarrant {
  id: string;
  sessionId: string;
  title: string;
  actionKey: string;
  toolName: string;
  target: string;
  estimatedSpendUsd: number;
  isWrite: boolean;
  status: "pending" | "approved" | "denied" | "blocked" | "expired";
  scope: WarrantScope;
  notifiedMobile: boolean;
  notifiedDesktop: boolean;
  requestedAt: string;
  expiresAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  agentFeedback: string | null;
}

interface IssueToPrRun {
  id: string;
  sessionId: string;
  issueKey: string;
  issueTitle: string;
  repo: string;
  linearStatus: string;
  targetLocation: "always_on_mac" | "cloud";
  codingAgent: CodingAgent;
  draftPrNumber: number;
  draftPrUrl: string;
  isDraft: boolean;
  branch: string;
  whatChanged: string;
  testsSummary: string;
  tests: PrTestSuiteResult[];
  linearCommentPosted: boolean;
  linearOutcomeComment: string;
  outcome: string;
  status: string;
  createdAt: string;
}

interface StaffNotification {
  id: string;
  kind: "warrant_requested" | "task_outcome";
  sessionId: string;
  title: string;
  detail: string;
  channels: Array<"desktop" | "mobile">;
  createdAt: string;
}

interface StaffState {
  policyPlugin: string;
  availablePolicyPlugins: string[];
  verifiabilityPlugin: string;
  availableVerifiabilityPlugins: string[];
  trackerPlugin: string;
  gitHostPlugin: string;
  optionalAdapters: string[];
  policyReachable: boolean;
  alwaysOnMacConnected: boolean;
  session: StaffSession;
  sessions: StaffSession[];
  pass: {
    allowedTools: string[];
    allowedCommands: string[];
    allowedPaths: string[];
    networkAllowlist: string[];
    allowedSecrets: string[];
    budgetLimitUsd: number;
    budgetUsedUsd: number;
    expiresAt: string;
    sessionGrants: Array<{ id: string; sessionId: string; actionKey: string; label: string }>;
    alwaysGrants: Array<{ id: string; actionKey: string; label: string; addedBy: string; addedAt: string }>;
  };
  warrants: StaffWarrant[];
  notifications: StaffNotification[];
  role: {
    enabled: boolean;
    name: string;
    preferredTarget: "always_on_mac" | "cloud";
    preselectedAlwaysOnMac: boolean;
    recentRuns: IssueToPrRun[];
  };
  plan: {
    activePlan: PlanTier;
    ownMachineSessions: string;
    cloudModelAccess: "zroute" | "byok_api_key";
    consumerLoginCloudBlocked: boolean;
    cloudHoursIncluded: number;
    cloudHoursUsed: number;
    cloudHoursRemaining: number;
    overageRateUsdPerHour: number;
  };
}

interface StaffEnvelopeResponse {
  staff: StaffState;
  verification: {
    ok: boolean;
    algorithm: string;
    totalReceipts: number;
    verifiedReceipts: number;
    m5ProvenanceRate: string;
  };
}

type EvidencePackPayload = OfflineEvidencePack;

function portraitForSession(session: StaffSession): PortraitKind {
  if (session.controllingDeviceId === "dev_iphone" || session.controllingDeviceId === "dev_android") {
    return "iphone";
  }
  if (session.location === "cloud") return "linux";
  return "mac";
}

function locationLabel(location: ExecutionLocation): string {
  if (location === "always_on_mac") return "Always-on Mac mini";
  if (location === "cloud") return "Cloud Sandbox";
  return "MacBook Pro";
}

function statusChipProps(status: StaffSession["status"]): {
  tone: "neutral" | "waiting" | "done";
  icon: "spinner" | "waiting" | "pause" | "check" | "alert";
  label: string;
} {
  if (status === "paused_offline") {
    return { tone: "waiting", icon: "pause", label: "Paused offline" };
  }
  if (status === "waiting_warrant") {
    return { tone: "waiting", icon: "waiting", label: "Waiting on Warrant" };
  }
  if (status === "blocked") {
    return { tone: "waiting", icon: "alert", label: "Blocked" };
  }
  if (status === "failed") {
    return { tone: "waiting", icon: "alert", label: "Failed" };
  }
  if (status === "completed") {
    return { tone: "done", icon: "check", label: "Done · Draft PR" };
  }
  return { tone: "done", icon: "spinner", label: "Running" };
}

export function AiStaffPage() {
  const { org } = useOrg();
  const orgId = org.id;
  const qc = useQueryClient();

  const [tab, setTab] = useState<StaffTab>("sessions");
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [promptTitle, setPromptTitle] = useState("");
  const [codingAgent, setCodingAgent] = useState<CodingAgent>("Claude Code");
  const [originDevice, setOriginDevice] = useState<OriginDevice>("macbook");
  const [requestedLocation, setRequestedLocation] = useState<"auto" | "laptop" | "always_on_mac" | "cloud">("auto");
  const [cloudConsentNotice, setCloudConsentNotice] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [addonName, setAddonName] = useState("");
  const [addonKind, setAddonKind] = useState<"skill" | "mcp">("skill");
  const [addonApproved, setAddonApproved] = useState(true);

  const [newDomain, setNewDomain] = useState("");
  const [newTool, setNewTool] = useState("");
  const [newCommand, setNewCommand] = useState("");
  const [newPath, setNewPath] = useState("");
  const [newSecretRef, setNewSecretRef] = useState("");
  const [expiryDraft, setExpiryDraft] = useState("");
  const [budgetDraft, setBudgetDraft] = useState("");
  const [warrantScope, setWarrantScope] = useState<WarrantScope>("action");
  const [probeSummary, setProbeSummary] = useState<{ ok: boolean; text: string } | null>(null);

  const [issueKey, setIssueKey] = useState("ISS-445");
  const [issueTitle, setIssueTitle] = useState("Verify OAuth callback state parameter on mobile handoff");
  const [issueAgent, setIssueAgent] = useState<CodingAgent>("Claude Code");

  const [exportedPack, setExportedPack] = useState<EvidencePackPayload | null>(null);
  const [verifyBanner, setVerifyBanner] = useState<{ valid: boolean; reason: string } | null>(null);

  useEffect(() => {
    const syncNow = () => {
      if (document.visibilityState === "visible") {
        void qc.invalidateQueries({ queryKey: ["zen-staff", orgId] });
      }
    };
    document.addEventListener("visibilitychange", syncNow);
    window.addEventListener("focus", syncNow);
    return () => {
      document.removeEventListener("visibilitychange", syncNow);
      window.removeEventListener("focus", syncNow);
    };
  }, [orgId, qc]);

  const staffQuery = useQuery<StaffEnvelopeResponse>({
    queryKey: ["zen-staff", orgId],
    queryFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error(`Failed to load AI Staff (${res.status})`);
      return res.json() as Promise<StaffEnvelopeResponse>;
    },
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["zen-staff", orgId] });
    void qc.invalidateQueries({ queryKey: ["zen-overview", orgId] });
  };

  const startSessionMutation = useMutation({
    mutationFn: async (confirmCloud?: boolean) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/sessions`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: promptTitle.trim() || "Verify OAuth token refresh on reconnect",
          codingAgent,
          originDevice,
          requestedLocation,
          confirmCloud,
        }),
      });
      return (await res.json()) as { ok: true; session: StaffSession } | { ok: false; code: string; message: string };
    },
    onSuccess: (res) => {
      if (!res.ok) {
        if (res.code === "CLOUD_CONSENT_REQUIRED") {
          setCloudConsentNotice(res.message);
          setLaunchError(null);
        } else {
          setLaunchError(res.message);
          setCloudConsentNotice(null);
        }
        return;
      }
      setCloudConsentNotice(null);
      setLaunchError(null);
      setPromptTitle("");
      setSelectedSessionId(res.session.id);
      invalidateAll();
    },
  });

  const handoffMutation = useMutation({
    mutationFn: async (input: { sessionId: string; targetLocation: StaffLocation }) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/handoff`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || data.ok === false) {
        throw new Error(data.message ?? `Handoff failed (${res.status})`);
      }
      return data;
    },
    onSuccess: () => {
      setSessionNotice({
        ok: true,
        text: "Handoff resumed at last completed journal step with WIP files, conversation, memory, and pending Warrants intact (zero secrets transferred).",
      });
      invalidateAll();
    },
    onError: (err) => {
      setSessionNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Handoff could not complete.",
      });
    },
  });

  const finishTaskMutation = useMutation({
    mutationFn: async (input: { sessionId: string; outcome: "done" | "failed" | "blocked"; reason: string }) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/finish`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error(`Finish task failed (${res.status})`);
      return res.json() as Promise<{ expiredWarrantIds: string[] }>;
    },
    onSuccess: (data, vars) => {
      setSessionNotice({
        ok: vars.outcome === "done",
        text: `Task recorded as ${vars.outcome} (${data.expiredWarrantIds.length} per-action Warrants expired; signed Evidence Pack generated).`,
      });
      invalidateAll();
    },
  });

  const crashRecoverMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/crash-recover`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      if (!res.ok) throw new Error(`Crash recovery failed (${res.status})`);
      return res.json() as Promise<{ resumedStep: number; repeatedCompletedSteps: number }>;
    },
    onSuccess: (data) => {
      setSessionNotice({
        ok: true,
        text: `Crash recovery verified: reloaded durable Restate journal from PGlite at step ${data.resumedStep} (${data.repeatedCompletedSteps} completed steps repeated).`,
      });
      invalidateAll();
    },
  });

  const staleDeviceTestMutation = useMutation({
    mutationFn: async (input: { sessionId: string; staleDeviceId: ControllingDeviceId }) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/control-input`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId: input.sessionId,
          deviceId: input.staleDeviceId,
          command: "git status",
        }),
      });
      return (await res.json()) as { ok: boolean; message?: string };
    },
    onSuccess: (data) => {
      setSessionNotice({
        ok: !data.ok,
        text: data.message ?? "Control input accepted on active controller.",
      });
      invalidateAll();
    },
  });

  const addonMutation = useMutation({
    mutationFn: async (input: { sessionId: string; name: string; kind: "skill" | "mcp"; approved: boolean }) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/addons`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      return (await res.json()) as { ok: boolean; message?: string };
    },
    onSuccess: (data) => {
      if (!data.ok) {
        setSessionNotice({ ok: false, text: data.message ?? "Approval required before attaching addon." });
      } else {
        setAddonName("");
        setSessionNotice({ ok: true, text: "Approved addon attached to session and logged in audit trail." });
      }
      invalidateAll();
    },
  });

  const connectionMutation = useMutation({
    mutationFn: async (input: { sessionId: string; online: boolean }) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/connection`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error(`Connection toggle failed (${res.status})`);
      return res.json();
    },
    onSuccess: invalidateAll,
  });

  const passMutation = useMutation({
    mutationFn: async (input: {
      addDomain?: string;
      removeDomain?: string;
      addTool?: string;
      removeTool?: string;
      addCommand?: string;
      removeCommand?: string;
      addPath?: string;
      removePath?: string;
      addSecretRef?: string;
      removeSecretRef?: string;
      budgetLimitUsd?: number;
      expiresAt?: string;
    }) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/pass`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error(`Pass update failed (${res.status})`);
      return res.json();
    },
    onSuccess: () => {
      setNewDomain("");
      setNewTool("");
      setNewCommand("");
      setNewPath("");
      setNewSecretRef("");
      setExpiryDraft("");
      setBudgetDraft("");
      invalidateAll();
    },
  });

  const policyToggleMutation = useMutation({
    mutationFn: async (input: { reachable?: boolean; policyPlugin?: string; verifiabilityPlugin?: string }) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/policy-toggle`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error(`Policy toggle failed (${res.status})`);
      return res.json() as Promise<{
        writeProbe: { message: string };
        readProbe: { message: string };
      }>;
    },
    onSuccess: (data) => {
      setProbeSummary({ ok: true, text: `${data.writeProbe.message} ${data.readProbe.message}` });
      invalidateAll();
    },
  });

  const actionProbeMutation = useMutation({
    mutationFn: async (input: {
      isWrite: boolean;
      actionKey: string;
      toolName: string;
      target: string;
      sessionId: string;
    }) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/policy-probe`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error(`Action probe failed (${res.status})`);
      return res.json() as Promise<{ allowed: boolean; message: string; status: string }>;
    },
    onSuccess: (data) => {
      setProbeSummary({ ok: data.allowed, text: `${data.status}: ${data.message}` });
      invalidateAll();
    },
  });

  const warrantMutation = useMutation({
    mutationFn: async (input: {
      warrantId: string;
      decision: "approved" | "denied" | "timeout";
      scope?: WarrantScope;
    }) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/warrants/${input.warrantId}/resolve`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision: input.decision, scope: input.scope }),
      });
      if (!res.ok) throw new Error(`Warrant decision failed (${res.status})`);
      return res.json();
    },
    onSuccess: invalidateAll,
  });

  const revokeGrantMutation = useMutation({
    mutationFn: async (grantId: string) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/grants/${grantId}/revoke`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error(`Revoke grant failed (${res.status})`);
      return res.json();
    },
    onSuccess: invalidateAll,
  });

  const assignIssueMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/assign-issue`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          issueKey,
          issueTitle,
          codingAgent: issueAgent,
          targetLocation: staff?.role.preferredTarget ?? "always_on_mac",
        }),
      });
      if (!res.ok) throw new Error(`Assign issue failed (${res.status})`);
      return res.json();
    },
    onSuccess: invalidateAll,
  });

  const planMutation = useMutation({
    mutationFn: async (input: {
      activePlan?: PlanTier;
      cloudModelAccess?: "zroute" | "byok_api_key";
      alwaysOnMacConnected?: boolean;
      preferredTarget?: "always_on_mac" | "cloud";
      roleEnabled?: boolean;
    }) => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/plan`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error(`Plan update failed (${res.status})`);
      return res.json();
    },
    onSuccess: invalidateAll,
  });

  const publishedKeyQuery = useQuery<{ orgPublicKeyHex: string; orgKeyFingerprint: string }>({
    queryKey: ["zen-staff-pubkey", orgId],
    queryFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/staff/public-key`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error(`Failed to load org public key (${res.status})`);
      return res.json() as Promise<{ orgPublicKeyHex: string; orgKeyFingerprint: string }>;
    },
    staleTime: Number.POSITIVE_INFINITY,
  });

  const gatewayQuery = useQuery<GatewayPublicResponse>({
    queryKey: ["zen-gateway", orgId],
    queryFn: async () => {
      const res = await fetch(`/api/app/organizations/${orgId}/zen/gateway`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error(`Failed to load gateway config (${res.status})`);
      return res.json() as Promise<GatewayPublicResponse>;
    },
  });

  const exportVerifyMutation = useMutation({
    mutationFn: async (mode: "clean" | "tamper_outcome" | "tamper_chain") => {
      let basePack = exportedPack;
      if (mode === "clean" || !basePack || basePack.sessionId !== activeSession?.id) {
        try {
          const packRes = await fetch(
            `/api/app/organizations/${orgId}/zen/staff/evidence-pack?sessionId=${encodeURIComponent(activeSession?.id ?? "")}`,
            { credentials: "include" },
          );
          if (!packRes.ok) throw new Error(`Evidence pack export failed (${packRes.status})`);
          basePack = (await packRes.json()) as EvidencePackPayload;
          setExportedPack(basePack);
        } catch (err) {
          if (!basePack) throw err;
        }
      }

      let candidate: EvidencePackPayload = basePack;
      if (mode === "tamper_outcome") {
        candidate = { ...basePack, taskOutcome: "forged_outcome_after_signing" };
      } else if (mode === "tamper_chain" && basePack.auditTrail.length > 0) {
        const mutatedTrail = basePack.auditTrail.map((entry, idx) =>
          idx === 0 ? { ...entry, receiptHash: `ffff${entry.receiptHash.slice(4)}` } : entry,
        );
        candidate = { ...basePack, auditTrail: mutatedTrail };
      }

      // STAFF-4.6: Verify 100% offline in the client browser using published ML-DSA-65 org public key (zero server calls)
      return verifyEvidencePackOffline(candidate, publishedKeyQuery.data?.orgPublicKeyHex);
    },
    onSuccess: (res) => {
      setVerifyBanner(res);
    },
  });

  if (staffQuery.isLoading) {
    return (
      <div className="ac-page st-page" data-testid="zen-staff-page">
        <PageHeader
          title="AI Staff"
          meta="Run Claude Code or Codex locally, on your always-on Mac mini, or in a cloud sandbox with standing Pass limits."
        />
        <LoadingList count={4} />
      </div>
    );
  }

  if (staffQuery.isError || !staffQuery.data) {
    return (
      <div className="ac-page st-page" data-testid="zen-staff-page">
        <PageHeader
          title="AI Staff"
          meta="Run Claude Code or Codex locally, on your always-on Mac mini, or in a cloud sandbox."
        />
        <ErrorState error={staffQuery.error} onRetry={() => void staffQuery.refetch()} />
      </div>
    );
  }

  const { staff, verification } = staffQuery.data;
  const sessions = staff.sessions.length > 0 ? staff.sessions : [staff.session];
  const activeSession = sessions.find((s) => s.id === selectedSessionId) ?? sessions[0] ?? staff.session;
  const pendingWarrants = staff.warrants.filter((w) => w.status === "pending");
  const sessionPendingWarrants = pendingWarrants.filter((w) => w.sessionId === activeSession.id);
  const statusMeta = statusChipProps(activeSession.status);
  const staleProbeDevice: ControllingDeviceId =
    activeSession.controllingDeviceId === "dev_macbook_pro" ? "dev_iphone" : "dev_macbook_pro";

  return (
    <div className="ac-page st-page" data-testid="zen-staff-page">
      <PageHeader
        title="AI Staff"
        meta="24/7 remote coding sessions with live device handoff, standing Agent Pass limits, and offline-verifiable evidence packs."
        actions={
          <>
            <Chip icon="plug" tone={gatewayQuery.data?.live ? "done" : "waiting"}>
              {gatewayQuery.data?.live
                ? `Live AI · ${gatewayQuery.data.accounts?.length ?? 1} pool · ${gatewayQuery.data.defaultModel || gatewayQuery.data.preset}`
                : "Demo AI · Connect ZRoute"}
            </Chip>
            <Button size="sm" variant="ghost" data-testid="staff-gateway-open-btn" onClick={() => setTab("evidence")}>
              Gateway Setup
            </Button>
            <Chip icon="shield" tone={staff.policyReachable ? "done" : "waiting"}>
              {staff.policyReachable ? `Pass Online (${staff.policyPlugin})` : "Pass Unreachable · Writes Held"}
            </Chip>
            <Chip icon="check" tone="done">
              {verification.m5ProvenanceRate} Signed ({verification.verifiedReceipts})
            </Chip>
          </>
        }
      >
        <Tabs<StaffTab>
          variant="segmented"
          label="AI Staff sections"
          value={tab}
          onValueChange={setTab}
          items={[
            { value: "sessions", label: "Sessions", count: sessions.length },
            { value: "pass", label: "Pass & Warrants", count: pendingWarrants.length },
            { value: "issueToPr", label: "Issue to PR", count: staff.role.recentRuns.length },
            { value: "evidence", label: "Evidence & Plan" },
          ]}
        >
          <TabPanel value="sessions">
            <div className="st-stack">
              <Card padded>
                <CardHeader
                  icon="computerMac"
                  title="Start a 24/7 coding session"
                  subtitle="Runs locally by default under your CLI login, uses your connected Always-on Mac mini from mobile, and asks before spending cloud hours."
                />
                <div className="st-launcher">
                  <div className="st-launcher__prompt">
                    <Input
                      value={promptTitle}
                      onChange={(e) => setPromptTitle(e.target.value)}
                      placeholder="Delegate coding work (for example: Fix OAuth token refresh on reconnect)"
                      aria-label="Session task"
                      data-testid="staff-launch-input"
                    />
                  </div>
                  <Select<CodingAgent>
                    aria-label="Coding harness"
                    value={codingAgent}
                    onValueChange={setCodingAgent}
                    options={[
                      { value: "Claude Code", label: "Claude Code" },
                      { value: "Codex", label: "Codex" },
                    ]}
                  />
                  <Select<OriginDevice>
                    aria-label="Starting device"
                    value={originDevice}
                    onValueChange={setOriginDevice}
                    options={[
                      { value: "macbook", label: "From MacBook Pro" },
                      { value: "iphone", label: "From iPhone" },
                      { value: "android", label: "From Android" },
                    ]}
                  />
                  <Select<"auto" | "laptop" | "always_on_mac" | "cloud">
                    aria-label="Execution target"
                    value={requestedLocation}
                    onValueChange={setRequestedLocation}
                    options={[
                      { value: "auto", label: "Auto (Local first)" },
                      { value: "always_on_mac", label: "Always-on Mac mini" },
                      { value: "laptop", label: "This MacBook Pro" },
                      { value: "cloud", label: "Cloud Sandbox" },
                    ]}
                  />
                  <Button
                    variant="primary"
                    icon="play"
                    loading={startSessionMutation.isPending}
                    data-testid="staff-start-btn"
                    onClick={() => startSessionMutation.mutate(false)}
                  >
                    Start session
                  </Button>
                </div>

                {cloudConsentNotice && (
                  <div className="st-consent st-feedback" key={cloudConsentNotice} data-testid="staff-cloud-consent">
                    <Alert tone="neutral">{cloudConsentNotice}</Alert>
                    <div className="st-consent__actions">
                      <Button
                        size="sm"
                        variant="primary"
                        loading={startSessionMutation.isPending}
                        onClick={() => startSessionMutation.mutate(true)}
                      >
                        Confirm Cloud Sandbox
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setCloudConsentNotice(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
                {launchError && (
                  <div className="st-feedback" key={launchError}>
                    <Alert tone="danger">{launchError}</Alert>
                  </div>
                )}
              </Card>

              <div className="st-sessions-grid">
                <section className="st-session-list" aria-label="Active and recent sessions">
                  {sessions.map((s) => {
                    const chip = statusChipProps(s.status);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        className="st-session-pick"
                        data-active={s.id === activeSession.id ? "true" : undefined}
                        data-testid={`staff-session-card-${s.id}`}
                        onClick={() => setSelectedSessionId(s.id)}
                      >
                        <div className="st-session-pick__top">
                          <span className="st-session-pick__status">
                            {s.status === "running" && <span className="st-live-dot" aria-hidden="true" />}
                            <Chip icon={chip.icon} tone={chip.tone}>
                              {chip.label}
                            </Chip>
                          </span>
                          <CountChip size="sm">{s.codingAgent}</CountChip>
                        </div>
                        <span className="st-session-pick__title">{s.title}</span>
                        <span className="st-session-pick__meta">
                          <span>{locationLabel(s.location)}</span>
                          <span>·</span>
                          <span>Step {s.currentStep}</span>
                          {s.draftPr && (
                            <>
                              <span>·</span>
                              <span>PR #{s.draftPr.number}</span>
                            </>
                          )}
                        </span>
                        <span className="st-session-pick__step">{s.outcomeReason ?? s.lastCompletedStep}</span>
                      </button>
                    );
                  })}
                </section>

                <Card padded className="st-detail" data-testid="staff-session-detail">
                  <div key={activeSession.id} className="st-detail__swap">
                    <div className="st-hero">
                      <div className="st-hero__lead">
                        <ComputerPortrait
                          kind={portraitForSession(activeSession)}
                          state={activeSession.status === "paused_offline" ? "paused" : "online"}
                          size={48}
                        />
                        <div className="st-hero__copy">
                          <h2 className="st-hero__title">{activeSession.title}</h2>
                          <p className="st-hero__sub">
                            Execution: <strong>{locationLabel(activeSession.location)}</strong> · Controlled by{" "}
                            <strong>{activeSession.controllingDevice}</strong> · Watching:{" "}
                            {activeSession.watchingDevices.join(", ")}
                          </p>
                        </div>
                      </div>
                      <div className="st-hero__badges">
                        <Chip icon={statusMeta.icon} tone={statusMeta.tone}>
                          {statusMeta.label}
                        </Chip>
                        <Button
                          size="sm"
                          variant="default"
                          icon={activeSession.status === "paused_offline" ? "play" : "pause"}
                          loading={connectionMutation.isPending}
                          data-testid="staff-offline-toggle"
                          onClick={() =>
                            connectionMutation.mutate({
                              sessionId: activeSession.id,
                              online: activeSession.status === "paused_offline",
                            })
                          }
                        >
                          {activeSession.status === "paused_offline" ? "Resume connection" : "Simulate offline pause"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon="undo"
                          loading={crashRecoverMutation.isPending}
                          data-testid="staff-crash-recover"
                          onClick={() => crashRecoverMutation.mutate(activeSession.id)}
                        >
                          Replay after crash
                        </Button>
                        {activeSession.outcome === null && (
                          <>
                            <Button
                              size="sm"
                              variant="default"
                              icon="check"
                              loading={finishTaskMutation.isPending}
                              data-testid="staff-finish-done"
                              onClick={() =>
                                finishTaskMutation.mutate({
                                  sessionId: activeSession.id,
                                  outcome: "done",
                                  reason: "Completed verification checks and signed task Evidence Pack.",
                                })
                              }
                            >
                              Mark Done
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={finishTaskMutation.isPending}
                              data-testid="staff-finish-blocked"
                              onClick={() =>
                                finishTaskMutation.mutate({
                                  sessionId: activeSession.id,
                                  outcome: "blocked",
                                  reason: "Blocked: awaiting upstream schema confirmation before modifying migration.",
                                })
                              }
                            >
                              Mark Blocked
                            </Button>
                          </>
                        )}
                      </div>
                    </div>

                    {(activeSession.outcome === "failed" || activeSession.outcome === "blocked") &&
                      activeSession.outcomeReason && <Alert tone="danger">{activeSession.outcomeReason}</Alert>}

                    {sessionNotice && (
                      <div className="st-feedback" key={sessionNotice.text}>
                        <Alert tone={sessionNotice.ok ? "neutral" : "danger"}>{sessionNotice.text}</Alert>
                      </div>
                    )}

                    <div className="st-handoff-bar">
                      <span className="st-handoff-bar__label">
                        Move execution or take over control (one writer at a time, secrets never move):
                      </span>
                      <div className="st-handoff-bar__btns">
                        {(
                          [
                            {
                              loc: "laptop",
                              label: "MacBook Pro",
                              icon: "computerMac",
                              active:
                                activeSession.location === "laptop" &&
                                activeSession.controllingDeviceId === "dev_macbook_pro",
                            },
                            {
                              loc: "always_on_mac",
                              label: "Always-on Mac mini",
                              icon: "computerMac",
                              active:
                                activeSession.location === "always_on_mac" &&
                                activeSession.controllingDeviceId === "dev_mac_mini",
                            },
                            {
                              loc: "cloud",
                              label: "Cloud Sandbox",
                              icon: "cloud",
                              active:
                                activeSession.location === "cloud" &&
                                activeSession.controllingDeviceId === "dev_cloud_sandbox",
                            },
                            {
                              loc: "iphone",
                              label: "Take Over on iPhone",
                              icon: "phone",
                              active: activeSession.controllingDeviceId === "dev_iphone",
                            },
                            {
                              loc: "android",
                              label: "Take Over on Android",
                              icon: "phone",
                              active: activeSession.controllingDeviceId === "dev_android",
                            },
                          ] as const
                        ).map((target) => (
                          <Button
                            key={target.loc}
                            size="sm"
                            variant={target.active ? "primary" : "default"}
                            icon={target.icon}
                            disabled={target.active || handoffMutation.isPending}
                            data-testid={`staff-handoff-${target.loc}`}
                            onClick={() =>
                              handoffMutation.mutate({
                                sessionId: activeSession.id,
                                targetLocation: target.loc,
                              })
                            }
                          >
                            {target.label}
                          </Button>
                        ))}
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={staleDeviceTestMutation.isPending}
                          data-testid="staff-stale-device-test"
                          onClick={() =>
                            staleDeviceTestMutation.mutate({
                              sessionId: activeSession.id,
                              staleDeviceId: staleProbeDevice,
                            })
                          }
                        >
                          Test watching-device lock
                        </Button>
                      </div>
                    </div>

                    <FactStrip
                      facts={[
                        {
                          key: "branch",
                          icon: "gitPull",
                          label: "WIP Branch",
                          value: `${activeSession.wipBranch} (${activeSession.uncommittedFiles.length} uncommitted)`,
                        },
                        {
                          key: "secrets",
                          icon: "key",
                          label: "Secrets Store (Never Transferred)",
                          value: activeSession.secretsSource,
                          tone: "done",
                        },
                        {
                          key: "cipher",
                          icon: "lock",
                          label: "Client-Encrypted Journal",
                          value: `${activeSession.encryptedEnvelope.cipher} · Blind on server`,
                          tone: "done",
                        },
                        {
                          key: "warrants",
                          icon: "shield",
                          label: "Carried Pending Warrants",
                          value: `${sessionPendingWarrants.length} active · ${activeSession.handoffCount} handoffs`,
                        },
                      ]}
                    />

                    <div>
                      <p className="st-muted" style={{ marginBottom: 8 }}>
                        Durable Restate step journal (replays from completed step {activeSession.currentStep} without
                        repeating completed steps):
                      </p>
                      <StepTrack
                        steps={activeSession.journalSteps.map((st) => ({
                          key: String(st.seq),
                          icon: st.status === "done" ? "check" : st.status === "now" ? "spinner" : "clock",
                          label: st.label,
                          time: st.time,
                          state: st.status,
                        }))}
                      />
                    </div>

                    <div className="st-two-col">
                      <div className="st-subbox">
                        <span className="st-subbox__label">Carried conversation &amp; memory</span>
                        <p className="st-muted">{activeSession.conversationSummary}</p>
                        <div className="st-chip-wrap">
                          {activeSession.memoryItems.map((mem) => (
                            <Chip key={mem}>{mem}</Chip>
                          ))}
                        </div>
                        {activeSession.uncommittedFiles.length > 0 && (
                          <p className="st-muted">
                            Uncommitted files on <code>{activeSession.wipBranch}</code>:{" "}
                            <code>{activeSession.uncommittedFiles.join(", ")}</code>
                          </p>
                        )}
                      </div>

                      <div className="st-subbox">
                        <span className="st-subbox__label">
                          Approved Skills ({activeSession.skills.length}) &amp; MCP Servers (
                          {activeSession.mcpServers.length})
                        </span>
                        <div className="st-chip-wrap">
                          {activeSession.skills.map((sk) => (
                            <Chip key={sk.id} icon="check" tone="done">
                              Skill: {sk.name}
                            </Chip>
                          ))}
                          {activeSession.mcpServers.map((mcp) => (
                            <Chip key={mcp.id} icon="plug" tone="done">
                              MCP: {mcp.name}
                            </Chip>
                          ))}
                          {activeSession.skills.length === 0 && activeSession.mcpServers.length === 0 && (
                            <span className="st-muted">No skills or MCP servers attached yet.</span>
                          )}
                        </div>
                        <div className="st-inline-form">
                          <div className="st-grow">
                            <Input
                              value={addonName}
                              onChange={(e) => setAddonName(e.target.value)}
                              placeholder="Attach skill or MCP (e.g. sentry-mcp)"
                              aria-label="Addon name"
                            />
                          </div>
                          <Select<"skill" | "mcp">
                            size="sm"
                            aria-label="Addon kind"
                            value={addonKind}
                            onValueChange={setAddonKind}
                            options={[
                              { value: "skill", label: "Skill" },
                              { value: "mcp", label: "MCP Server" },
                            ]}
                          />
                          <Button
                            size="sm"
                            variant="default"
                            disabled={!addonName.trim() || addonMutation.isPending}
                            onClick={() =>
                              addonMutation.mutate({
                                sessionId: activeSession.id,
                                name: addonName,
                                kind: addonKind,
                                approved: addonApproved,
                              })
                            }
                          >
                            {addonApproved ? "Approve & Attach" : "Test Unapproved"}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setAddonApproved((prev) => !prev)}>
                            {addonApproved ? "Mode: Approved" : "Mode: Unapproved"}
                          </Button>
                        </div>
                      </div>
                    </div>

                    <div>
                      <p className="st-muted" style={{ marginBottom: 8 }}>
                        Carried terminal history (live PTYs stay local; history travels with session; ciphertext{" "}
                        <code>{activeSession.encryptedEnvelope.ciphertextB64.slice(0, 20)}...</code>):
                      </p>
                      <pre className="st-terminal">{activeSession.terminalHistory.join("\n")}</pre>
                    </div>

                    <CardFooter icon="shield">
                      Secrets never travel in handoff payloads, model prompts, audit logs, or evidence packs. Each
                      runner reads credentials directly from its local OS Keychain or cloud vault.
                    </CardFooter>
                  </div>
                </Card>
              </div>
            </div>
          </TabPanel>

          <TabPanel value="pass">
            <div className="st-stack">
              <div className="st-two-col">
                <Card padded data-testid="staff-pass-inspector">
                  <CardHeader
                    icon="shield"
                    title="Standing Agent Pass (All 7 Limits)"
                    subtitle={`Plugin ${staff.policyPlugin} bounds tools, commands, paths, network destinations, secret references, budget, and expiry.`}
                  />
                  <div className="st-stack">
                    <div>
                      <div className="st-budget-head" style={{ marginBottom: 6 }}>
                        <span>
                          Monthly Pass spend cap · Expires <code>{staff.pass.expiresAt.slice(0, 10)}</code>
                        </span>
                        <strong>
                          ${staff.pass.budgetUsedUsd.toFixed(2)} / ${staff.pass.budgetLimitUsd.toFixed(2)}
                        </strong>
                      </div>
                      <Meter
                        value={staff.pass.budgetUsedUsd}
                        max={staff.pass.budgetLimitUsd}
                        label="Agent Pass monthly budget"
                        marks={[80]}
                      />
                    </div>

                    <div className="st-inline-form">
                      <div className="st-grow">
                        <Input
                          value={budgetDraft}
                          onChange={(e) => setBudgetDraft(e.target.value)}
                          placeholder={`Update cap in USD (current $${staff.pass.budgetLimitUsd})`}
                          aria-label="Monthly Pass budget USD"
                        />
                      </div>
                      <Button
                        size="sm"
                        disabled={!Number(budgetDraft) || passMutation.isPending}
                        onClick={() => passMutation.mutate({ budgetLimitUsd: Number(budgetDraft) })}
                      >
                        Save cap
                      </Button>
                    </div>

                    <div>
                      <p className="st-muted" style={{ marginBottom: 6 }}>
                        Allowed tools ({staff.pass.allowedTools.length}):
                      </p>
                      <div className="st-chip-wrap" style={{ marginBottom: 8 }}>
                        {staff.pass.allowedTools.map((tool) => (
                          <Chip key={tool} icon="code">
                            {tool}{" "}
                            <button
                              type="button"
                              aria-label={`Remove tool ${tool}`}
                              className="st-chip-remove"
                              onClick={() => passMutation.mutate({ removeTool: tool })}
                            >
                              ×
                            </button>
                          </Chip>
                        ))}
                      </div>
                      <div className="st-inline-form">
                        <div className="st-grow">
                          <Input
                            value={newTool}
                            onChange={(e) => setNewTool(e.target.value)}
                            placeholder="Add allowed tool (e.g. grep_search)"
                            aria-label="Allowed tool"
                          />
                        </div>
                        <Button
                          size="sm"
                          icon="plus"
                          disabled={!newTool.trim() || passMutation.isPending}
                          onClick={() => passMutation.mutate({ addTool: newTool })}
                        >
                          Add tool
                        </Button>
                      </div>
                    </div>

                    <div>
                      <p className="st-muted" style={{ marginBottom: 6 }}>
                        Allowed commands ({staff.pass.allowedCommands.length}) &amp; workspace paths (
                        {staff.pass.allowedPaths.length}):
                      </p>
                      <div className="st-chip-wrap" style={{ marginBottom: 8 }}>
                        {staff.pass.allowedCommands.map((cmd) => (
                          <Chip key={cmd}>
                            {cmd}{" "}
                            <button
                              type="button"
                              aria-label={`Remove command ${cmd}`}
                              className="st-chip-remove"
                              onClick={() => passMutation.mutate({ removeCommand: cmd })}
                            >
                              ×
                            </button>
                          </Chip>
                        ))}
                        {staff.pass.allowedPaths.map((p) => (
                          <Chip key={p} icon="lock" tone="done">
                            {p}{" "}
                            {staff.pass.allowedPaths.length > 1 && (
                              <button
                                type="button"
                                aria-label={`Remove path ${p}`}
                                className="st-chip-remove"
                                onClick={() => passMutation.mutate({ removePath: p })}
                              >
                                ×
                              </button>
                            )}
                          </Chip>
                        ))}
                      </div>
                      <div className="st-inline-form" style={{ marginBottom: 8 }}>
                        <div className="st-grow">
                          <Input
                            value={newCommand}
                            onChange={(e) => setNewCommand(e.target.value)}
                            placeholder="Add allowed command (e.g. cargo clippy)"
                            aria-label="Allowed command"
                          />
                        </div>
                        <Button
                          size="sm"
                          icon="plus"
                          disabled={!newCommand.trim() || passMutation.isPending}
                          onClick={() => passMutation.mutate({ addCommand: newCommand })}
                        >
                          Add command
                        </Button>
                      </div>
                      <div className="st-inline-form">
                        <div className="st-grow">
                          <Input
                            value={newPath}
                            onChange={(e) => setNewPath(e.target.value)}
                            placeholder="Add workspace path (e.g. /workspace/docs/**)"
                            aria-label="Allowed workspace path"
                          />
                        </div>
                        <Button
                          size="sm"
                          icon="plus"
                          disabled={!newPath.trim() || passMutation.isPending}
                          onClick={() => passMutation.mutate({ addPath: newPath })}
                        >
                          Add path
                        </Button>
                      </div>
                    </div>

                    <div>
                      <p className="st-muted" style={{ marginBottom: 6 }}>
                        Allowed secret references (names only, raw values never exposed):
                      </p>
                      <div className="st-chip-wrap" style={{ marginBottom: 8 }}>
                        {staff.pass.allowedSecrets.map((sec) => (
                          <Chip key={sec} icon="key">
                            {sec}{" "}
                            <button
                              type="button"
                              aria-label={`Remove secret ${sec}`}
                              className="st-chip-remove"
                              onClick={() => passMutation.mutate({ removeSecretRef: sec })}
                            >
                              ×
                            </button>
                          </Chip>
                        ))}
                      </div>
                      <div className="st-inline-form" style={{ marginBottom: 8 }}>
                        <div className="st-grow">
                          <Input
                            value={newSecretRef}
                            onChange={(e) => setNewSecretRef(e.target.value)}
                            placeholder="Grant secret reference (e.g. SENTRY_AUTH_TOKEN)"
                            aria-label="Allowed secret reference"
                          />
                        </div>
                        <Button
                          size="sm"
                          icon="plus"
                          disabled={!newSecretRef.trim() || passMutation.isPending}
                          onClick={() => passMutation.mutate({ addSecretRef: newSecretRef })}
                        >
                          Grant ref
                        </Button>
                      </div>
                      <div className="st-inline-form">
                        <div className="st-grow">
                          <Input
                            value={expiryDraft}
                            onChange={(e) => setExpiryDraft(e.target.value)}
                            placeholder={`Update Pass expiry ISO (current ${staff.pass.expiresAt.slice(0, 10)})`}
                            aria-label="Pass expiry ISO date"
                          />
                        </div>
                        <Button
                          size="sm"
                          disabled={!expiryDraft.trim() || passMutation.isPending}
                          onClick={() => passMutation.mutate({ expiresAt: expiryDraft })}
                        >
                          Save expiry
                        </Button>
                      </div>
                    </div>

                    <div>
                      <p className="st-muted" style={{ marginBottom: 6 }}>
                        Allowed outbound network destinations ({staff.pass.networkAllowlist.length}):
                      </p>
                      <div className="st-chip-wrap" style={{ marginBottom: 10 }}>
                        {staff.pass.networkAllowlist.map((domain) => (
                          <Chip key={domain} icon="globe">
                            {domain}{" "}
                            <button
                              type="button"
                              aria-label={`Remove ${domain}`}
                              className="st-chip-remove"
                              onClick={() => passMutation.mutate({ removeDomain: domain })}
                            >
                              ×
                            </button>
                          </Chip>
                        ))}
                      </div>
                      <div className="st-inline-form">
                        <div className="st-grow">
                          <Input
                            value={newDomain}
                            onChange={(e) => setNewDomain(e.target.value)}
                            placeholder="Add allowed domain (for example: staging.commandoss.com)"
                            aria-label="Allowed domain"
                          />
                        </div>
                        <Button
                          size="sm"
                          icon="plus"
                          disabled={!newDomain.trim() || passMutation.isPending}
                          onClick={() => passMutation.mutate({ addDomain: newDomain })}
                        >
                          Add host
                        </Button>
                      </div>
                    </div>
                  </div>
                </Card>

                <Card padded>
                  <CardHeader
                    icon="plug"
                    title="Pluggable Policy & Outage Guard"
                    subtitle="Switch policy/verifiability adapters at runtime. When policy is unreachable, writes hold safely while reads continue."
                    action={
                      <Button
                        size="sm"
                        variant={staff.policyReachable ? "default" : "primary"}
                        loading={policyToggleMutation.isPending}
                        data-testid="staff-policy-outage-btn"
                        onClick={() => policyToggleMutation.mutate({ reachable: !staff.policyReachable })}
                      >
                        {staff.policyReachable ? "Simulate Policy Outage" : "Restore Policy Plugin"}
                      </Button>
                    }
                  />
                  <div className="st-stack">
                    <div className="st-inline-form">
                      <div className="st-grow">
                        <Select<string>
                          aria-label="Policy plugin adapter"
                          value={staff.policyPlugin}
                          onValueChange={(policyPlugin) => policyToggleMutation.mutate({ policyPlugin })}
                          options={staff.availablePolicyPlugins.map((p) => ({
                            value: p,
                            label: `Policy: ${p}`,
                          }))}
                        />
                      </div>
                      <div className="st-grow">
                        <Select<string>
                          aria-label="Verifiability plugin adapter"
                          value={staff.verifiabilityPlugin}
                          onValueChange={(verifiabilityPlugin) => policyToggleMutation.mutate({ verifiabilityPlugin })}
                          options={staff.availableVerifiabilityPlugins.map((v) => ({
                            value: v,
                            label: `Proof: ${v}`,
                          }))}
                        />
                      </div>
                    </div>

                    <FactStrip
                      facts={[
                        {
                          key: "write",
                          icon: staff.policyReachable ? "waiting" : "pause",
                          label: "Write Actions (edit, push, merge, spend)",
                          value: staff.policyReachable ? "Checked via Pass & Warrant" : "Held until policy answers",
                          tone: staff.policyReachable ? "neutral" : "waiting",
                        },
                        {
                          key: "read",
                          icon: "check",
                          label: "Read Actions (read_file, search, status)",
                          value: "Allowed inside sandbox",
                          tone: "done",
                        },
                      ]}
                    />

                    <div className="st-inline-form">
                      <Button
                        size="sm"
                        variant="default"
                        loading={actionProbeMutation.isPending}
                        onClick={() =>
                          actionProbeMutation.mutate({
                            isWrite: false,
                            actionKey: "fs:read",
                            toolName: "read_file",
                            target: "/workspace/ergo-labs/README.md",
                            sessionId: activeSession.id,
                          })
                        }
                      >
                        Probe Read
                      </Button>
                      <Button
                        size="sm"
                        variant="default"
                        loading={actionProbeMutation.isPending}
                        onClick={() =>
                          actionProbeMutation.mutate({
                            isWrite: true,
                            actionKey: "ci:edit_config",
                            toolName: "edit_file",
                            target: "/workspace/ergo-labs/.github/workflows/ci.yml",
                            sessionId: activeSession.id,
                          })
                        }
                      >
                        Probe CI Edit (Warrant)
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={actionProbeMutation.isPending}
                        onClick={() =>
                          actionProbeMutation.mutate({
                            isWrite: true,
                            actionKey: "fs:escape",
                            toolName: "edit_file",
                            target: "/etc/hosts",
                            sessionId: activeSession.id,
                          })
                        }
                      >
                        Probe Path Escape
                      </Button>
                    </div>

                    {probeSummary && (
                      <div className="st-feedback" key={probeSummary.text}>
                        <Alert tone={probeSummary.ok ? "neutral" : "danger"}>{probeSummary.text}</Alert>
                      </div>
                    )}

                    <div>
                      <p className="st-muted" style={{ marginBottom: 6 }}>
                        Standing Always-Warrant grants ({staff.pass.alwaysGrants.length}):
                      </p>
                      {staff.pass.alwaysGrants.length === 0 ? (
                        <p className="st-muted">
                          No standing Always grants added yet. Approve a Warrant below with scope set to Always to add
                          it to the Pass, and revoke it anytime to require a Warrant again.
                        </p>
                      ) : (
                        <List>
                          {staff.pass.alwaysGrants.map((g) => (
                            <ListRow
                              key={g.id}
                              lead={<Icon name="check" size={16} />}
                              title={g.label}
                              meta={`${g.actionKey} · Added by ${g.addedBy}`}
                              trailing={
                                <Button size="sm" variant="ghost" onClick={() => revokeGrantMutation.mutate(g.id)}>
                                  Revoke
                                </Button>
                              }
                            />
                          ))}
                        </List>
                      )}
                    </div>
                  </div>
                </Card>
              </div>

              <Card padded>
                <CardHeader
                  icon="approve"
                  title="Warrant Queue (Out-of-Pass Actions)"
                  subtitle="Notifies macOS desktop and iOS/Android apps. Default scope is this action only (expires when task ends); timed-out Warrants deny the action and mark the task blocked."
                  action={
                    <Select<WarrantScope>
                      size="sm"
                      aria-label="Approval scope"
                      value={warrantScope}
                      onValueChange={setWarrantScope}
                      options={[
                        { value: "action", label: "Scope: This action only (default)" },
                        { value: "session", label: "Scope: This session" },
                        { value: "always", label: "Scope: Always (add to Pass)" },
                      ]}
                    />
                  }
                />
                <div className="st-stack">
                  {staff.warrants.map((w) => (
                    <div key={w.id} className="st-warrant-row" data-testid={`staff-warrant-${w.id}`}>
                      <div className="st-warrant-row__head">
                        <div>
                          <div className="st-warrant-row__title">{w.title}</div>
                          <div className="st-warrant-row__meta">
                            {w.toolName} · {w.target}
                            {w.estimatedSpendUsd > 0 ? ` · est. $${w.estimatedSpendUsd.toFixed(2)}` : ""}
                            {w.notifiedDesktop && w.notifiedMobile ? " · Notified Desktop + Mobile" : ""}
                          </div>
                          {w.agentFeedback && <div className="st-muted">{w.agentFeedback}</div>}
                        </div>
                        <Chip
                          icon={w.status === "pending" ? "waiting" : w.status === "approved" ? "check" : "close"}
                          tone={w.status === "pending" ? "waiting" : w.status === "approved" ? "done" : "neutral"}
                        >
                          {w.status === "pending" ? "Needs Warrant" : `${w.status} (${w.scope})`}
                        </Chip>
                      </div>
                      {w.status === "pending" && (
                        <div className="st-warrant-row__actions">
                          <Button
                            size="sm"
                            variant="primary"
                            icon="check"
                            disabled={!staff.policyReachable || warrantMutation.isPending}
                            onClick={() =>
                              warrantMutation.mutate({
                                warrantId: w.id,
                                decision: "approved",
                                scope: warrantScope,
                              })
                            }
                          >
                            Approve ({warrantScope})
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={warrantMutation.isPending}
                            onClick={() =>
                              warrantMutation.mutate({
                                warrantId: w.id,
                                decision: "denied",
                                scope: "action",
                              })
                            }
                          >
                            Deny
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={warrantMutation.isPending}
                            onClick={() =>
                              warrantMutation.mutate({
                                warrantId: w.id,
                                decision: "timeout",
                              })
                            }
                          >
                            Simulate Timeout
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          </TabPanel>

          <TabPanel value="issueToPr">
            <div className="st-stack">
              <Card padded>
                <CardHeader
                  icon="gitPull"
                  title="Built-in Role: Linear Issue to GitHub Draft PR"
                  subtitle={`Tracker interface (${staff.trackerPlugin}) + Git host interface (${staff.gitHostPlugin}). Marks the issue In Progress, works on a dedicated issue branch, opens a Draft PR with change & test summaries, and posts the outcome back to Linear.`}
                  action={
                    <div className="st-inline-form">
                      <Button
                        size="sm"
                        variant={staff.role.enabled ? "default" : "primary"}
                        onClick={() => planMutation.mutate({ roleEnabled: !staff.role.enabled })}
                      >
                        {staff.role.enabled ? "Role: Enabled" : "Enable Role"}
                      </Button>
                      <Select<"always_on_mac" | "cloud">
                        size="sm"
                        aria-label="Role execution target"
                        value={staff.role.preferredTarget}
                        onValueChange={(preferredTarget) => planMutation.mutate({ preferredTarget })}
                        options={[
                          {
                            value: "always_on_mac",
                            label: staff.alwaysOnMacConnected
                              ? "Run on Always-on Mac mini (Preselected)"
                              : "Run on Always-on Mac mini",
                          },
                          { value: "cloud", label: "Run in Cloud Sandbox" },
                        ]}
                      />
                    </div>
                  }
                />
                <div className="st-inline-form">
                  <div style={{ width: 130 }}>
                    <Input
                      value={issueKey}
                      onChange={(e) => setIssueKey(e.target.value)}
                      placeholder="ISS-445"
                      aria-label="Linear issue key"
                    />
                  </div>
                  <div className="st-grow">
                    <Input
                      value={issueTitle}
                      onChange={(e) => setIssueTitle(e.target.value)}
                      placeholder="Issue summary"
                      aria-label="Linear issue title"
                    />
                  </div>
                  <Select<CodingAgent>
                    aria-label="Role coding harness"
                    value={issueAgent}
                    onValueChange={setIssueAgent}
                    options={[
                      { value: "Claude Code", label: "Claude Code" },
                      { value: "Codex", label: "Codex" },
                    ]}
                  />
                  <Button
                    variant="primary"
                    icon="gitPull"
                    disabled={!staff.role.enabled}
                    loading={assignIssueMutation.isPending}
                    data-testid="staff-assign-issue-btn"
                    onClick={() => assignIssueMutation.mutate()}
                  >
                    Turn into Draft PR
                  </Button>
                </div>
                <CardFooter icon="info">
                  Default role Pass permits Draft PR creation on the issue branch only. Merging PRs, pushing to other
                  branches, changing CI workflows, or reading ungranted secrets always requires a Warrant.
                </CardFooter>
              </Card>

              <Card padded>
                <CardHeader
                  icon="checks"
                  title="Recent Issue-to-Draft-PR Runs"
                  subtitle="Every run records what changed, test suite counts, Linear status updates, and an ML-DSA-65 receipt."
                />
                <List>
                  {staff.role.recentRuns.map((run) => (
                    <ListRow
                      key={run.id}
                      lead={<Icon name="gitPull" size={16} />}
                      title={`${run.issueKey} · ${run.issueTitle}`}
                      meta={`${run.repo}#${run.draftPrNumber} (${run.branch}) · ${run.codingAgent} on ${locationLabel(run.targetLocation)} · ${run.whatChanged} · ${run.testsSummary} · Linear: ${run.linearStatus}`}
                      trailing={
                        <span style={{ flexShrink: 0, whiteSpace: "nowrap" }}>
                          <Chip icon="check" tone="done">
                            {`Draft #${run.draftPrNumber}`}
                          </Chip>
                        </span>
                      }
                    />
                  ))}
                </List>
              </Card>
            </div>
          </TabPanel>

          <TabPanel value="evidence">
            <div className="st-stack">
              <ZRouteGatewayPanel
                orgId={orgId}
                gateway={gatewayQuery.data}
                onGatewayUpdated={() => {
                  void qc.invalidateQueries({ queryKey: ["zen-gateway", orgId] });
                  void qc.invalidateQueries({ queryKey: ["zen-overview", orgId] });
                  void qc.invalidateQueries({ queryKey: ["zen-staff", orgId] });
                }}
              />

              <div className="st-two-col">
                <Card padded>
                  <CardHeader
                    icon="shield"
                    title="Signed Evidence Pack (Offline Verifiable)"
                    subtitle={`Plugin ${staff.verifiabilityPlugin} exports the hash-chained audit trail, Pass summary, Warrants used, and task outcome signed with the organization KMS public key.`}
                  />
                  <div className="st-stack">
                    <div className="st-inline-form">
                      <Button
                        variant="primary"
                        icon="download"
                        loading={exportVerifyMutation.isPending}
                        data-testid="staff-export-verify-btn"
                        onClick={() => exportVerifyMutation.mutate("clean")}
                      >
                        Export &amp; Verify Offline
                      </Button>
                      {exportedPack && (
                        <Button
                          variant="default"
                          icon="download"
                          data-testid="staff-download-pack-btn"
                          onClick={() => downloadEvidencePackJson(exportedPack)}
                        >
                          Download .json
                        </Button>
                      )}
                      <Button
                        variant="default"
                        loading={exportVerifyMutation.isPending}
                        data-testid="staff-tamper-pack-btn"
                        onClick={() => exportVerifyMutation.mutate("tamper_outcome")}
                      >
                        Simulate Tampered Pack
                      </Button>
                      <Button
                        variant="ghost"
                        loading={exportVerifyMutation.isPending}
                        data-testid="staff-tamper-chain-btn"
                        onClick={() => exportVerifyMutation.mutate("tamper_chain")}
                      >
                        Simulate Log Tamper
                      </Button>
                    </div>

                    {verifyBanner && (
                      <div className="st-feedback" key={verifyBanner.reason}>
                        <Alert tone={verifyBanner.valid ? "neutral" : "danger"}>{verifyBanner.reason}</Alert>
                      </div>
                    )}

                    {exportedPack && (
                      <FactStrip
                        facts={[
                          {
                            key: "key",
                            icon: "key",
                            label: "Org KMS Key Fingerprint",
                            value: exportedPack.orgKeyFingerprint,
                          },
                          {
                            key: "receipts",
                            icon: "checks",
                            label: "Chained Audit Entries",
                            value: `${exportedPack.receiptCount} verified`,
                            tone: "done",
                          },
                          {
                            key: "secrets",
                            icon: "lock",
                            label: "Secrets / Operator Plaintext",
                            value: "false / false (blind)",
                            tone: "done",
                          },
                        ]}
                      />
                    )}
                  </div>
                </Card>

                <Card padded>
                  <CardHeader
                    icon="cloud"
                    title="Provisional Plans & Cloud Model Routing"
                    subtitle={`Local runs on your MacBook or Always-on Mac mini are unlimited ($0). Cloud sandboxes include monthly hours ($${staff.plan.overageRateUsdPerHour.toFixed(2)}/h overage) and route models via Zroute or BYOK.`}
                  />
                  <div className="st-stack">
                    <div className="st-plan-tiers">
                      {(
                        [
                          {
                            tier: "Free ($0/mo)",
                            desc: "Unlimited own-machine runs + 10 cloud sandbox hrs/mo",
                          },
                          {
                            tier: "Pro ($20/mo)",
                            desc: "100 cloud sandbox hrs (1 vCPU, 2 GiB)",
                          },
                          {
                            tier: "Team ($40/seat)",
                            desc: "250 cloud sandbox hrs/seat, pooled across org",
                          },
                        ] as const
                      ).map((p) => (
                        <button
                          key={p.tier}
                          type="button"
                          className="st-tier"
                          data-selected={staff.plan.activePlan === p.tier ? "true" : undefined}
                          onClick={() => planMutation.mutate({ activePlan: p.tier })}
                        >
                          <span className="st-tier__name">{p.tier}</span>
                          <span className="st-tier__desc">{p.desc}</span>
                        </button>
                      ))}
                    </div>

                    <div>
                      <div className="st-budget-head" style={{ marginBottom: 6 }}>
                        <span>Cloud sandbox hours used &amp; remaining this month</span>
                        <strong>
                          {staff.plan.cloudHoursUsed}h used · {staff.plan.cloudHoursRemaining}h left of{" "}
                          {staff.plan.cloudHoursIncluded}h
                        </strong>
                      </div>
                      <Meter
                        value={staff.plan.cloudHoursUsed}
                        max={staff.plan.cloudHoursIncluded}
                        label="Cloud sandbox hours used"
                      />
                    </div>

                    <div className="st-inline-form">
                      <div className="st-grow">
                        <Select<"zroute" | "byok_api_key">
                          aria-label="Cloud model access"
                          value={staff.plan.cloudModelAccess}
                          onValueChange={(cloudModelAccess) => planMutation.mutate({ cloudModelAccess })}
                          options={[
                            { value: "zroute", label: "Cloud models: Zroute gateway (never stores prompts)" },
                            { value: "byok_api_key", label: "Cloud models: Engineer API Key (BYOK)" },
                          ]}
                        />
                      </div>
                      <Button
                        size="sm"
                        variant="default"
                        onClick={() => planMutation.mutate({ alwaysOnMacConnected: !staff.alwaysOnMacConnected })}
                      >
                        {staff.alwaysOnMacConnected ? "Always-on Mac: Connected" : "Always-on Mac: Disconnected"}
                      </Button>
                    </div>
                  </div>
                </Card>
              </div>
            </div>
          </TabPanel>
        </Tabs>
      </PageHeader>
    </div>
  );
}
