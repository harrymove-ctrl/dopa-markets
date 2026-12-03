import { useMemo, useState } from "react";
import { cx } from "../../lib/agentes/cx";
import { agentMetaOf, memberMetaOf } from "../../lib/agentes/roster";
import type { ApprovalCheckpoint, TeamMember, WorkspaceResponse } from "../../types";
import { ErgoMascot } from "../ErgoMascot";
import { AgentesAgentAvatar, AgentesPersonAvatar } from "./AgentesAvatar";
import { AgentesIcon } from "./AgentesIcon";
import {
  canMemberViewChannel,
  WORKSPACE_TOUR_STEPS,
  type StreamPreviewState,
  type WorkspaceSection,
} from "./wsTypes";

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const CONNECTOR_ITEMS = [
  {
    id: "github",
    name: "GitHub",
    scope: "Pull requests, code checks, and release updates",
    status: "Connected",
    icon: "/connectors/github.svg",
  },
  {
    id: "linear",
    name: "Linear",
    scope: "Finished tasks, bug tracking, and sprint summaries",
    status: "Connected",
    icon: "/connectors/linear.svg",
  },
  {
    id: "slack",
    name: "Slack",
    scope: "Shared team channels and quick agent mentions",
    status: "Connected",
    icon: "/connectors/slack.svg",
  },
  {
    id: "googledrive",
    name: "Google Drive",
    scope: "Contracts, shared docs, and team files",
    status: "Connected",
    icon: "/connectors/googledrive.svg",
  },
  {
    id: "gmail",
    name: "Gmail",
    scope: "Customer updates and renewal drafts for approval",
    status: "Connected",
    icon: "/connectors/gmail.svg",
  },
  {
    id: "figma",
    name: "Figma",
    scope: "Design reviews and launch assets",
    status: "Connected",
    icon: "/connectors/figma.svg",
  },
  {
    id: "telegram",
    name: "Telegram",
    scope: "Instant approval alerts on your phone",
    status: "Connected",
    icon: svgDataUrl(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#229ed9"/><path d="m16.8 7.5-9.5 3.7 3.1 1.1 1.2 3.7 1.9-1.8 3.2 2.4z" fill="#fff"/></svg>',
    ),
  },
];

interface ProactiveTemplateItem {
  id: string;
  category: "engineering" | "operations" | "client";
  title: string;
  schedule: string;
  agentHandle: string;
  channelId: string;
  channelLabel: string;
  summary: string;
  gateNote: string;
  prompt: string;
  guestAllowed?: boolean;
}

const PROACTIVE_TEMPLATES: ProactiveTemplateItem[] = [
  {
    id: "tpl-signin-watch",
    category: "engineering",
    title: "Custom-Domain Google Sign-In Watch",
    schedule: "Weekdays 08:30 ICT · On GitHub PR",
    agentHandle: "@theo",
    channelId: "ch_uniswap_v4",
    channelLabel: "#uniswap-v4",
    summary:
      "Runs 18 desktop and iPhone invite login checks whenever auth code changes and posts a verified summary card.",
    gateNote: "Pauses release publish for Hold to Approve",
    prompt: "@theo Run the 18 desktop and iPhone custom-domain Google sign-in checks for PR #421",
  },
  {
    id: "tpl-drive-renewals",
    category: "operations",
    title: "Drive Invoice & Gmail Renewal Prep",
    schedule: "Daily 16:00 ICT · Google Drive + Gmail",
    agentHandle: "@astra",
    channelId: "ch_btc_x402",
    channelLabel: "#btc-x402",
    summary:
      "Compares new vendor PDFs in Google Drive against last month's seat counts and stages editable Gmail renewal drafts.",
    gateNote: "Never sends external email without human review",
    prompt: "@astra Compare November vendor invoices in Google Drive and prepare renewal drafts",
  },
  {
    id: "tpl-release-note",
    category: "engineering",
    title: "Release Readiness & Customer Digest",
    schedule: "On passing staging suite · GitHub + Gmail",
    agentHandle: "@lia",
    channelId: "ch_uniswap_v4",
    channelLabel: "#uniswap-v4",
    summary:
      "Collects merged PR checks from @ada and @theo, drafts plain customer release notes, and queues sign-off.",
    gateNote: "Requires 0.6s Hold to Approve before publish",
    prompt: "@lia Prepare the v2.4.0 release readiness brief and pause in Approvals",
  },
  {
    id: "tpl-client-pilot",
    category: "client",
    title: "Partner Pilot Sign-In Status Card",
    schedule: "Tuesdays & Fridays 10:00 ICT · Scoped",
    agentHandle: "@theo",
    channelId: "ch_lp_shared",
    channelLabel: "#lp-shared",
    summary:
      "Shares verified staging login health with external pilot partners while keeping internal rooms strictly hidden.",
    gateNote: "Scoped strictly to #lp-shared",
    prompt: "@theo Share the latest v2.4 custom-domain sign-in pilot check in #lp-shared",
    guestAllowed: true,
  },
];

export interface DmEntry {
  id: string;
  from: "self" | "other";
  text: string;
  at: string;
}

