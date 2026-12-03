import { useEffect, useRef, useState } from "react";
import { cx } from "../lib/agentes/cx";
import { memberMetaOf } from "../lib/agentes/roster";
import { AgentesAgentAvatar, AgentesPersonAvatar } from "./workspace/AgentesAvatar";
import { AgentesIcon } from "./workspace/AgentesIcon";
import { AiStaffSection } from "./workspace/AiStaffSection";
import { ApprovalsSection } from "./workspace/ApprovalsSection";
import { ChannelSection } from "./workspace/ChannelSection";
import { MarketsSection } from "./workspace/MarketsSection";
import { QuickSwitcherModal } from "./workspace/QuickSwitcherModal";
import { TeamSection } from "./workspace/TeamSection";
import { WorkspaceExtras } from "./workspace/WorkspaceExtras";
import { WorkspaceSidebar } from "./workspace/WorkspaceSidebar";
import { ZenControlModal } from "./workspace/ZenControlModal";
import {
  readInitialWorkspaceRoute,
  WORKSPACE_TOUR_STEPS,
  type WorkspaceSection,
  type WorkspaceViewProps,
} from "./workspace/wsTypes";

export function WorkspaceView({
  workspace,
  loading,
  loadError,
  theme,
  onToggleTheme,
  onNavigate,
  onOpenDocs,
  onNotify,
  onRefreshWorkspace,
  activeTurn,
  streamState,
  chatBusy,
  onRunChat,
  approvalBusy,
  onApproveCheckpoint,
  stageBusy,
  onStageCheckpoint,
}: WorkspaceViewProps) {
  const [initial] = useState(() => readInitialWorkspaceRoute());
  const [section, setSection] = useState<WorkspaceSection>(initial.section);
  const [activeChannelId, setActiveChannelId] = useState<string>(initial.channelId);
  const [selectedAgentHandle, setSelectedAgentHandle] = useState<string>(initial.agentHandle);
  const [selectedDmMemberId, setSelectedDmMemberId] = useState<string>(initial.memberId);
  const [actorId, setActorId] = useState<string>("usr_harry");

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [zenModalOpen, setZenModalOpen] = useState(false);
  const [tourStep, setTourStep] = useState<number | null>(() => {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    return params.get("tour") === "1" ? 0 : null;
  });
  const [dmThreadsByPeer, setDmThreadsByPeer] = useState<
    Record<string, Array<{ id: string; from: "self" | "other"; text: string; at: string }>>
  >({});

  const handleStartTour = (stepIndex = 0) => {
    const safeIndex = Math.max(0, Math.min(WORKSPACE_TOUR_STEPS.length - 1, stepIndex));
    const step = WORKSPACE_TOUR_STEPS[safeIndex];
    setTourStep(safeIndex);
    if (step.channelId) {
      setActiveChannelId(step.channelId);
    }
    setSection(step.section);
    setMobileOpen(false);
  };

  // Sync URL query params for reload fidelity & landing page deep links
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("view", section);
    if (section === "channels") url.searchParams.set("channel", activeChannelId);
    else url.searchParams.delete("channel");
    if (section === "agent") url.searchParams.set("agent", selectedAgentHandle);
    else url.searchParams.delete("agent");
    if (section === "dm") url.searchParams.set("dm", selectedDmMemberId);
    else url.searchParams.delete("dm");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [section, activeChannelId, selectedAgentHandle, selectedDmMemberId]);

  // Global Cmd/Ctrl+K quick switcher & Escape handler for mobile drawer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdkOpen((v) => !v);
      } else if (e.key === "Escape") {
        if (mobileOpen) setMobileOpen(false);
        if (membersOpen) setMembersOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, membersOpen]);

  // Reflect only newly completed SSE / API turns so section switches never revert to stale turns
  const prevTurnRef = useRef(activeTurn);
  useEffect(() => {
    if (activeTurn && activeTurn !== prevTurnRef.current) {
      prevTurnRef.current = activeTurn;
      if (activeTurn.channelId) {
        setActiveChannelId(activeTurn.channelId);
      }
    }
  }, [activeTurn]);

  if (loading && !workspace) {
    return (
      <div className="ws-shell" data-ws-theme={theme}>
        <div className="ws-loading-panel">
          <div className="ws-loading-spinner" aria-hidden="true" />
          <p>Opening Dopa workspace...</p>
        </div>
      </div>
    );
  }

  if (!workspace) {
    return (
      <div className="ws-shell" data-ws-theme={theme}>
        <div className="ws-error-panel" role="alert">
          <h1>Workspace temporarily unavailable</h1>
          <p>
            {loadError ||
              "Could not reach the local Rust workspace server. Check that ergo-api is running."}
          </p>
          <button
            type="button"
            className="ws-btn ws-btn-primary"
            onClick={() => void onRefreshWorkspace()}
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  const actor =
    workspace.teamMembers.find((m) => m.id === actorId) ?? workspace.teamMembers[0];

  const activeChannel =
    workspace.channels.find((c) => c.id === activeChannelId) ?? workspace.channels[0];

  const pendingCount = workspace.approvals.filter((a) => a.status === "pending").length;
  const unreadNotifs = workspace.notifications.length;
  const busyAgentHandle = streamState.thinking ? streamState.agentHandle : null;

  const handleSelectSection = (next: WorkspaceSection) => {
    setSection(next);
    setMobileOpen(false);
  };

  const handleSelectChannel = (chId: string) => {
    setActiveChannelId(chId);
    setSection("channels");
    setMobileOpen(false);
  };

  const handleSelectAgent = (handle: string) => {
    setSelectedAgentHandle(handle);
    setSection("agent");
    setMobileOpen(false);
  };

  const handleSelectDm = (memberId: string) => {
    setSelectedDmMemberId(memberId);
    setSection("dm");
    setMobileOpen(false);
  };

  const handleSwitchPersona = (memberId: string) => {
    setActorId(memberId);
    const chosen = workspace.teamMembers.find((m) => m.id === memberId);
    if (chosen) {
      onNotify(`Acting as ${chosen.name} (${chosen.title})`, "success");
    }
  };

  const handleAskInReleaseChannel = (agentHandle: string) => {
    const targetChannelId = actor.role === "guest" ? "ch_lp_shared" : "ch_uniswap_v4";
    const promptByAgent: Record<string, string> = {
      "@ada": "@ada Check PR #421 custom-domain sign-in tests on Mac Studio before we ship v2.4",
      "@theo": "@theo Run desktop and iPhone sign-in checks for v2.4",
      "@lia": "@lia Prepare the v2.4 customer update and pause in Approvals",
      "@astra": "@astra Check November vendor renewals in Google Drive",
    };
    const prompt = promptByAgent[agentHandle] ?? `${agentHandle} Share a quick status update for v2.4`;
    setSelectedAgentHandle(agentHandle);
    setActiveChannelId(targetChannelId);
    setSection("channels");
    setMobileOpen(false);
    void onRunChat({
      agentHandle,
      prompt,
      channelId: targetChannelId,
      actorId: actor.id,
    });
  };

  const handleSendDm = (peerId: string, text: string) => {
    const peerMember = workspace.teamMembers.find((m) => m.id === peerId);
    const peerSeed = {
      id: `dm_seed_${peerId}`,
      from: "other" as const,
      text: `Hey! Ping me anytime if you need a quick ${peerMember?.title ?? "team"} check before we ship v2.4.`,
      at: "09:14",
    };
    const msg = {
      id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      from: "self" as const,
      text,
      at: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }),
    };
    setDmThreadsByPeer((prev) => ({
      ...prev,
      [peerId]: [...(prev[peerId] ?? [peerSeed]), msg],
    }));
  };

  const isGuestActor = actor.role === "guest";
  const activeChannelIsLocked =
    activeChannel.visibility === "private" || activeChannel.visibility === "guest";
  const inspectorAgents = isGuestActor
    ? workspace.agents.filter((ag) => ag.handle === "@theo")
    : workspace.agents;
  const inspectorTeam = isGuestActor
    ? workspace.teamMembers.filter((m) => m.role === "guest" || m.id === "usr_henry")
    : workspace.teamMembers.slice(0, 8);

  const inDesktopShell =
    typeof window !== "undefined" &&
    Boolean((window as Window & { __agentesDesktop?: unknown }).__agentesDesktop);

  return (
    <div className="ws-shell" data-ws-theme={theme}>
      {inDesktopShell && (
        <div className="ws-desktop-drag-strip" data-tauri-drag-region="deep" aria-hidden="true" />
      )}
      {mobileOpen && (
        <div
          className="ws-mobile-backdrop"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <WorkspaceSidebar
        workspace={workspace}
        theme={theme}
        section={section}
        activeChannelId={activeChannel.id}
        selectedAgentHandle={selectedAgentHandle}
        selectedDmMemberId={selectedDmMemberId}
        actorId={actor.id}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileOpen}
        pendingCount={pendingCount}
        unreadNotifs={unreadNotifs}
        busyAgentHandle={busyAgentHandle}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        onCloseMobile={() => setMobileOpen(false)}
        onSelectSection={handleSelectSection}
        onSelectChannel={handleSelectChannel}
        onSelectAgent={handleSelectAgent}
        onSelectDm={handleSelectDm}
        onOpenCmdk={() => setCmdkOpen(true)}
        onOpenZenModal={() => setZenModalOpen(true)}
        onOpenDocs={() => onOpenDocs("epics")}
        onStartTour={handleStartTour}
        tourStep={tourStep}
        onNavigate={onNavigate}
        onSwitchPersona={handleSwitchPersona}
        onToggleTheme={onToggleTheme}
      />

      <main className={cx("ws-canvas", sidebarCollapsed && "is-rail")}>
        <div className="ws-tablet-bar">
          <span className="ws-tablet-bar-title">
            {section === "channels" ? (
              activeChannelIsLocked ? (
                <AgentesIcon name="lock" size={14} />
              ) : null
            ) : (
              <AgentesIcon
                name={
                  section === "home"
                    ? "home"
                    : section === "approvals"
                      ? "approvals"
                      : section === "templates"
                        ? "routines"
                        : section === "threads"
                          ? "threads"
                          : section === "runs"
                            ? "tasks"
                            : section === "drive"
                              ? "drive"
                              : section === "team"
                                ? "team"
                                : "compute"
                }
                size={14}
              />
            )}
            <span>
              {section === "channels"
                ? activeChannelIsLocked
                  ? activeChannel.name.replace(/^#+/, "")
                  : activeChannel.name.startsWith("#")
                    ? activeChannel.name
                    : `#${activeChannel.name}`
                : section === "home"
                  ? "Morning Brief"
                  : section === "markets"
                    ? "Market Desk"
                    : section === "templates"
                    ? "Templates & Playbooks"
                    : section === "compute"
                      ? "Compute & Vault"
                      : section === "team"
                        ? "Team & Agents"
                        : section === "approvals"
                          ? "Approvals Queue"
                          : section === "staff"
                            ? "24/7 AI Staff"
                            : section}
            </span>
          </span>
          <button
            type="button"
            className={cx("ws-tool-btn", membersOpen && "is-active")}
            onClick={() => setMembersOpen((v) => !v)}
            aria-label="Toggle context inspector"
            aria-expanded={membersOpen}
          >
            <AgentesIcon name="members" size={14} />
            <span>Context &amp; Roster</span>
          </button>
        </div>

        <div className="ws-canvas-split">
          <div className="ws-canvas-stage">
            {tourStep !== null && WORKSPACE_TOUR_STEPS[tourStep] && (
              <div className="ws-tour-bar" data-testid="tour-guide-bar" role="region" aria-label="Product Tour">
                <div className="ws-tour-bar-info">
                  <span className="ws-tour-pill">
                    Step {tourStep + 1} of {WORKSPACE_TOUR_STEPS.length}
                  </span>
                  <strong>{WORKSPACE_TOUR_STEPS[tourStep].title}</strong>
                  <span>{WORKSPACE_TOUR_STEPS[tourStep].summary}</span>
                </div>
                <div className="ws-tour-bar-actions">
                  {tourStep > 0 && (
                    <button
                      type="button"
                      className="ws-btn ws-btn-ghost"
                      onClick={() => handleStartTour(tourStep - 1)}
                    >
                      Back
                    </button>
                  )}
                  {tourStep < WORKSPACE_TOUR_STEPS.length - 1 ? (
                    <button
                      type="button"
                      className="ws-btn ws-btn-primary"
                      onClick={() => handleStartTour(tourStep + 1)}
                    >
                      Next step
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="ws-btn ws-btn-primary"
                      onClick={() => {
                        setTourStep(null);
                        handleSelectSection("home");
                      }}
                    >
                      Finish tour
                    </button>
                  )}
                  <button
                    type="button"
                    className="ws-icon-btn"
                    onClick={() => setTourStep(null)}
                    aria-label="Close product tour"
                  >
                    <AgentesIcon name="close" size={14} />
                  </button>
                </div>
              </div>
            )}

            {section === "channels" && (
              <ChannelSection
                key={activeChannel.id}
                workspace={workspace}
                channel={activeChannel}
                actor={actor}
                streamState={streamState}
                chatBusy={chatBusy}
                approvalBusy={approvalBusy}
                onApproveCheckpoint={onApproveCheckpoint}
                membersOpen={membersOpen}
                onToggleMembers={() => setMembersOpen((v) => !v)}
                onToggleMobileDrawer={() => setMobileOpen(true)}
                onSwitchPersona={handleSwitchPersona}
                onRunChat={onRunChat}
                onOpenAgent={handleSelectAgent}
                onOpenDm={handleSelectDm}
                onSelectChannel={handleSelectChannel}
                onOpenSection={(sec) => handleSelectSection(sec)}
              />
            )}

            {section === "approvals" && (
              <ApprovalsSection
                workspace={workspace}
                actor={actor}
                approvalBusy={approvalBusy}
                stageBusy={stageBusy}
                onApproveCheckpoint={onApproveCheckpoint}
                onStageCheckpoint={onStageCheckpoint}
                onToggleMobileDrawer={() => setMobileOpen(true)}
              />
            )}

            {section === "team" && (
              <TeamSection
                workspace={workspace}
                actorId={actor.id}
                busyAgentHandle={busyAgentHandle}
                onSwitchPersona={handleSwitchPersona}
                onOpenAgent={handleSelectAgent}
                onAskInReleaseChannel={handleAskInReleaseChannel}
                onToggleMobileDrawer={() => setMobileOpen(true)}
              />
            )}

            {section === "staff" && (
              <AiStaffSection
                actor={actor}
                onNotify={onNotify}
                onRefreshWorkspace={onRefreshWorkspace}
                onToggleMobileDrawer={() => setMobileOpen(true)}
              />
            )}

            {section === "markets" && (
              <MarketsSection
                actor={actor}
                onRefreshWorkspace={onRefreshWorkspace}
                onSelectSection={handleSelectSection}
                onNotify={onNotify}
                onToggleMobileDrawer={() => setMobileOpen(true)}
              />
            )}

            {section !== "channels" &&
              section !== "approvals" &&
              section !== "team" &&
              section !== "staff" &&
              section !== "markets" && (
              <WorkspaceExtras
                section={section}
                workspace={workspace}
                actor={actor}
                selectedAgentHandle={selectedAgentHandle}
                selectedDmMemberId={selectedDmMemberId}
                dmThread={
                  dmThreadsByPeer[selectedDmMemberId] ?? [
                    {
                      id: `dm_seed_${selectedDmMemberId}`,
                      from: "other",
                      text: `Hey! Ping me anytime if you need a quick ${
                        workspace.teamMembers.find((m) => m.id === selectedDmMemberId)?.title ??
                        "team"
                      } check before we ship v2.4.`,
                      at: "09:14",
                    },
                  ]
                }
                onSendDm={handleSendDm}
                streamState={streamState}
                chatBusy={chatBusy}
                stageBusy={stageBusy}
                onStageCheckpoint={onStageCheckpoint}
                onNotify={onNotify}
                onSelectSection={handleSelectSection}
                onSelectChannel={handleSelectChannel}
                onSelectAgent={handleSelectAgent}
                onRunChat={onRunChat}
                onStartTour={handleStartTour}
                onToggleMobileDrawer={() => setMobileOpen(true)}
              />
            )}
          </div>

          {section !== "channels" && (
            <aside
              className={cx("members-side ws-inspector", membersOpen && "is-open")}
              aria-label="Workspace context and roster"
            >
              <div className="members-side__head">
                <strong>Context &amp; Roster</strong>
                <button
                  type="button"
                  className="ws-icon-btn ws-inspector-close-btn"
                  onClick={() => setMembersOpen(false)}
                  aria-label="Close context inspector"
                >
                  <AgentesIcon name="close" size={15} />
                </button>
              </div>
              <div className="members-side__scroll">
                <div className="ws-inspector-card">
                  <div className="ws-inspector-card-row">
                    <span>Signed in as</span>
                    <strong>{actor.name}</strong>
                  </div>
                  {!isGuestActor && (
                    <>
                      <div className="ws-inspector-card-row">
                        <span>Approval Mode</span>
                        <strong>Hold to approve</strong>
                      </div>
                      <div className="ws-inspector-card-row">
                        <span>Saved Actions</span>
                        <strong>{workspace.signedReceiptCount} verified</strong>
                      </div>
                    </>
                  )}
                </div>

                <div className="members-group">
                  <div className="members-group__label">
                    Agents ({inspectorAgents.length})
                  </div>
                  {inspectorAgents.map((ag) => (
                    <button
                      key={ag.id}
                      type="button"
                      className="members-row ws-inspector-member"
                      data-member-id={ag.id}
                      data-avatar-kind="agent"
                      onClick={() => handleSelectAgent(ag.handle)}
                    >
                      <AgentesAgentAvatar
                        agentHandle={ag.handle}
                        name={ag.name}
                        size="sm"
                        busy={busyAgentHandle === ag.handle}
                      />
                      <span className="members-row__text">
                        <strong>
                          {ag.name} ({ag.handle})
                        </strong>
                        <small>{ag.role}</small>
                      </span>
                    </button>
                  ))}
                </div>

                <div className="members-group">
                  <div className="members-group__label">
                    {isGuestActor
                      ? `Guest Scope (${inspectorTeam.length})`
                      : `Dopa Team (${workspace.teamMembers.length})`}
                  </div>
                  {inspectorTeam.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="members-row ws-inspector-member"
                      data-member-id={m.id}
                      data-avatar-kind={m.role === "guest" ? "guest" : "human"}
                      onClick={() => handleSwitchPersona(m.id)}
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
              </div>
            </aside>
          )}
        </div>
      </main>

      <QuickSwitcherModal
        open={cmdkOpen}
        channels={workspace.channels}
        agents={workspace.agents}
        members={workspace.teamMembers}
        onClose={() => setCmdkOpen(false)}
        onSelectChannel={handleSelectChannel}
        onSelectAgent={handleSelectAgent}
        onSelectMember={handleSelectDm}
        onSelectSection={handleSelectSection}
        onAskAgent={(handle, text) => {
          setSection("channels");
          void onRunChat({
            agentHandle: handle,
            prompt: text,
            channelId: activeChannel.id,
            actorId: actor.id,
          });
        }}
      />

      <ZenControlModal
        open={zenModalOpen}
        workspace={workspace}
        actorId={actor.id}
        onClose={() => setZenModalOpen(false)}
        onSwitchPersona={handleSwitchPersona}
        onNotify={onNotify}
        onRefreshWorkspace={onRefreshWorkspace}
      />
    </div>
  );
}
