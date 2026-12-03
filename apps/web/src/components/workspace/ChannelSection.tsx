import { useEffect, useMemo, useRef, useState } from "react";
import { cx } from "../../lib/agentes/cx";
import { agentMetaOf, memberMetaOf } from "../../lib/agentes/roster";
import type {
  ActionStepPreview,
  AgentProfile,
  ApprovalCheckpoint,
  ChannelRoom,
  TeamMember,
  WorkspaceResponse,
} from "../../types";
import { AgentesAgentAvatar, AgentesPersonAvatar } from "./AgentesAvatar";
import { AgentesIcon } from "./AgentesIcon";
import {
  canMemberViewChannel,
  formatShortTime,
  handleSlugForMember,
  type StreamPreviewState,
  type WorkspaceSection,
} from "./wsTypes";

type RoomLayoutMode = "brief" | "split" | "stream";

interface RoomDeliverableSpec {
  id: string;
  title: string;
  agentHandle: string;
  status: string;
  statusTone: "ok" | "warn" | "info";
  summary: string;
  actionLabel: string;
  actionKind: "approvals" | "run" | "templates";
  runPrompt?: string;
}

interface RoomProactiveSpec {
  watchSummary: string;
  watchSchedule: string;
  watchAgent: string;
  watchPrompt: string;
  deliverables: RoomDeliverableSpec[];
}

const ROOM_PROACTIVE_SPECS: Record<string, RoomProactiveSpec> = {
  ch_uniswap_v4: {
    watchSummary: "Watching GitHub PR #421 and staging Google sign-in checks",
    watchSchedule: "Weekdays 08:30 ICT · Pauses publish for Hold to Approve",
    watchAgent: "@theo",
    watchPrompt: "@theo Re-verify desktop and iPhone Google sign-in checks for PR #421",
    deliverables: [
      {
        id: "deliv-pr421",
        title: "PR #421 · Custom-Domain Google Sign-In",
        agentHandle: "@ada",
        status: "18/18 checks OK",
        statusTone: "ok",
        summary:
          "Domain matcher updated on Mac Studio with 4 unit tests and 18 desktop and iPhone login checks passing.",
        actionLabel: "Verify Again",
        actionKind: "run",
        runPrompt: "@ada Confirm PR #421 custom-domain sign-in tests stay green on Mac Studio",
      },
      {
        id: "deliv-v240",
        title: "Release v2.4.0 & Customer Note",
        agentHandle: "@lia",
        status: "Waiting sign-off",
        statusTone: "warn",
        summary:
          "Release notes and production publish are staged in Approvals Queue for a 0.6s human Hold to Approve.",
        actionLabel: "Review Approval",
        actionKind: "approvals",
      },
    ],
  },
  ch_btc_x402: {
    watchSummary: "Watching Google Drive /Invoices and public mobile pages",
    watchSchedule: "Daily 16:00 ICT · Drafts saved without auto-sending",
    watchAgent: "@astra",
    watchPrompt: "@astra Check Google Drive for new November vendor invoices",
    deliverables: [
      {
        id: "deliv-invoices",
        title: "November Software Invoice Comparison",
        agentHandle: "@astra",
        status: "2 Gmail drafts",
        statusTone: "info",
        summary:
          "Compared 4 vendor PDFs in Google Drive against October seats and staged two renewal drafts for review.",
        actionLabel: "Compare Again",
        actionKind: "run",
        runPrompt: "@astra Compare November vendor invoices in Google Drive against last month",
      },
      {
        id: "deliv-mobile-pricing",
        title: "Pricing & Signup Responsive Check",
        agentHandle: "@theo",
        status: "Zero errors",
        statusTone: "ok",
        summary:
          "Checked 1440px desktop, 390px iPhone, and 320px narrow screens before partner links go out.",
        actionLabel: "Run Check",
        actionKind: "run",
        runPrompt: "@theo Check the public pricing page layout on iPhone and desktop",
      },
    ],
  },
  ch_hedera_treasury: {
    watchSummary: "Private leadership room · Isolated from shared & guest rooms",
    watchSchedule: "Sundays 02:00 ICT · Key backup check",
    watchAgent: "@astra",
    watchPrompt: "@astra Confirm #hedera-treasury budget notes stay hidden from shared rooms",
    deliverables: [
      {
        id: "deliv-budget",
        title: "First-Quarter Hiring & Partner Cap",
        agentHandle: "@astra",
        status: "Locked private",
        statusTone: "ok",
        summary:
          "$180k engineering hiring budget and 15% maximum partner discount cap restricted strictly to Owners and Admins.",
        actionLabel: "Check Boundary",
        actionKind: "run",
        runPrompt: "@astra Confirm #hedera-treasury budget notes stay hidden from shared rooms",
      },
    ],
  },
  ch_lp_shared: {
    watchSummary: "Scoped partner pilot room · Internal team rooms hidden",
    watchSchedule: "Tue & Fri 10:00 ICT · Pilot readiness",
    watchAgent: "@theo",
    watchPrompt: "@theo Share the latest v2.4 Google sign-in test result for our pilot",
    deliverables: [
      {
        id: "deliv-pilot",
        title: "Pilot Google Sign-In Readiness (v2.4)",
        agentHandle: "@theo",
        status: "Pilot verified",
        statusTone: "ok",
        summary:
          "Custom-domain Google sign-in checks passed across desktop and iPhone for your pilot launch.",
        actionLabel: "Refresh Status",
        actionKind: "run",
        runPrompt: "@theo Share the latest v2.4 Google sign-in test result for our pilot",
      },
    ],
  },
  ch_market_desk: {
    watchSummary: "Daily workspace digest across engineering, QA, and operations",
    watchSchedule: "Weekdays 09:00 ICT · Team summary",
    watchAgent: "@ada",
    watchPrompt: "@ada Summarize today's v2.4 sign-in fix and pending approvals",
    deliverables: [
      {
        id: "deliv-general",
        title: "Today Across Dopa",
        agentHandle: "@lia",
        status: "1 pending review",
        statusTone: "info",
        summary:
          "PR #421 passed 18 sign-in checks, 2 vendor renewal drafts are staged, and v2.4.0 awaits approval.",
        actionLabel: "Open Approvals",
        actionKind: "approvals",
      },
    ],
  },
};