export function WorkspaceExtras({
  section,
  workspace,
  actor,
  selectedAgentHandle,
  selectedDmMemberId,
  dmThread,
  onSendDm,
  streamState,
  chatBusy,
  stageBusy = false,
  onStageCheckpoint,
  onNotify,
  onSelectSection,
  onSelectChannel,
  onSelectAgent,
  onRunChat,
  onStartTour,
  onToggleMobileDrawer,
}: {
  section: WorkspaceSection;
  workspace: WorkspaceResponse;
  actor: TeamMember;
  selectedAgentHandle: string;
  selectedDmMemberId: string;
  dmThread: DmEntry[];
  onSendDm: (peerId: string, text: string) => void;
  streamState: StreamPreviewState;
  chatBusy: boolean;
  stageBusy?: boolean;
  onStageCheckpoint?: (payload?: {
    title?: string;
    channelId?: string;
    actorId?: string;
  }) => Promise<ApprovalCheckpoint | null>;
  onNotify?: (message: string, tone?: "success" | "error") => void;
  onSelectSection: (sec: WorkspaceSection) => void;
  onSelectChannel: (channelId: string) => void;
  onSelectAgent: (handle: string) => void;
  onRunChat: (payload: {
    agentHandle: string;
    prompt: string;
    channelId?: string;
    actorId?: string;
  }) => Promise<boolean>;
  onStartTour: (stepIndex?: number) => void;
  onToggleMobileDrawer: () => void;
}) {
  const [quickAsk, setQuickAsk] = useState("");
  const [taskInput, setTaskInput] = useState("");
  const [agentDirectInput, setAgentDirectInput] = useState("");
  const [dmInput, setDmInput] = useState("");

  const [editingDraft, setEditingDraft] = useState(false);
  const [draftSubject, setDraftSubject] = useState(
    "Confirm November Figma & Linear seat count before renewal",
  );
  const [draftBody, setDraftBody] = useState(
    "Hi billing team, please keep our November renewal at 12 active seats while we review two contractor accounts before Friday.",
  );
  const [draftSavedNote, setDraftSavedNote] = useState<string | null>(null);
  const [templateFilter, setTemplateFilter] = useState<"all" | "engineering" | "operations" | "client">("all");
  const [selectedDriveFile, setSelectedDriveFile] = useState<string>("google-signin-mobile-check.png");

  const isGuestActor = actor.role === "guest";
  const defaultTargetChannelId = isGuestActor ? "ch_lp_shared" : "ch_uniswap_v4";
  const defaultTargetChannelTag = isGuestActor ? "#lp-shared" : "#uniswap-v4";

  const memberByName = useMemo(() => {
    const map = new Map<string, TeamMember>();
    for (const m of workspace.teamMembers) map.set(m.name.toLowerCase(), m);
    return map;
  }, [workspace.teamMembers]);

  const pendingApprovals = workspace.approvals.filter((a) => a.status === "pending");
  const visibleChannels = workspace.channels.filter((ch) =>
    canMemberViewChannel(actor.role, ch.visibility),
  );
  const allMessages = visibleChannels.flatMap((ch) =>
    ch.messages.map((m) => ({ ...m, channelName: ch.name, channelId: ch.id })),
  );

  if (section === "home") {
    const firstName = actor.name.split(/\s+/)[0] || actor.name;
    const overnightCards = isGuestActor
      ? [
          {
            id: "ov-pilot",
            agentHandle: "@theo",
            agentName: "Theo",
            title: "Pilot Google sign-in checks passed",
            detail: "Verified desktop and iPhone invite login for your shared pilot workspace.",
            badge: "18/18 passed",
            channelId: "ch_lp_shared",
            channelTag: "#lp-shared",
          },
        ]
      : [
          {
            id: "ov-ada",
            agentHandle: "@ada",
            agentName: "Ada",
            title: "Fixed custom-domain Google sign-in (PR #421)",
            detail: "Updated domain matching on Mac Studio and passed 4 new unit tests overnight.",
            badge: "PR #421 ready",
            channelId: "ch_uniswap_v4",
            channelTag: "#uniswap-v4",
          },
          {
            id: "ov-theo",
            agentHandle: "@theo",
            agentName: "Theo",
            title: "Checked desktop & iPhone login screens",
            detail: "Ran 18 browser checks across 1440px, 390px, and 320px with zero console errors.",
            badge: "18/18 passed",
            channelId: "ch_uniswap_v4",
            channelTag: "#uniswap-v4",
          },
          {
            id: "ov-astra",
            agentHandle: "@astra",
            agentName: "Astra",
            title: "Compared 4 November Drive invoices",
            detail: "Flagged 12% seat growth on Figma and staged two Gmail renewal drafts for review.",
            badge: "2 drafts staged",
            channelId: "ch_btc_x402",
            channelTag: "#btc-x402",
          },
        ];

    const activeWatches = isGuestActor
      ? PROACTIVE_TEMPLATES.filter((t) => t.guestAllowed)
      : PROACTIVE_TEMPLATES.slice(0, 3);

    return (
      <div className="ws-page ws-home-page">
        <header className="ws-page-head ws-brief-head">
          <div className="ws-page-head-left">
            <button
              type="button"
              className="ws-mobile-toggle"
              onClick={onToggleMobileDrawer}
              aria-label="Open workspace navigation drawer"
            >
              <AgentesIcon name="sidebarLeft" size={16} />
            </button>
            <div className="ws-brief-mascot-slot" aria-hidden="true">
              <ErgoMascot size={40} />
            </div>
            <div>
              <div className="ws-brief-kicker-row">
                <span className="ws-brief-kicker">Overnight summary</span>
                <span className="ws-brief-meta-pill">
                  {workspace.computeNode.hostname} · 0 open ports
                </span>
              </div>
              <h1>Morning Brief, {firstName}</h1>
              <p>
                {isGuestActor
                  ? "Shared partner pilot status and verified sign-in checks inside #lp-shared."
                  : `Your AI teammates finished ${overnightCards.length} background checks overnight and queued ${pendingApprovals.length + 1} items for your decision.`}
              </p>
            </div>
          </div>

          <div className="ws-brief-head-actions">
            <button
              type="button"
              className="ws-btn ws-btn-ghost"
              data-testid="brief-open-staff-btn"
              onClick={() => onSelectSection("staff")}
            >
              <AgentesIcon name="tasks" size={14} />
              <span>24/7 AI Staff</span>
            </button>
            <button
              type="button"
              className="ws-btn ws-btn-ghost"
              onClick={() => onSelectSection("templates")}
            >
              <AgentesIcon name="routines" size={14} />
              <span>Templates</span>
            </button>
            <button
              type="button"
              className="ws-btn ws-btn-primary"
              onClick={() => onSelectSection("approvals")}
            >
              <AgentesIcon name="approvals" size={14} />
              <span>Review Queue ({pendingApprovals.length})</span>
            </button>
          </div>
        </header>

        <form
          className="ws-home-ask"
          onSubmit={(e) => {
            e.preventDefault();
            const q = quickAsk.trim();
            if (!q || chatBusy) return;
            setQuickAsk("");
            void onRunChat({
              agentHandle: isGuestActor ? "@theo" : "@ada",
              prompt: q,
              channelId: defaultTargetChannelId,
              actorId: actor.id,
            });
            onSelectChannel(defaultTargetChannelId);
          }}
        >
          <input
            type="text"
            value={quickAsk}
            onChange={(e) => setQuickAsk(e.target.value)}
            placeholder={
              isGuestActor
                ? "Delegate a check to @theo inside #lp-shared..."
                : "Ask a teammate or delegate a background check to @ada, @theo, @lia, or @astra..."
            }
            aria-label="Delegate task to workspace agents"
          />
          <button
            type="submit"
            className="ws-btn ws-btn-primary"
            disabled={chatBusy || !quickAsk.trim()}
          >
            <AgentesIcon name="send" size={14} />
            <span>Delegate</span>
          </button>
        </form>

        <section
          className="ws-brief-board"
          data-testid="proactive-morning-brief"
          aria-label="Proactive Morning Brief"
        >
          <div className="ws-brief-col" data-testid="brief-decisions-col">
            <div className="ws-brief-col-head">
              <h2>Needs Your Decision</h2>
              <span className="ws-brief-count">{isGuestActor ? 0 : pendingApprovals.length + 1}</span>
            </div>

            <div className="ws-brief-stack">
              {pendingApprovals.map((ap) => (
                <article key={ap.id} className="ws-proactive-card is-decision">
                  <div className="ws-proactive-card-top">
                    <AgentesAgentAvatar agentHandle={ap.agentHandle} size="sm" waiting />
                    <div className="ws-proactive-card-meta">
                      <strong>{ap.title}</strong>
                      <small>{ap.agentHandle} · Paused before publish</small>
                    </div>
                    <span className="ws-proactive-tag is-warn">Hold 0.6s</span>
                  </div>
                  <p className="ws-proactive-summary">{ap.summary}</p>
                  <div className="ws-proactive-actions is-spread">
                    <button
                      type="button"
                      className="ws-btn ws-btn-primary ws-btn-xs"
                      onClick={() => onSelectSection("approvals")}
                    >
                      Review &amp; Approve
                    </button>
                    {!isGuestActor && (
                      <button
                        type="button"
                        className="ws-link-btn"
                        onClick={() => onSelectChannel(ap.channelId || "ch_uniswap_v4")}
                      >
                        <span>Discuss in #uniswap-v4 ↗</span>
                      </button>
                    )}
                  </div>
                </article>
              ))}

              {!isGuestActor && (
                <article
                  className="ws-proactive-card"
                  data-testid="brief-editable-draft"
                >
                  <div className="ws-proactive-card-top">
                    <AgentesAgentAvatar agentHandle="@astra" name="Astra" size="sm" />
                    <div className="ws-proactive-card-meta">
                      <strong>{draftSubject}</strong>
                      <small>@astra · #btc-x402 · Google Drive</small>
                    </div>
                    <span className="ws-proactive-tag">Draft</span>
                  </div>

                  {editingDraft ? (
                    <div className="ws-draft-editor-wrap">
                      <label className="ws-draft-label">
                        <span>Subject</span>
                        <input
                          type="text"
                          value={draftSubject}
                          onChange={(e) => setDraftSubject(e.target.value)}
                          maxLength={140}
                          aria-label="Draft subject"
                        />
                      </label>
                      <label className="ws-draft-label">
                        <span>Gmail renewal draft</span>
                        <textarea
                          rows={3}
                          data-testid="brief-draft-editor"
                          value={draftBody}
                          onChange={(e) => setDraftBody(e.target.value)}
                          aria-label="Editable Gmail renewal draft"
                        />
                      </label>
                      <div className="ws-proactive-actions">
                        <button
                          type="button"
                          className="ws-btn ws-btn-primary ws-btn-xs"
                          onClick={() => {
                            setEditingDraft(false);
                            setDraftSavedNote("Saved locally and ready for approval.");
                            onNotify?.("Saved inline edits to @astra's renewal draft", "success");
                          }}
                        >
                          Save Edits
                        </button>
                        <button
                          type="button"
                          className="ws-btn ws-btn-ghost ws-btn-xs"
                          onClick={() => setEditingDraft(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="ws-proactive-summary">{draftBody}</p>
                      {draftSavedNote && (
                        <small className="ws-draft-saved-pill" data-testid="brief-draft-saved">
                          {draftSavedNote}
                        </small>
                      )}
                      <div className="ws-proactive-actions is-spread">
                        <div className="ws-proactive-actions">
                          <button
                            type="button"
                            className="ws-btn ws-btn-ghost ws-btn-xs"
                            data-testid="brief-edit-draft-btn"
                            onClick={() => setEditingDraft(true)}
                          >
                            Edit Draft
                          </button>
                          {onStageCheckpoint && (
                            <button
                              type="button"
                              className="ws-btn ws-btn-ghost ws-btn-xs"
                              disabled={stageBusy}
                              onClick={async () => {
                                const created = await onStageCheckpoint({
                                  title: draftSubject.trim() || "Send November vendor renewal note",
                                  channelId: "ch_btc_x402",
                                  actorId: actor.id,
                                });
                                if (created) {
                                  onSelectSection("approvals");
                                }
                              }}
                            >
                              {stageBusy ? "Queueing..." : "Queue Approval"}
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          className="ws-link-btn"
                          onClick={() => onSelectChannel("ch_btc_x402")}
                        >
                          <span>#btc-x402 ↗</span>
                        </button>
                      </div>
                    </>
                  )}
                </article>
              )}

              {isGuestActor && (
                <p className="ws-muted-note">
                  External guests have read-only pilot visibility; internal team approvals stay hidden.
                </p>
              )}
            </div>
          </div>

          <div className="ws-brief-col" data-testid="brief-overnight-col">
            <div className="ws-brief-col-head">
              <h2>Finished Overnight</h2>
              <span className="ws-brief-count">{overnightCards.length}</span>
            </div>

            <div className="ws-brief-stack">
              {overnightCards.map((item) => (
                <article key={item.id} className="ws-proactive-card">
                  <div className="ws-proactive-card-top">
                    <AgentesAgentAvatar
                      agentHandle={item.agentHandle}
                      name={item.agentName}
                      size="sm"
                    />
                    <div className="ws-proactive-card-meta">
                      <strong>{item.title}</strong>
                      <small>
                        {item.agentName} ({item.agentHandle}) · Verified
                      </small>
                    </div>
                    <span className="ws-proactive-tag is-ok">{item.badge}</span>
                  </div>
                  <p className="ws-proactive-summary">{item.detail}</p>
                  <div className="ws-proactive-actions is-spread">
                    <button
                      type="button"
                      className="ws-link-btn"
                      onClick={() => onSelectChannel(item.channelId)}
                    >
                      <span>Inspect in {item.channelTag} ↗</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>

          <div className="ws-brief-col" data-testid="brief-schedules-col">
            <div className="ws-brief-col-head">
              <h2>Proactive Watches</h2>
              <span className="ws-brief-count">{activeWatches.length} active</span>
            </div>

            <div className="ws-brief-stack">
              {activeWatches.map((watch) => (
                <article key={watch.id} className="ws-proactive-card">
                  <div className="ws-proactive-card-top">
                    <AgentesAgentAvatar agentHandle={watch.agentHandle} size="sm" />
                    <div className="ws-proactive-card-meta">
                      <strong>{watch.title}</strong>
                      <small>{watch.schedule}</small>
                    </div>
                  </div>
                  <p className="ws-proactive-summary">{watch.gateNote}</p>
                  <div className="ws-proactive-actions is-spread">
                    <button
                      type="button"
                      className="ws-btn ws-btn-ghost ws-btn-xs"
                      disabled={chatBusy}
                      onClick={() => {
                        void onRunChat({
                          agentHandle: watch.agentHandle,
                          prompt: watch.prompt,
                          channelId: watch.channelId,
                          actorId: actor.id,
                        });
                        onSelectChannel(watch.channelId);
                      }}
                    >
                      Run Watch
                    </button>
                    <button
                      type="button"
                      className="ws-link-btn"
                      onClick={() => onSelectChannel(watch.channelId)}
                    >
                      <span>{watch.channelLabel} ↗</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="ws-tour-hero" data-testid="home-product-tour" aria-label="Product Tour">
          <div className="ws-tour-hero-head">
            <div>
              <h2>Quick 4-step onboarding</h2>
              <p>Familiar rooms and threads like Slack, upgraded with proactive background staff and human approval gates.</p>
            </div>
            <button
              type="button"
              className="ws-btn ws-btn-ghost"
              onClick={() => onStartTour(0)}
              data-testid="start-product-tour-btn"
            >
              <AgentesIcon name="sparkles" size={15} />
              <span>Start Tour</span>
            </button>
          </div>
          <div className="ws-tour-grid">
            {WORKSPACE_TOUR_STEPS.map((step, idx) => (
              <button
                key={step.id}
                type="button"
                className="ws-tour-card"
                onClick={() => onStartTour(idx)}
              >
                <div className="ws-tour-card-top">
                  <span className="ws-tour-step-badge">{step.stepNumber}</span>
                  <AgentesIcon name={step.icon} size={15} />
                </div>
                <strong>{step.title}</strong>
                <p>{step.summary}</p>
                <span className="ws-tour-card-cta">Open step</span>
              </button>
            ))}
          </div>
        </section>

        <div className="ws-home-grid">
          <section className="ws-home-col">
            <h2>Multiplayer Rooms</h2>
            <div className="ws-home-list">
              {visibleChannels.map((ch) => {
                const roomKind =
                  ch.visibility === "private"
                    ? "Private"
                    : ch.visibility === "guest"
                      ? "External client"
                      : "Shared";
                return (
                  <button
                    key={ch.id}
                    type="button"
                    className="ws-home-row"
                    onClick={() => onSelectChannel(ch.id)}
                  >
                    <AgentesIcon
                      name={ch.visibility === "private" || ch.visibility === "guest" ? "lock" : "hash"}
                      size={16}
                    />
                    <div>
                      <strong>{ch.name.startsWith("#") ? ch.name : `#${ch.name}`}</strong>
                      <small>
                        {ch.activeAgent} watching · {roomKind}
                      </small>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="ws-home-col">
            <h2>Your Agents</h2>
            <div className="ws-home-list">
              {workspace.agents.map((ag) => (
                <button
                  key={ag.id}
                  type="button"
                  className="ws-home-row"
                  onClick={() => onSelectAgent(ag.handle)}
                >
                  <AgentesAgentAvatar agentHandle={ag.handle} name={ag.name} size="sm" />
                  <div>
                    <strong>
                      {ag.name} ({ag.handle})
                    </strong>
                    <small>{agentMetaOf(ag.handle).statusText}</small>
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (section === "templates") {
    const visibleTemplates = PROACTIVE_TEMPLATES.filter((tpl) => {
      if (isGuestActor && !tpl.guestAllowed) return false;
      if (templateFilter !== "all" && tpl.category !== templateFilter) return false;
      return true;
    });

    return (
      <div className="ws-page ws-templates-page" data-testid="ws-templates-page">
        <header className="ws-page-head">
          <div className="ws-page-head-left">
            <button
              type="button"
              className="ws-mobile-toggle"
              onClick={onToggleMobileDrawer}
              aria-label="Open workspace navigation drawer"
            >
              <AgentesIcon name="sidebarLeft" size={16} />
            </button>
            <div>
              <h1>Templates &amp; Proactive Playbooks</h1>
              <p>
                Launch repeatable 24/7 watches across rooms without writing system prompts from scratch.
              </p>
            </div>
          </div>

          <div className="ws-seg-group" role="group" aria-label="Filter templates">
            {(
              [
                ["all", "All"],
                ["engineering", "Engineering"],
                ["operations", "Operations"],
                ["client", "Client"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={cx("ws-seg-btn", templateFilter === key && "is-active")}
                onClick={() => setTemplateFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        <div className="ws-templates-grid">
          {visibleTemplates.map((tpl) => (
            <article key={tpl.id} className="ws-template-card">
              <div className="ws-template-card-head">
                <AgentesAgentAvatar agentHandle={tpl.agentHandle} size="md" />
                <div>
                  <strong>{tpl.title}</strong>
                  <small>
                    {tpl.agentHandle} · {tpl.channelLabel} · {tpl.schedule}
                  </small>
                </div>
              </div>
              <p>{tpl.summary}</p>
              <div className="ws-template-card-foot">
                <span className="ws-template-gate">{tpl.gateNote}</span>
                <button
                  type="button"
                  className="ws-btn ws-btn-primary"
                  disabled={chatBusy}
                  onClick={() => {
                    void onRunChat({
                      agentHandle: tpl.agentHandle,
                      prompt: tpl.prompt,
                      channelId: tpl.channelId,
                      actorId: actor.id,
                    });
                    onSelectChannel(tpl.channelId);
                  }}
                >
                  Run Playbook
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    );
  }

  if (section === "runs") {
    const activeSeededMissions = isGuestActor
      ? [
          {
            id: "run-pilot-signin",
            agentHandle: "@theo",
            agentName: "Theo",
            title: "Verify pilot custom-domain Google sign-in on mobile",
            detail: "3 of 4 viewport checks complete · #lp-shared",
            badge: "3/4 done",
            channelId: "ch_lp_shared",
          },
        ]
      : [
          {
            id: "run-theo-matrix",
            agentHandle: "@theo",
            agentName: "Theo",
            title: "Run 18 desktop & iPhone Safari sign-in checks on v2.4.0-rc.4",
            detail: "15/18 green · Finishing iPhone 16 Safari invite redirect on Mac Studio",
            badge: "3/4 done",
            channelId: "ch_uniswap_v4",
          },
          {
            id: "run-ada-rotation",
            agentHandle: "@ada",
            agentName: "Ada",
            title: "Verify Sunday key rotation script & bundle checksums",
            detail: "0 open inbound ports · Checking redacted export signature on Mac Studio",
            badge: "2/3 done",
            channelId: "ch_market_desk",
          },
        ];

    return (
      <div className="ws-page ws-runs-page">
        <header className="ws-page-head">
          <div className="ws-page-head-left">
            <button
              type="button"
              className="ws-mobile-toggle"
              onClick={onToggleMobileDrawer}
              aria-label="Open workspace navigation drawer"
            >
              <AgentesIcon name="sidebarLeft" size={16} />
            </button>
            <div>
              <h1>Runs &amp; Tasks</h1>
              <p>Start longer tasks on cloud or your connected Mac and check progress anytime.</p>
            </div>
          </div>
          <button
            type="button"
            className="ws-btn ws-btn-ghost"
            data-testid="open-ai-staff-btn"
            onClick={() => onSelectSection("staff")}
          >
            <span>24/7 Staff &amp; Handoff</span>
          </button>
        </header>

        <form
          className="ws-task-form"
          onSubmit={(e) => {
            e.preventDefault();
            const text = taskInput.trim();
            if (!text || chatBusy) return;
            setTaskInput("");
            void onRunChat({
              agentHandle: isGuestActor ? "@theo" : "@ada",
              prompt: text,
              channelId: defaultTargetChannelId,
              actorId: actor.id,
            });
          }}
        >
          <input
            type="text"
            value={taskInput}
            onChange={(e) => setTaskInput(e.target.value)}
            placeholder="Describe a task (for example: Check November Drive invoices or test mobile sign-in)..."
            aria-label="New task prompt"
          />
          <button
            type="submit"
            className="ws-btn ws-btn-primary"
            disabled={chatBusy || !taskInput.trim()}
          >
            <AgentesIcon name="plus" size={15} />
            <span>{chatBusy ? "Running..." : "Start Task"}</span>
          </button>
        </form>

        <div className="ws-kanban-grid">
          <div className="ws-kanban-col">
            <h3>Running &amp; Waiting</h3>
            {streamState.thinking && (
              <div className="ws-kanban-card is-running">
                <AgentesAgentAvatar agentHandle={streamState.agentHandle} size="sm" busy />
                <div>
                  <strong>{streamState.label}</strong>
                  <small>{streamState.agentHandle} · running now</small>
                </div>
              </div>
            )}
            {pendingApprovals.map((ap) => (
              <button
                key={ap.id}
                type="button"
                className="ws-kanban-card ws-home-row"
                onClick={() => onSelectSection("approvals")}
              >
                <AgentesAgentAvatar agentHandle={ap.agentHandle} size="sm" waiting />
                <div>
                  <strong>{ap.title}</strong>
                  <small>{ap.agentHandle} · Waiting for 0.6s Hold to Approve</small>
                </div>
                <span className="ws-proactive-tag is-warn">Pending</span>
              </button>
            ))}
            {activeSeededMissions.map((m) => (
              <button
                key={m.id}
                type="button"
                className="ws-kanban-card ws-home-row"
                onClick={() => onSelectChannel(m.channelId)}
              >
                <AgentesAgentAvatar agentHandle={m.agentHandle} name={m.agentName} size="sm" busy />
                <div>
                  <strong>{m.title}</strong>
                  <small>{m.detail}</small>
                </div>
                <span className="ws-proactive-tag">{m.badge}</span>
              </button>
            ))}
          </div>

          <div className="ws-kanban-col">
            <h3>Recently Finished</h3>
            {workspace.agents.map((ag) => (
              <button
                key={ag.id}
                type="button"
                className="ws-kanban-card ws-home-row"
                onClick={() => onSelectAgent(ag.handle)}
              >
                <AgentesAgentAvatar agentHandle={ag.handle} name={ag.name} size="sm" />
                <div>
                  <strong>{agentMetaOf(ag.handle).statusText}</strong>
                  <small>
                    {ag.name} ({ag.handle}) · Signed record verified
                  </small>
                </div>
                <span className="ws-proactive-tag is-ok">Done</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (section === "threads") {
    return (
      <div className="ws-page ws-threads-page">
        <header className="ws-page-head">
          <div className="ws-page-head-left">
            <button
              type="button"
              className="ws-mobile-toggle"
              onClick={onToggleMobileDrawer}
              aria-label="Open workspace navigation drawer"
            >
              <AgentesIcon name="sidebarLeft" size={16} />
            </button>
            <div>
              <h1>Threads</h1>
              <p>Cross-channel conversations and signed agent handoffs.</p>
            </div>
          </div>
        </header>

        <div className="ws-thread-list">
          {allMessages.slice(0, 10).map((msg) => {
            const isAgent = msg.authorKind === "agent";
            const human = !isAgent ? memberByName.get(msg.authorName.toLowerCase()) : undefined;
            const chTag = msg.channelName.startsWith("#") ? msg.channelName : `#${msg.channelName}`;
            return (
              <button
                key={msg.id}
                type="button"
                className="ws-thread-row"
                onClick={() => onSelectChannel(msg.channelId)}
              >
                {isAgent ? (
                  <AgentesAgentAvatar
                    agentHandle={msg.authorHandle}
                    name={msg.authorName}
                    size="sm"
                  />
                ) : (
                  <AgentesPersonAvatar
                    memberId={human?.id ?? "usr_harry"}
                    name={msg.authorName}
                    size="sm"
                    presence={human ? memberMetaOf(human.id, human.name).presence : "online"}
                  />
                )}
                <div className="ws-thread-row-body">
                  <div className="ws-thread-row-head">
                    <strong>{msg.authorName}</strong>
                    <span>{chTag}</span>
                  </div>
                  <p>{msg.body}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (section === "drive") {
    const allDriveFiles = [
      {
        name: "commandoss-v2.4.0.ergo-bundle.json",
        owner: "Lia",
        kind: "Portable workspace export",
        sha: workspace.headHash.slice(0, 12),
        guestVisible: false,
        room: "#uniswap-v4",
        preview:
          "Portable team export containing 4 agent profiles, 3 SKILL.md playbooks, and 9 safety rules with API secrets cleanly excluded.",
      },
      {
        name: "google-signin-mobile-check.png",
        owner: "Theo",
        kind: "Staging browser screenshot",
        sha: "9b4410d8a21c",
        guestVisible: true,
        room: "#lp-shared",
        preview:
          "18/18 desktop and iPhone Safari custom-domain Google invite checks passing at 1440px, 390px, and 320px with zero console errors.",
      },
      {
        name: "v2.4.0-customer-release-notes.md",
        owner: "Lia",
        kind: "Release summary note",
        sha: "6c28e41a90b4",
        guestVisible: true,
        room: "#lp-shared",
        preview:
          "Plain-English customer update covering verified custom-domain Google sign-in (PR #421) and faster mobile invite redirects.",
      },
      {
        name: "security-key-rotation-notes.md",
        owner: "Nikola Le",
        kind: "Security key rotation notes",
        sha: "4e19c70f318b",
        guestVisible: false,
        room: "#hedera-treasury",
        preview:
          "Internal Sunday 02:00 ICT hardware key rotation checklist and zero-port Mac Studio runner verification steps.",
      },
      {
        name: "november-vendor-renewals.csv",
        owner: "Astra",
        kind: "Operations renewal table",
        sha: "7f03a1c5e812",
        guestVisible: false,
        room: "#btc-x402",
        preview:
          "Datapipe ($4,200 approved), Figma (12 active seats staged in Gmail), Linear ($192 unchanged), and Cloudflare Zero Trust ($0).",
      },
    ];
    const driveFiles = isGuestActor
      ? allDriveFiles.filter((file) => file.guestVisible)
      : allDriveFiles;
    const activeDriveItem =
      driveFiles.find((f) => f.name === selectedDriveFile) ?? driveFiles[0];
    return (
      <div className="ws-page ws-drive-page">
        <header className="ws-page-head">
          <div className="ws-page-head-left">
            <button
              type="button"
              className="ws-mobile-toggle"
              onClick={onToggleMobileDrawer}
              aria-label="Open workspace navigation drawer"
            >
              <AgentesIcon name="sidebarLeft" size={16} />
            </button>
            <div>
              <h1>Shared Files</h1>
              <p>Team documents, browser screenshots, and release bundles.</p>
            </div>
          </div>
        </header>

        <div className="ws-borderless-table-wrap">
          <table className="ws-borderless-table">
            <thead>
              <tr>
                <th>FILE</th>
                <th>TYPE</th>
                <th>OWNER</th>
                <th>ROOM</th>
                <th>RECORD</th>
              </tr>
            </thead>
            <tbody>
              {driveFiles.map((file) => (
                <tr
                  key={file.name}
                  className={cx("ws-table-row", activeDriveItem?.name === file.name && "is-selected")}
                  onClick={() => setSelectedDriveFile(file.name)}
                  style={{ cursor: "pointer" }}
                >
                  <td>
                    <strong>{file.name}</strong>
                  </td>
                  <td>{file.kind}</td>
                  <td>{file.owner}</td>
                  <td>{file.room}</td>
                  <td>
                    <code>{file.sha}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {activeDriveItem && (
          <article className="ws-proactive-card">
            <div className="ws-proactive-card-top">
              <div className="ws-proactive-card-meta">
                <strong>{activeDriveItem.name}</strong>
                <small>
                  {activeDriveItem.kind} · Owner: {activeDriveItem.owner} · {activeDriveItem.room}
                </small>
              </div>
              <span className="ws-proactive-tag is-ok">{activeDriveItem.sha}</span>
            </div>
            <p className="ws-proactive-summary">{activeDriveItem.preview}</p>
          </article>
        )}
      </div>
    );
  }

  if (section === "compute") {
    const node = workspace.computeNode;
    return (
      <div className="ws-page ws-compute-page">
        <header className="ws-page-head">
          <div className="ws-page-head-left">
            <button
              type="button"
              className="ws-mobile-toggle"
              onClick={onToggleMobileDrawer}
              aria-label="Open workspace navigation drawer"
            >
              <AgentesIcon name="sidebarLeft" size={16} />
            </button>
            <div>
              <h1>Compute &amp; Vault</h1>
              <p>Your connected Mac, connected daily apps, and saved AI skills.</p>
            </div>
          </div>

          <button
            type="button"
            className="ws-btn ws-btn-ghost"
            onClick={() => onSelectSection("staff")}
          >
            <AgentesIcon name="tasks" size={14} />
            <span>Open 24/7 AI Staff</span>
          </button>
        </header>

        <section className="ws-compute-section">
          <div className="ws-byoc-card">
            <div className="ws-byoc-head">
              <div>
                <h2>{node.hostname}</h2>
                <span>
                  {node.mode} · {node.region}
                </span>
              </div>
              <span className="ws-status-pill is-ok">
                {node.status === "online" ? "Ready" : node.status}
              </span>
            </div>
            <div className="ws-byoc-specs">
              <div>
                <small>Hardware</small>
                <strong>{node.cpuSummary}</strong>
              </div>
              <div>
                <small>Firewall</small>
                <strong>{node.inboundPorts} open ports needed</strong>
              </div>
              <div>
                <small>Connection</small>
                <strong>{node.mode}</strong>
              </div>
            </div>
          </div>
        </section>

        <section className="ws-compute-section">
          <h2>Connected Apps</h2>
          <div className="ws-connectors-grid">
            {CONNECTOR_ITEMS.map((c) => (
              <div key={c.id} className="ws-connector-card">
                <img
                  src={c.icon}
                  alt={c.name}
                  className="ws-connector-icon"
                  width={28}
                  height={28}
                />
                <div>
                  <strong>{c.name}</strong>
                  <p>{c.scope}</p>
                </div>
                <span className="ws-status-pill is-ok">{c.status}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="ws-compute-section">
          <h2>Saved AI Skills (SKILL.md)</h2>
          <div className="ws-skills-list">
            {workspace.portableSkills.map((sk) => (
              <div key={sk.slug} className="ws-skill-row">
                <div>
                  <strong>{sk.slug}</strong>
                  <code>{sk.slug.endsWith("/SKILL.md") ? sk.slug : `${sk.slug}/SKILL.md`}</code>
                  <p>{sk.summary}</p>
                </div>
                <code>{sk.sha256.slice(0, 12)}</code>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  if (section === "agent") {
    const meta = agentMetaOf(selectedAgentHandle);
    const ag = workspace.agents.find((a) => a.handle === selectedAgentHandle);
    return (
      <div className="ws-page ws-agent-page">
        <header className="ws-page-head">
          <div className="ws-page-head-left">
            <button
              type="button"
              className="ws-mobile-toggle"
              onClick={onToggleMobileDrawer}
              aria-label="Open workspace navigation drawer"
            >
              <AgentesIcon name="sidebarLeft" size={16} />
            </button>
            <div className="ws-agent-hero">
              <AgentesAgentAvatar
                agentHandle={selectedAgentHandle}
                name={ag?.name ?? meta.name}
                size="lg"
                busy={busyAgentHandleOrFalse(streamState, selectedAgentHandle)}
              />
              <div>
                <h1>
                  {ag?.name ?? meta.name} <span>{selectedAgentHandle}</span>
                </h1>
                <p>
                  {ag?.role ?? meta.department} · Owner: {meta.ownerName} · Backup: {meta.backupName}
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="ws-btn ws-btn-primary"
            onClick={() => onSelectChannel(defaultTargetChannelId)}
          >
            Open in {defaultTargetChannelTag}
          </button>
        </header>

        <div className="ws-agent-profile-grid">
          <section className="ws-agent-card">
            <h3>Role &amp; Rules</h3>
            <p>{meta.instructions}</p>
            <div className="ws-agent-skills">
              {meta.skills.map((sk) => (
                <code key={sk} className="ws-mono-pill">
                  {sk}
                </code>
              ))}
            </div>
          </section>

          <section className="ws-agent-card">
            <h3>Send a Quick Task</h3>
            <form
              className="ws-direct-form"
              onSubmit={(e) => {
                e.preventDefault();
                const text = agentDirectInput.trim();
                if (!text || chatBusy) return;
                setAgentDirectInput("");
                void onRunChat({
                  agentHandle: selectedAgentHandle,
                  prompt: text,
                  channelId: defaultTargetChannelId,
                  actorId: actor.id,
                });
                onSelectChannel(defaultTargetChannelId);
              }}
            >
              <textarea
                rows={3}
                value={agentDirectInput}
                onChange={(e) => setAgentDirectInput(e.target.value)}
                placeholder={`Give ${ag?.name ?? meta.name} a task...`}
              />
              <button
                type="submit"
                className="ws-btn ws-btn-primary"
                disabled={chatBusy || !agentDirectInput.trim()}
              >
                <AgentesIcon name="send" size={14} />
                <span>Send to {ag?.name ?? meta.name}</span>
              </button>
            </form>
          </section>
        </div>
      </div>
    );
  }

  if (section === "dm") {
    const peer =
      workspace.teamMembers.find((m) => m.id === selectedDmMemberId) ??
      workspace.teamMembers[0];
    const meta = memberMetaOf(peer.id, peer.name);
    return (
      <div className="ws-page ws-dm-page">
        <header className="ws-page-head">
          <div className="ws-page-head-left">
            <button
              type="button"
              className="ws-mobile-toggle"
              onClick={onToggleMobileDrawer}
              aria-label="Open workspace navigation drawer"
            >
              <AgentesIcon name="sidebarLeft" size={16} />
            </button>
            <div className="ws-cell-who">
              <AgentesPersonAvatar
                memberId={peer.id}
                name={peer.name}
                size="md"
                presence={meta.presence}
              />
              <div>
                <h1>{peer.name}</h1>
                <p>
                  {peer.title} · {meta.statusLine}
                </p>
              </div>
            </div>
          </div>
        </header>

        <div className="ws-dm-stream">
          {dmThread.map((msg) => {
            const isSelf = msg.from === "self";
            const sender = isSelf ? actor : peer;
            return (
              <div key={msg.id} className="ac-msg">
                <div className="ac-msg__avatar">
                  <AgentesPersonAvatar
                    memberId={sender.id}
                    name={sender.name}
                    size="md"
                    presence="online"
                  />
                </div>
                <div className="ac-msg__content">
                  <header className="ac-msg__meta">
                    <strong className="ac-msg__author">{sender.name}</strong>
                    <time className="ac-msg__time">{msg.at}</time>
                  </header>
                  <div className="ac-msg__body">{msg.text}</div>
                </div>
              </div>
            );
          })}
        </div>

        <form
          className="ac-composer"
          onSubmit={(e) => {
            e.preventDefault();
            const text = dmInput.trim();
            if (!text) return;
            onSendDm(peer.id, text);
            setDmInput("");
          }}
        >
          <input
            type="text"
            className="ws-dm-input"
            value={dmInput}
            onChange={(e) => setDmInput(e.target.value)}
            placeholder={`Direct message ${peer.name}...`}
            aria-label={`Direct message ${peer.name}`}
          />
          <div className="ac-composer__foot">
            <span className="ac-composer__hint">Signed workspace DM · {actor.name}</span>
            <button type="submit" className="ws-btn ws-btn-primary" disabled={!dmInput.trim()}>
              <AgentesIcon name="send" size={14} />
              <span>Send</span>
            </button>
          </div>
        </form>
      </div>
    );
  }

  const sectionLabels: Record<
    string,
    { title: string; subtitle: string; rows: Array<[string, string, string]> }
  > = {
    wiki: {
      title: "Team Guides",
      subtitle: "Shared guides, launch checklists, and privacy rules for every team.",
      rows: [
        [
          "New Team Member Onboarding",
          "How 11 Dopa staff and 4 AI teammates share rooms and review approvals.",
          "Updated today · Harry Phan",
        ],
        [
          "Private vs. Shared Room Rules",
          "#hedera-treasury stays private to leadership while #lp-shared scopes external pilot updates.",
          "Maintained by Daniel Lam & Nikola Le",
        ],
        [
          "Hold-to-Approve Release Playbook",
          "Every production deploy or external email draft pauses on a 0.6s SHA-256 verification card.",
          "Maintained by Lia & Henry Nguyen",
        ],
        [
          "Zero-Port Mac Studio Runner Guide",
          "Pairing ergo-byoc-mac-studio-01 over an outbound encrypted tunnel with zero open ports.",
          "Maintained by Hulk Nguyen & Ada",
        ],
      ],
    },
    routines: {
      title: "Scheduled Tasks",
      subtitle: "Recurring checks for desktop screens, phone screens, and contract renewals.",
      rows: [
        [
          "08:30 ICT · Custom-Domain Sign-In Screen Check",
          "Runs 18 desktop and iPhone Safari login checks whenever auth PRs update.",
          "@theo · #uniswap-v4",
        ],
        [
          "09:00 ICT · Morning Release Readiness Digest",
          "Summarizes overnight PRs, test counts, and pending release cards.",
          "@lia · #uniswap-v4",
        ],
        [
          "16:00 ICT · Drive Invoice & Renewal Check",
          "Compares new vendor PDFs against active seat counts and stages Gmail drafts.",
          "@astra · #btc-x402",
        ],
        [
          "Tue & Fri 10:00 ICT · Partner Pilot Status Card",
          "Posts verified staging login health in #lp-shared with internal rooms excluded.",
          "@theo · #lp-shared",
        ],
      ],
    },
    calendar: {
      title: "Team Calendar",
      subtitle: "Upcoming product updates and partner demos in Asia/Ho_Chi_Minh.",
      rows: [
        [
          "v2.4.0 Customer Release Sign-Off",
          "Final hold-to-approve review for PR #421 custom-domain Google sign-in.",
          "Today 18:00 ICT · Harry Phan & Henry Nguyen",
        ],
        [
          "Partner Pilot Sign-In Walkthrough",
          "Live demo of verified custom-domain invite sign-in inside #lp-shared.",
          "Tomorrow 10:30 ICT · Tyr & External Client",
        ],
        [
          "November SaaS Seat & Budget Review",
          "Confirm 12 active Figma seats and review Datapipe Analytics renewal.",
          "Thursday 15:00 ICT · Tyr & Astra",
        ],
        [
          "Weekly Safety Rules & Runner Audit",
          "Check 9 workspace safety rules and Sunday hardware key backup dry-run.",
          "Friday 16:30 ICT · Nikola Le & Ada",
        ],
      ],
    },
    dashboards: {
      title: "Activity Overview",
      subtitle: "Live stats on finished tasks, pending sign-offs, and online computers.",
      rows: [
        [
          "Signed Activity Records",
          "100% tamper-checked action history across Ada, Theo, Lia, and Astra.",
          `${workspace.signedReceiptCount} verified records`,
        ],
        [
          "Staging Sign-In Suite (v2.4.0-rc.4)",
          "Desktop Chrome, Desktop Safari, iPhone 15 Pro, and iPhone 16 checks.",
          "18/18 passing · 19 ms p95",
        ],
        [
          "Connected Computer",
          "M2 Ultra · 24 cores · 192 GB RAM · 0 open firewall ports.",
          `${workspace.computeNode.hostname} · Ready`,
        ],
        [
          "Waiting for Human Decision",
          "Release v2.4.0 publish card and November Figma 12-seat Gmail draft.",
          `${pendingApprovals.length + 1} items ready`,
        ],
      ],
    },
  };

  const info = sectionLabels[section] ?? sectionLabels.wiki;

  return (
    <div className="ws-page ws-extra-page">
      <header className="ws-page-head">
        <div className="ws-page-head-left">
          <button
            type="button"
            className="ws-mobile-toggle"
            onClick={onToggleMobileDrawer}
            aria-label="Open workspace navigation drawer"
          >
            <AgentesIcon name="sidebarLeft" size={16} />
          </button>
          <div>
            <h1>{info.title}</h1>
            <p>{info.subtitle}</p>
          </div>
        </div>
      </header>
      <div className="ws-extra-list">
        {info.rows.map(([title, detail, meta]) => (
          <div key={title} className={cx("ws-extra-row")}>
            <div>
              <strong>{title}</strong>
              <small>{detail}</small>
            </div>
            <span className="ws-proactive-tag">{meta}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function busyAgentHandleOrFalse(stream: StreamPreviewState, handle: string): boolean {
  return Boolean(stream.thinking && stream.agentHandle === handle);
}