function fallbackToolSteps(handle: string, channelId: string): ActionStepPreview[] {
  const key = handle.toLowerCase();
  if (channelId === "ch_hedera_treasury") {
    return [
      { step: "01", owner: "Boundary", detail: "Scoped leadership notes strictly inside #hedera-treasury", timing: "0.9 ms" },
      { step: "02", owner: "Privacy", detail: "Blocked shared and guest room memory pointers from reading note", timing: "0.8 ms" },
      { step: "03", owner: "Ledger", detail: "Recorded redacted private room boundary receipt", timing: "1.3 ms" },
    ];
  }
  if (key === "@ada") {
    return [
      { step: "01", owner: "GitHub", detail: "Inspected custom-domain OAuth callback matcher in PR #421", timing: "310 ms" },
      { step: "02", owner: "Mac Studio", detail: "Executed 4 domain invite unit tests in outbound-only sandbox", timing: "440 ms" },
      { step: "03", owner: "Ledger", detail: "Signed verified execution record with zero open firewall ports", timing: "1.4 ms" },
    ];
  }
  if (key === "@theo") {
    return [
      { step: "01", owner: "Browser", detail: "Verified Google sign-in at 1440px desktop and 390px iPhone", timing: "420 ms" },
      { step: "02", owner: "Contrast", detail: "Checked WCAG AA legibility and zero runtime console errors", timing: "260 ms" },
      { step: "03", owner: "Ledger", detail: "Saved deterministic QA receipt to workspace activity log", timing: "1.3 ms" },
    ];
  }
  if (key === "@lia") {
    return [
      { step: "01", owner: "Linear", detail: "Collected merged release tasks and QA checks from @ada and @theo", timing: "290 ms" },
      { step: "02", owner: "Gmail", detail: "Prepared plain customer release note draft without auto-sending", timing: "190 ms" },
      { step: "03", owner: "Approvals", detail: "Paused production publish behind 0.6s human Hold to Approve", timing: "1.1 ms" },
    ];
  }
  if (key === "@astra") {
    return [
      { step: "01", owner: "Google Drive", detail: "Read November vendor renewal PDFs and active seat tables", timing: "240 ms" },
      { step: "02", owner: "Gmail", detail: "Staged editable renewal reply drafts for human review", timing: "180 ms" },
      { step: "03", owner: "Boundary", detail: "Verified room visibility rules before posting summary", timing: "1.2 ms" },
    ];
  }
  return [
    { step: "01", owner: "Workspace", detail: "Checked room permissions and active Mac Studio tunnel", timing: "210 ms" },
    { step: "02", owner: "Ledger", detail: "Recorded signed activity receipt", timing: "1.3 ms" },
  ];
}

function InlineHoldApproveButton({
  disabled,
  onConfirmed,
}: {
  disabled: boolean;
  onConfirmed: () => void;
}) {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef(0);
  const firedRef = useRef(false);

  const stopHold = () => {
    setHolding(false);
    setProgress(0);
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const beginHold = () => {
    if (disabled) return;
    firedRef.current = false;
    setHolding(true);
    startRef.current = performance.now();

    const tick = (now: number) => {
      const pct = Math.min(100, ((now - startRef.current) / 600) * 100);
      setProgress(pct);
      if (pct >= 100) {
        if (!firedRef.current) {
          firedRef.current = true;
          stopHold();
          onConfirmed();
        }
        return;
      }
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
  };

  useEffect(() => () => stopHold(), []);

  return (
    <button
      type="button"
      className={cx("btn btn-primary ws-hold-btn ws-inline-hold-btn", holding && "is-holding")}
      disabled={disabled}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        beginHold();
      }}
      onPointerUp={stopHold}
      onPointerLeave={stopHold}
      onPointerCancel={stopHold}
      onBlur={stopHold}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat && !holding) {
          e.preventDefault();
          beginHold();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          stopHold();
        }
      }}
      aria-label="Hold for 0.6 seconds to approve release checkpoint"
    >
      <span className="ws-hold-fill" style={{ width: `${progress}%` }} aria-hidden="true" />
      <span className="ws-hold-label">
        {holding ? "Signing..." : "Hold 0.6s to Approve"}
      </span>
    </button>
  );
}

interface ActiveThreadTarget {
  id: string;
  authorName: string;
  authorHandle: string;
  isAgent: boolean;
  body: string;
  createdAt: string;
}

interface LocalThreadReply {
  id: string;
  authorName: string;
  authorHandle: string;
  body: string;
  at: string;
}

export function ChannelSection({
  workspace,
  channel,
  actor,
  streamState,
  chatBusy,
  approvalBusy = false,
  onApproveCheckpoint,
  membersOpen,
  onToggleMembers,
  onToggleMobileDrawer,
  onSwitchPersona,
  onRunChat,
  onOpenAgent,
  onOpenDm,
  onSelectChannel,
  onOpenSection,
}: {
  workspace: WorkspaceResponse;
  channel: ChannelRoom;
  actor: TeamMember;
  streamState: StreamPreviewState;
  chatBusy: boolean;
  approvalBusy?: boolean;
  onApproveCheckpoint?: (
    checkpoint: ApprovalCheckpoint,
    decision: "approved" | "rejected",
    reviewerId?: string,
  ) => Promise<boolean>;
  membersOpen: boolean;
  onToggleMembers: () => void;
  onToggleMobileDrawer: () => void;
  onSwitchPersona: (memberId: string) => void;
  onRunChat: (payload: {
    agentHandle: string;
    prompt: string;
    channelId?: string;
    actorId?: string;
  }) => Promise<boolean>;
  onOpenAgent: (handle: string) => void;
  onOpenDm: (memberId: string) => void;
  onSelectChannel: (channelId: string) => void;
  onOpenSection: (sec: WorkspaceSection) => void;
}) {
  const [selectedAgent, setSelectedAgent] = useState<string>(channel.activeAgent || "@ada");
  const [layoutMode, setLayoutMode] = useState<RoomLayoutMode>("brief");
  const [prompt, setPrompt] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [pinsOpen, setPinsOpen] = useState(false);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [activeThread, setActiveThread] = useState<ActiveThreadTarget | null>(null);
  const [threadReply, setThreadReply] = useState("");
  const [localThreadReplies, setLocalThreadReplies] = useState<Record<string, LocalThreadReply[]>>({});
  const [visibleLimit, setVisibleLimit] = useState<number>(80);
  const streamRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedAgent(channel.activeAgent || "@ada");
    setSearchQuery("");
    setActiveThread(null);
    setThreadReply("");
    setVisibleLimit(80);
  }, [channel.id, channel.activeAgent]);

  useEffect(() => {
    const el = streamRef.current;
    if (!el || searchQuery.trim()) return;
    el.scrollTop = el.scrollHeight;
  }, [channel.id, channel.messages.length, streamState.thinking, searchQuery]);

  const allowed = canMemberViewChannel(actor.role, channel.visibility);
  const daniel = workspace.teamMembers.find((m) => m.id === "usr_daniel");
  const tyr = workspace.teamMembers.find((m) => m.id === "usr_tyr");

  const memberById = useMemo(() => {
    const map = new Map<string, TeamMember>();
    for (const m of workspace.teamMembers) map.set(m.id, m);
    return map;
  }, [workspace.teamMembers]);

  const memberByName = useMemo(() => {
    const map = new Map<string, TeamMember>();
    for (const m of workspace.teamMembers) map.set(m.name.toLowerCase(), m);
    return map;
  }, [workspace.teamMembers]);

  const agentByHandle = useMemo(() => {
    const map = new Map<string, AgentProfile>();
    for (const a of workspace.agents) map.set(a.handle.toLowerCase(), a);
    return map;
  }, [workspace.agents]);

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return channel.messages;
    return channel.messages.filter(
      (msg) =>
        msg.body.toLowerCase().includes(q) ||
        msg.authorName.toLowerCase().includes(q) ||
        msg.authorHandle.toLowerCase().includes(q),
    );
  }, [channel.messages, searchQuery]);

  const roomPendingApprovals = useMemo(
    () =>
      workspace.approvals.filter(
        (ap) => ap.status === "pending" && (ap.channelId === channel.id || (!ap.channelId && channel.id === "ch_uniswap_v4")),
      ),
    [workspace.approvals, channel.id],
  );

  const activeRoomApproval = roomPendingApprovals[0];
  const inlineApprovalOnLastMsg = useMemo(() => {
    if (!activeRoomApproval || filteredMessages.length === 0) return false;
    const last = filteredMessages[filteredMessages.length - 1];
    if (last.authorKind !== "agent") return false;
    const expectedReceipt =
      activeRoomApproval.receiptId ??
      (activeRoomApproval.id === "chk_rel_2_4" ? "rcpt_0006" : null);
    if (expectedReceipt && last.receiptId === expectedReceipt) return true;
    const h = (
      last.authorHandle.startsWith("@") ? last.authorHandle : `@${last.authorHandle}`
    ).toLowerCase();
    return h === activeRoomApproval.agentHandle.toLowerCase();
  }, [activeRoomApproval, filteredMessages]);

  const inlineApprovalMsgId = inlineApprovalOnLastMsg
    ? filteredMessages[filteredMessages.length - 1]?.id ?? null
    : null;

  const sendPrompt = async (textOverride?: string, explicitAgent?: string) => {
    const body = (textOverride ?? prompt).trim();
    if (!body || chatBusy) return;
    if (!textOverride) setPrompt("");
    await onRunChat({
      agentHandle: explicitAgent ?? selectedAgent,
      prompt: body,
      channelId: channel.id,
      actorId: actor.id,
    });
  };

  const quickPresets =
    channel.id === "ch_btc_x402"
      ? [
          {
            label: "Compare November invoices",
            agent: "@astra",
            prompt: "@astra Compare November vendor invoices in Google Drive against last month",
          },
          {
            label: "Check mobile pricing page",
            agent: "@theo",
            prompt: "@theo Check the public pricing page layout on iPhone and desktop",
          },
        ]
      : channel.id === "ch_hedera_treasury"
        ? [
            {
              label: "Verify private room access",
              agent: "@astra",
              prompt: "@astra Confirm #hedera-treasury budget notes stay hidden from shared rooms",
            },
            {
              label: "Check Sunday key backup",
              agent: "@ada",
              prompt: "@ada Check that Sunday security key rotation is scheduled cleanly",
            },
          ]
        : channel.id === "ch_lp_shared"
          ? [
              {
                label: "Share pilot sign-in status",
                agent: "@theo",
                prompt: "@theo Share the latest v2.4 Google sign-in test result for our pilot",
              },
            ]
          : [
              {
                label: "Test Google sign-in on phone",
                agent: "@theo",
                prompt: "@theo Test custom-domain Google sign-in across desktop and iPhone screens",
              },
              {
                label: "Draft v2.4 customer note",
                agent: "@lia",
                prompt: "@lia Draft the v2.4 customer release note and pause for approval",
              },
              {
                label: "Check PR #421 tests",
                agent: "@ada",
                prompt: "@ada Check PR #421 custom-domain invite tests on Mac Studio",
              },
            ];

  const roomSpec = ROOM_PROACTIVE_SPECS[channel.id] ?? ROOM_PROACTIVE_SPECS.ch_market_desk;
  const isGuestActor = actor.role === "guest";
  const isLockedRoom = channel.visibility === "private" || channel.visibility === "guest";
  const owners = isGuestActor ? [] : workspace.teamMembers.filter((m) => m.role === "owner");
  const admins = isGuestActor ? [] : workspace.teamMembers.filter((m) => m.role === "admin");
  const engineers = isGuestActor
    ? workspace.teamMembers.filter((m) => m.id === "usr_henry")
    : workspace.teamMembers.filter((m) => m.role === "member");
  const visibleAgents = isGuestActor
    ? workspace.agents.filter((ag) => ag.handle === "@theo")
    : workspace.agents;
  const guests = workspace.teamMembers.filter((m) => m.role === "guest");
  const visibleRosterCount = !allowed
    ? 0
    : owners.length + admins.length + engineers.length + visibleAgents.length + guests.length;
  const cleanChannelSlug = channel.name.replace(/^#+/, "");
  const channelTag = `#${cleanChannelSlug}`;

  const renderDeliverablesZone = () => (
    <section
      className={cx("ws-room-deliverables", layoutMode === "stream" && "is-compact")}
      data-testid="room-pinned-deliverables"
      aria-label={`Proactive watches and pinned deliverables in ${channelTag}`}
    >
      <div className="ws-room-watch-bar">
        <div className="ws-room-watch-text">
          <span className="ws-watch-live-dot" aria-hidden="true" />
          <strong>{roomSpec.watchSummary}</strong>
          <span className="ws-room-watch-sched">{roomSpec.watchSchedule}</span>
        </div>
        <div className="ws-room-watch-actions">
          <button
            type="button"
            className="ws-btn ws-btn-ghost ws-btn-xs"
            disabled={chatBusy}
            onClick={() => void sendPrompt(roomSpec.watchPrompt, roomSpec.watchAgent)}
          >
            <AgentesIcon name="routines" size={12} />
            <span>Run Check</span>
          </button>
        </div>
      </div>

      {layoutMode !== "stream" && (
        <div className="ws-deliverables-grid">
          {roomSpec.deliverables.map((deliv) => (
            <article key={deliv.id} className="ws-deliverable-card">
              <div className="ws-deliverable-top">
                <AgentesAgentAvatar agentHandle={deliv.agentHandle} size="xs" framed={false} />
                <strong>{deliv.title}</strong>
                <span className={cx("ws-deliverable-badge", `is-${deliv.statusTone}`)}>
                  {deliv.status}
                </span>
              </div>
              <p>{deliv.summary}</p>
              <div className="ws-deliverable-foot">
                <button
                  type="button"
                  className="ws-btn ws-btn-ghost ws-btn-xs"
                  disabled={chatBusy && deliv.actionKind === "run"}
                  onClick={() => {
                    if (deliv.actionKind === "approvals") {
                      onOpenSection("approvals");
                    } else if (deliv.actionKind === "templates") {
                      onOpenSection("templates");
                    } else if (deliv.runPrompt) {
                      void sendPrompt(deliv.runPrompt, deliv.agentHandle);
                    }
                  }}
                >
                  {deliv.actionLabel}
                </button>
                <button
                  type="button"
                  className="ws-link-btn"
                  data-testid="open-deliverable-thread-btn"
                  onClick={() =>
                    setActiveThread({
                      id: deliv.id,
                      authorName: agentMetaOf(deliv.agentHandle).name,
                      authorHandle: deliv.agentHandle,
                      isAgent: true,
                      body: `${deliv.title}: ${deliv.summary}`,
                      createdAt: "Pinned deliverable",
                    })
                  }
                >
                  <AgentesIcon name="threads" size={12} />
                  <span>
                    Discuss
                    {(localThreadReplies[deliv.id]?.length ?? 0) > 0
                      ? ` (${localThreadReplies[deliv.id].length})`
                      : ""}
                  </span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="ws-channel-layout">
      <div className="ws-channel-main">
        <header className="ws-channel-header">
          <div className="ws-channel-title-group">
            <button
              type="button"
              className="ws-mobile-toggle"
              onClick={onToggleMobileDrawer}
              aria-label="Open workspace navigation drawer"
            >
              <AgentesIcon name="sidebarLeft" size={16} />
            </button>

            <h1 className="ws-channel-heading">
              {isLockedRoom ? (
                <>
                  <span className="ws-channel-sigil">
                    <AgentesIcon name="lock" size={15} />
                  </span>
                  <span>
                    <span className="sr-only">#</span>
                    {cleanChannelSlug}
                  </span>
                </>
              ) : (
                <span>
                  <span className="ws-channel-hash">#</span>
                  {cleanChannelSlug}
                </span>
              )}
            </h1>

            <span className="ws-channel-vis">{channel.visibility}</span>
            <p className="ws-channel-topic" title={channel.summary}>
              {channel.summary}
            </p>
          </div>

          <div className="ws-channel-tools">
            {allowed && (
              <div
                className="ws-room-mode-seg"
                data-testid="room-layout-mode"
                role="group"
                aria-label="Room layout mode"
              >
                {(
                  [
                    ["brief", "Brief + Stream"],
                    ["split", "Split Board"],
                    ["stream", "Focus Chat"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    className={cx("ws-room-mode-btn", layoutMode === mode && "is-active")}
                    onClick={() => setLayoutMode(mode)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <label className="ws-channel-search">
              <AgentesIcon name="search" size={13} />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`in: ${channelTag}`}
                aria-label={`Search messages in ${channelTag}`}
              />
            </label>

            <button
              type="button"
              className={cx("ws-tool-btn", pinsOpen && "is-active")}
              onClick={() => setPinsOpen((v) => !v)}
              aria-expanded={pinsOpen}
              title="Pinned room safety note"
            >
              <AgentesIcon name="pin" size={14} />
              <span>Rules</span>
            </button>

            <button
              type="button"
              className="ws-tool-btn"
              onClick={() => onOpenSection("threads")}
              title="All workspace threads"
            >
              <AgentesIcon name="threads" size={14} />
              <span>Threads</span>
            </button>

            <button
              type="button"
              className={cx("ws-tool-btn", membersOpen && "is-active")}
              onClick={onToggleMembers}
              aria-label="Toggle context inspector"
              aria-expanded={membersOpen}
            >
              <AgentesIcon name="members" size={14} />
              <span>{allowed ? `Members (${visibleRosterCount})` : "Members (Locked)"}</span>
            </button>
          </div>
        </header>

        {pinsOpen && (
          <div className="ws-pins-bar">
            <div className="ws-pins-item">
              <strong>Room Safety Rule</strong>
              <span>
                Every agent task is logged clearly, and big actions like shipping code or emailing
                clients wait for human approval first.
              </span>
            </div>
            <button
              type="button"
              className="ws-icon-btn"
              onClick={() => setPinsOpen(false)}
              aria-label="Dismiss pinned notice"
            >
              <AgentesIcon name="close" size={14} />
            </button>
          </div>
        )}

        {!allowed ? (
          <div className="ws-channel-guard-wrap">
            <section className="ws-acl-guard-card" aria-label="Channel access boundary">
              <div className="ws-acl-badge">
                <AgentesIcon name="lock" size={16} />
                <span>Private Room Guard</span>
              </div>
              <h2>
                {actor.name} ({actor.title}) cannot view {channelTag}
              </h2>
              <p>
                {channel.isolationNote ||
                  (channel.visibility === "private"
                    ? "Only workspace owners and admins can open this private room. Shared rooms never see these messages."
                    : "External guests can only view and reply inside #lp-shared.")}
              </p>

              <div className="ws-acl-actions">
                {daniel && (channel.visibility === "private" || actor.role === "guest") && (
                  <button
                    type="button"
                    className="ws-btn ws-btn-primary"
                    onClick={() => onSwitchPersona(daniel.id)}
                  >
                    Switch persona to Daniel Lam (Owner)
                  </button>
                )}
                {tyr && channel.visibility === "private" && (
                  <button
                    type="button"
                    className="ws-btn ws-btn-ghost"
                    onClick={() => onSwitchPersona(tyr.id)}
                  >
                    Switch persona to Tyr (Admin)
                  </button>
                )}
                {channel.visibility !== "guest" && (
                  <button
                    type="button"
                    className="ws-btn ws-btn-ghost"
                    onClick={() => onSelectChannel("ch_lp_shared")}
                  >
                    Open #lp-shared
                  </button>
                )}
              </div>
            </section>
          </div>
        ) : (
          <div className={cx("ws-room-body", layoutMode === "split" && "is-split")}>
            {renderDeliverablesZone()}

            <div className="ws-room-conversation-col">
              <div
                ref={streamRef}
                className="ws-channel-stream"
                role="log"
                aria-label={`Messages in ${channelTag}`}
              >
                <div className="ws-day-divider">
                  <span>Today · Asia/Ho_Chi_Minh</span>
                </div>

                {!searchQuery.trim() && filteredMessages.length > visibleLimit && (
                  <div className="ws-msg-window-bar">
                    <button
                      type="button"
                      className="ws-btn ws-btn-ghost ws-btn-xs"
                      data-testid="load-earlier-messages-btn"
                      onClick={() => setVisibleLimit((prev) => prev + 80)}
                    >
                      Show {Math.min(80, filteredMessages.length - visibleLimit)} earlier messages (
                      {filteredMessages.length - visibleLimit} older)
                    </button>
                  </div>
                )}

                {(searchQuery.trim()
                  ? filteredMessages
                  : filteredMessages.slice(-visibleLimit)
                ).map((msg) => {
                  const isAgent = msg.authorKind === "agent";
                  const cleanHandle = msg.authorHandle.startsWith("@")
                    ? msg.authorHandle
                    : `@${msg.authorHandle}`;
                  const agentInfo = isAgent ? agentByHandle.get(cleanHandle.toLowerCase()) : undefined;
                  const personInfo = !isAgent ? memberByName.get(msg.authorName.toLowerCase()) : undefined;
                  const replyCount = localThreadReplies[msg.id]?.length ?? 0;
                  const toolsExpanded = Boolean(expandedTools[msg.id]);
                  const toolSteps = isAgent
                    ? msg.steps && msg.steps.length > 0
                      ? msg.steps
                      : fallbackToolSteps(cleanHandle, channel.id)
                    : [];
                  const inlineApproval =
                    msg.id === inlineApprovalMsgId ? roomPendingApprovals[0] : undefined;

                  return (
                    <article key={msg.id} className="ac-msg">
                      <div className="ac-msg__avatar">
                        {isAgent ? (
                          <button
                            type="button"
                            className="ws-avatar-btn"
                            onClick={() => onOpenAgent(cleanHandle)}
                            title={`Open ${msg.authorName}`}
                          >
                            <AgentesAgentAvatar
                              agentHandle={cleanHandle}
                              name={msg.authorName}
                              size="md"
                              waiting={Boolean(inlineApproval)}
                            />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="ws-avatar-btn"
                            onClick={() => personInfo && onOpenDm(personInfo.id)}
                            title={msg.authorName}
                          >
                            <AgentesPersonAvatar
                              memberId={personInfo?.id}
                              name={msg.authorName}
                              size="md"
                              presence={
                                personInfo
                                  ? memberMetaOf(personInfo.id, personInfo.name).presence
                                  : "online"
                              }
                            />
                          </button>
                        )}
                      </div>

                      <div className="ac-msg__content">
                        <header className="ac-msg__meta">
                          <strong className="ac-msg__author">{msg.authorName}</strong>
                          <span className="ws-msg-handle">{cleanHandle}</span>
                          {isAgent ? (
                            <span className="ws-role-chip is-agent">
                              {agentInfo?.role ?? agentMetaOf(cleanHandle).department}
                            </span>
                          ) : personInfo ? (
                            <span className="ws-role-chip">{personInfo.title}</span>
                          ) : null}
                          <time className="ac-msg__time">{formatShortTime(msg.createdAt)}</time>
                          {msg.receiptId && (
                            <span
                              className="ws-signed-pill"
                              title={`Verified record ${msg.receiptId}`}
                            >
                              <AgentesIcon name="check" size={11} />
                              <span>Verified</span>
                            </span>
                          )}
                        </header>

                        <div className="ac-msg__body">{msg.body}</div>

                        {toolSteps.length > 0 && (
                          <div className="ws-tool-trace">
                            <button
                              type="button"
                              className={cx("ws-tool-trace-pill", toolsExpanded && "is-open")}
                              data-testid="msg-tool-pill"
                              aria-expanded={toolsExpanded}
                              onClick={() =>
                                setExpandedTools((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                              }
                            >
                              <AgentesIcon name="check" size={11} />
                              <span>Used {toolSteps.length} tools on Mac Studio</span>
                              <span className="ws-tool-trace-meta">0 open ports</span>
                              <AgentesIcon
                                name={toolsExpanded ? "chevronDown" : "chevronRight"}
                                size={11}
                              />
                            </button>

                            {toolsExpanded && (
                              <ul className="ws-tool-trace-steps" data-testid="msg-tool-steps">
                                {toolSteps.map((st) => (
                                  <li key={`${st.step}-${st.detail}`}>
                                    <span className="ws-tool-step-idx">{st.step}</span>
                                    <strong>{st.owner}</strong>
                                    <span className="ws-tool-step-detail">{st.detail}</span>
                                    {st.timing && <time className="ws-tool-step-time">{st.timing}</time>}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}

                        {inlineApproval && (
                          <div
                            className="ws-inline-approval-card"
                            data-testid="room-inline-approval"
                          >
                            <div className="ws-inline-approval-kicker">
                              <span>Asks for your approval</span>
                              <span className="ws-inline-approval-gate">Hold 0.6s gate</span>
                            </div>
                            <strong>{inlineApproval.title}</strong>
                            <p>{inlineApproval.summary}</p>
                            <div className="ws-inline-approval-actions">
                              {onApproveCheckpoint && (
                                <InlineHoldApproveButton
                                  disabled={approvalBusy || isGuestActor}
                                  onConfirmed={() => {
                                    void onApproveCheckpoint(inlineApproval, "approved", actor.id);
                                  }}
                                />
                              )}
                              <button
                                type="button"
                                className="ws-btn ws-btn-ghost ws-btn-xs"
                                onClick={() => onOpenSection("approvals")}
                              >
                                Inspect Before &amp; After
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="ws-msg-actions">
                          <button
                            type="button"
                            className="ws-link-btn"
                            data-testid="open-thread-btn"
                            onClick={() =>
                              setActiveThread({
                                id: msg.id,
                                authorName: msg.authorName,
                                authorHandle: cleanHandle,
                                isAgent,
                                body: msg.body,
                                createdAt: formatShortTime(msg.createdAt),
                              })
                            }
                          >
                            <AgentesIcon name="threads" size={12} />
                            <span>
                              {replyCount > 0 ? `${replyCount} thread replies` : "Reply in thread"}
                            </span>
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}

                {activeRoomApproval && !inlineApprovalMsgId && (
                  <article className="ac-msg">
                    <div className="ac-msg__avatar">
                      <button
                        type="button"
                        className="ws-avatar-btn"
                        onClick={() => onOpenAgent(activeRoomApproval.agentHandle)}
                        title={`Open ${agentMetaOf(activeRoomApproval.agentHandle).name}`}
                      >
                        <AgentesAgentAvatar
                          agentHandle={activeRoomApproval.agentHandle}
                          size="md"
                          waiting
                        />
                      </button>
                    </div>
                    <div className="ac-msg__content">
                      <header className="ac-msg__meta">
                        <strong className="ac-msg__author">
                          {agentMetaOf(activeRoomApproval.agentHandle).name}
                        </strong>
                        <span className="ws-msg-handle">{activeRoomApproval.agentHandle}</span>
                        <span className="ws-role-chip is-agent">Waiting sign-off</span>
                      </header>
                      <div
                        className="ws-inline-approval-card"
                        data-testid="room-inline-approval"
                      >
                        <div className="ws-inline-approval-kicker">
                          <span>Asks for your approval</span>
                          <span className="ws-inline-approval-gate">Hold 0.6s gate</span>
                        </div>
                        <strong>{activeRoomApproval.title}</strong>
                        <p>{activeRoomApproval.summary}</p>
                        <div className="ws-inline-approval-actions">
                          {onApproveCheckpoint && (
                            <InlineHoldApproveButton
                              disabled={approvalBusy || isGuestActor}
                              onConfirmed={() => {
                                void onApproveCheckpoint(activeRoomApproval, "approved", actor.id);
                              }}
                            />
                          )}
                          <button
                            type="button"
                            className="ws-btn ws-btn-ghost ws-btn-xs"
                            onClick={() => onOpenSection("approvals")}
                          >
                            Inspect Before &amp; After
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                )}

                {streamState.thinking && (
                  <article className="ac-msg ac-msg--streaming">
                    <div className="ac-msg__avatar">
                      <AgentesAgentAvatar
                        agentHandle={streamState.agentHandle}
                        size="md"
                        busy
                      />
                    </div>
                    <div className="ac-msg__content">
                      <header className="ac-msg__meta">
                        <strong className="ac-msg__author">
                          {agentMetaOf(streamState.agentHandle).name}
                        </strong>
                        <span className="ws-msg-handle">{streamState.agentHandle}</span>
                        <span className="ws-role-chip is-live">Working</span>
                      </header>
                      <div className="ac-msg__body">{streamState.label}</div>
                      {streamState.steps.length > 0 && (
                        <ul className="ws-stream-steps">
                          {streamState.steps.map((st) => (
                            <li key={st.step}>
                              <AgentesIcon name="check" size={12} />
                              <span>
                                <strong>{st.step}:</strong> {st.detail}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </article>
                )}

                {filteredMessages.length === 0 && (
                  <div className="ws-empty-stream">
                    No messages match "{searchQuery}" inside {channelTag}.
                  </div>
                )}
              </div>

              <footer className="ws-composer-dock">
                <div className="ws-composer-presets">
                  {workspace.agents.map((ag) => (
                    <button
                      key={ag.id}
                      type="button"
                      className={cx(
                        "ws-mention-chip",
                        selectedAgent === ag.handle && "is-active",
                      )}
                      onClick={() => setSelectedAgent(ag.handle)}
                    >
                      {ag.handle}
                    </button>
                  ))}
                  <span className="ws-preset-divider" aria-hidden="true" />
                  {quickPresets.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      className="ws-preset-pill"
                      onClick={() => {
                        setSelectedAgent(preset.agent);
                        setPrompt(preset.prompt);
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <form
                  className="ac-composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendPrompt();
                  }}
                >
                  <textarea
                    rows={1}
                    className="ws-composer-input"
                    value={prompt}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setPrompt(nextVal);
                      const mentionMatch = nextVal.match(/(?:^|\s)(@(?:ada|theo|lia|astra|lodi))\b/i);
                      if (mentionMatch) {
                        setSelectedAgent(mentionMatch[1].toLowerCase());
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void sendPrompt();
                      }
                    }}
                    placeholder={`Message ${channelTag} or ask ${selectedAgent} as ${actor.name}...`}
                    aria-label={`Message ${channelTag}`}
                  />
                  <div className="ac-composer__foot">
                    <span className="ac-composer__hint">
                      Posting as <strong>{actor.name}</strong> ({handleSlugForMember(actor.id, actor.name)}) · Target{" "}
                      <strong>{selectedAgent}</strong>
                    </span>
                    <button
                      type="submit"
                      className="ws-send-btn"
                      disabled={chatBusy || !prompt.trim()}
                      aria-label="Send message"
                    >
                      <AgentesIcon name="send" size={14} />
                      <span>{chatBusy ? "Running..." : "Send"}</span>
                    </button>
                  </div>
                </form>
              </footer>
            </div>
          </div>
        )}
      </div>

      {activeThread && allowed && (
        <aside
          className="ws-thread-drawer"
          data-testid="room-thread-drawer"
          aria-label={`Thread in ${channelTag}`}
        >
          <div className="ws-thread-drawer-head">
            <div>
              <strong>Thread</strong>
              <span>{channelTag}</span>
            </div>
            <button
              type="button"
              className="ws-icon-btn"
              data-testid="close-thread-drawer-btn"
              onClick={() => setActiveThread(null)}
              aria-label="Close thread drawer"
            >
              <AgentesIcon name="close" size={15} />
            </button>
          </div>

          <div className="ws-thread-drawer-scroll">
            <article className="ws-thread-root-card">
              <div className="ws-thread-root-meta">
                {activeThread.isAgent ? (
                  <AgentesAgentAvatar agentHandle={activeThread.authorHandle} size="sm" />
                ) : (
                  <AgentesPersonAvatar name={activeThread.authorName} size="sm" />
                )}
                <div>
                  <strong>{activeThread.authorName}</strong>
                  <small>
                    {activeThread.authorHandle} · {activeThread.createdAt}
                  </small>
                </div>
              </div>
              <p>{activeThread.body}</p>
            </article>

            <div className="ws-thread-replies-list">
              {(localThreadReplies[activeThread.id] ?? []).map((rep) => (
                <article key={rep.id} className="ws-thread-reply-item">
                  <div className="ws-thread-reply-head">
                    <strong>{rep.authorName}</strong>
                    <span>{rep.authorHandle}</span>
                    <time>{rep.at}</time>
                  </div>
                  <p>{rep.body}</p>
                </article>
              ))}
              {(localThreadReplies[activeThread.id]?.length ?? 0) === 0 && (
                <p className="ws-muted-note">
                  Keep follow-up questions in this thread so {channelTag} deliverables stay clean.
                </p>
              )}
            </div>
          </div>

          <form
            className="ws-thread-reply-form"
            data-testid="thread-reply-form"
            onSubmit={(e) => {
              e.preventDefault();
              const text = threadReply.trim();
              if (!text) return;
              const entry: LocalThreadReply = {
                id: `tr_${Date.now()}`,
                authorName: actor.name,
                authorHandle: handleSlugForMember(actor.id, actor.name),
                body: text,
                at: new Date().toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                }),
              };
              setLocalThreadReplies((prev) => ({
                ...prev,
                [activeThread.id]: [...(prev[activeThread.id] ?? []), entry],
              }));
              setThreadReply("");
              const mention = text.match(/(?:^|\s)(@(?:ada|theo|lia|astra|lodi))\b/i);
              if (mention && !chatBusy) {
                void sendPrompt(text, mention[1].toLowerCase());
              }
            }}
          >
            <input
              type="text"
              value={threadReply}
              onChange={(e) => setThreadReply(e.target.value)}
              placeholder={`Reply in thread or mention ${selectedAgent}...`}
              aria-label="Reply in thread"
            />
            <button
              type="submit"
              className="ws-btn ws-btn-primary ws-btn-xs"
              disabled={!threadReply.trim()}
            >
              Reply
            </button>
          </form>
        </aside>
      )}

      <aside
        className={cx("members-side ws-inspector", membersOpen && "is-open")}
        aria-label="Channel members and context"
      >
        <div className="members-side__head">
          <strong>Room Roster</strong>
          <button
            type="button"
            className="ws-icon-btn ws-inspector-close-btn"
            onClick={onToggleMembers}
            aria-label="Close members inspector"
          >
            <AgentesIcon name="close" size={15} />
          </button>
        </div>

        <div className="members-side__scroll">
          {!allowed ? (
            <div className="ws-inspector-card" data-testid="roster-restricted">
              <div className="ws-inspector-card-row">
                <span>Acting Persona</span>
                <strong>{actor.name}</strong>
              </div>
              <div className="ws-inspector-card-row">
                <span>Room Boundary</span>
                <strong>Restricted</strong>
              </div>
              <p style={{ margin: "6px 0 0", fontSize: 12, color: "var(--ws-muted)" }}>
                Participant roster and signed memory pointers for {channelTag} stay hidden until
                authorized.
              </p>
            </div>
          ) : (
            <>
              <div className="ws-inspector-card">
                <div className="ws-inspector-card-row">
                  <span>Signed in as</span>
                  <strong>{actor.name}</strong>
                </div>
                {!isGuestActor && (
                  <>
                    <div className="ws-inspector-card-row">
                      <span>Room Access</span>
                      <strong>
                        {channel.visibility === "private"
                          ? "Private team only"
                          : channel.visibility === "guest"
                            ? "Shared with client"
                            : "Team wide"}
                      </strong>
                    </div>
                    <div className="ws-inspector-card-row">
                      <span>Saved Actions</span>
                      <strong>{workspace.signedReceiptCount} verified</strong>
                    </div>
                  </>
                )}
              </div>

              {owners.length > 0 && (
                <div className="members-group">
                  <div className="members-group__label">Owner ({owners.length})</div>
                  {owners.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="members-row ws-inspector-member"
                      data-member-id={m.id}
                      data-avatar-kind="human"
                      onClick={() => onOpenDm(m.id)}
                    >
                      <AgentesPersonAvatar
                        memberId={m.id}
                        name={m.name}
                        size="sm"
                        presence={memberMetaOf(m.id, m.name).presence}
                      />
                      <span className="members-row__text">
                        <strong>{m.name}</strong>
                        <small>{m.title}</small>
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {admins.length > 0 && (
                <div className="members-group">
                  <div className="members-group__label">Admin ({admins.length})</div>
                  {admins.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="members-row ws-inspector-member"
                      data-member-id={m.id}
                      data-avatar-kind="human"
                      onClick={() => onOpenDm(m.id)}
                    >
                      <AgentesPersonAvatar
                        memberId={m.id}
                        name={m.name}
                        size="sm"
                        presence={memberMetaOf(m.id, m.name).presence}
                      />
                      <span className="members-row__text">
                        <strong>{m.name}</strong>
                        <small>{m.title}</small>
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="members-group">
                <div className="members-group__label">Agents ({visibleAgents.length})</div>
                {visibleAgents.map((ag) => {
                  const owner = memberById.get(agentMetaOf(ag.handle).ownerId);
                  return (
                    <button
                      key={ag.id}
                      type="button"
                      className="members-row ws-inspector-member"
                      data-member-id={ag.id}
                      data-avatar-kind="agent"
                      onClick={() => onOpenAgent(ag.handle)}
                    >
                      <AgentesAgentAvatar
                        agentHandle={ag.handle}
                        name={ag.name}
                        size="sm"
                        busy={streamState.thinking && streamState.agentHandle === ag.handle}
                      />
                      <span className="members-row__text">
                        <strong>
                          {ag.name} ({ag.handle})
                        </strong>
                        <small>
                          {ag.role}
                          {!isGuestActor && owner ? ` · Lead ${owner.name}` : ""}
                        </small>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="members-group">
                <div className="members-group__label">
                  {isGuestActor ? "Room Liaison" : `Dopa Team (${engineers.length})`}
                </div>
                {engineers.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="members-row ws-inspector-member"
                    data-member-id={m.id}
                    data-avatar-kind="human"
                    onClick={() => onOpenDm(m.id)}
                  >
                    <AgentesPersonAvatar
                      memberId={m.id}
                      name={m.name}
                      size="sm"
                      presence={memberMetaOf(m.id, m.name).presence}
                    />
                    <span className="members-row__text">
                      <strong>{m.name}</strong>
                      <small>{m.title}</small>
                    </span>
                  </button>
                ))}
              </div>

              {guests.length > 0 && (
                <div className="members-group">
                  <div className="members-group__label">External Guests ({guests.length})</div>
                  {guests.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="members-row ws-inspector-member"
                      data-member-id={m.id}
                      data-avatar-kind="guest"
                      onClick={() => onSwitchPersona(m.id)}
                    >
                      <AgentesPersonAvatar
                        memberId={m.id}
                        name={m.name}
                        size="sm"
                        presence="away"
                      />
                      <span className="members-row__text">
                        <strong>{m.name}</strong>
                        <small>{m.title}</small>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
