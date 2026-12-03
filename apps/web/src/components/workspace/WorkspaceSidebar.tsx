import { useEffect, useRef, useState } from "react";
import { cx } from "../../lib/agentes/cx";
import { agentMetaOf, DEPARTMENTS, memberMetaOf } from "../../lib/agentes/roster";
import type { AgentProfile, ChannelRoom, TeamMember, WorkspaceResponse } from "../../types";
import { ErgoIconMark } from "../ErgoBrandMark";
import { AgentesAgentAvatar, AgentesPersonAvatar } from "./AgentesAvatar";
import { AgentesIcon } from "./AgentesIcon";
import { SidebarHorizon } from "./SidebarHorizon";
import { canMemberViewChannel, type WorkspaceSection } from "./wsTypes";

type SessionLens = "agent" | "room";

const AGENT_SESSION_SUMMARIES: Record<
  string,
  { summary: string; channelId: string; scheduleLabel: string }
> = {
  "@ada": {
    summary: "ETH/USDC · ada.dopa.eth",
    channelId: "ch_uniswap_v4",
    scheduleLabel: "Hook",
  },
  "@theo": {
    summary: "ENS & Risk Firewall OK",
    channelId: "ch_btc_x402",
    scheduleLabel: "08:30",
  },
  "@lia": {
    summary: "$1,850 swap staged",
    channelId: "ch_uniswap_v4",
    scheduleLabel: "HCS",
  },
  "@astra": {
    summary: "250 sats Tachi x402",
    channelId: "ch_market_desk",
    scheduleLabel: "x402",
  },
};

export function WorkspaceSidebar({
  workspace,
  theme,
  section,
  activeChannelId,
  selectedAgentHandle,
  selectedDmMemberId,
  actorId,
  collapsed,
  mobileOpen,
  pendingCount,
  unreadNotifs,
  busyAgentHandle,
  onToggleCollapse,
  onCloseMobile,
  onSelectSection,
  onSelectChannel,
  onSelectAgent,
  onSelectDm,
  onOpenCmdk,
  onOpenZenModal,
  onOpenDocs,
  onStartTour,
  tourStep,
  onNavigate,
  onSwitchPersona,
  onToggleTheme,
}: {
  workspace: WorkspaceResponse;
  theme: "dark" | "light";
  section: WorkspaceSection;
  activeChannelId: string;
  selectedAgentHandle: string;
  selectedDmMemberId: string;
  actorId: string;
  collapsed: boolean;
  mobileOpen: boolean;
  pendingCount: number;
  unreadNotifs: number;
  busyAgentHandle: string | null;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onSelectSection: (section: WorkspaceSection) => void;
  onSelectChannel: (channelId: string) => void;
  onSelectAgent: (handle: string) => void;
  onSelectDm: (memberId: string) => void;
  onOpenCmdk: () => void;
  onOpenZenModal: () => void;
  onOpenDocs: () => void;
  onStartTour: (stepIndex?: number) => void;
  tourStep?: number | null;
  onNavigate: (path: string) => void;
  onSwitchPersona: (memberId: string) => void;
  onToggleTheme: () => void;
}) {
  const [sessionLens, setSessionLens] = useState<SessionLens>("agent");
  const [channelsOpen, setChannelsOpen] = useState(true);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const [dmsOpen, setDmsOpen] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const moreWrapRef = useRef<HTMLDivElement>(null);
  const notifWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreOpen && !notifOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (moreOpen && moreWrapRef.current && !moreWrapRef.current.contains(target)) {
        setMoreOpen(false);
      }
      if (notifOpen && notifWrapRef.current && !notifWrapRef.current.contains(target)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen, notifOpen]);

  const actorMember =
    workspace.teamMembers.find((m) => m.id === actorId) ?? workspace.teamMembers[0];

  const channels = workspace.channels;
  const agents = workspace.agents;
  const dmMembers = workspace.teamMembers.filter((m) => m.id !== actorId).slice(0, 5);

  const primaryPersonaOptions = workspace.teamMembers.filter((m) =>
    ["usr_harry", "usr_henry", "usr_daniel", "usr_tyr", "usr_guest"].includes(m.id),
  );

  const agentByHandle = new Map<string, AgentProfile>();
  for (const ag of agents) agentByHandle.set(ag.handle, ag);

  const visibleSessionChannels = channels.filter((ch) =>
    canMemberViewChannel(actorMember?.role ?? "member", ch.visibility),
  );
  const nodeReady = /online|healthy|ready/i.test(workspace.computeNode.status);

  return (
    <aside
      className={cx(
        "ws-sidebar",
        collapsed && "is-collapsed",
        mobileOpen && "is-open",
      )}
      aria-label="Workspace navigation"
    >
      <div className="ws-sidebar-top">
        <button
          type="button"
          className="ws-org-btn"
          onClick={() => onNavigate("/")}
          title="Return to Dopa landing page"
        >
          <ErgoIconMark size={22} className="ws-org-mark" />
          {!collapsed && (
            <span className="ws-org-meta">
              <strong>Dopa Markets</strong>
              <span>
                {workspace.teamMembers.length} people · {workspace.agents.length} agents
              </span>
            </span>
          )}
        </button>

        <div className="ws-sidebar-controls">
          <button
            type="button"
            className="ws-icon-btn ws-collapse-desktop"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar to icon rail"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <AgentesIcon name="sidebarLeft" size={15} />
          </button>
          <button
            type="button"
            className="ws-icon-btn ws-close-mobile"
            onClick={onCloseMobile}
            aria-label="Close workspace navigation drawer"
          >
            <AgentesIcon name="close" size={15} />
          </button>
        </div>
      </div>

      {!collapsed && (
        <button
          type="button"
          className="ws-server-pill"
          data-testid="sidebar-compute-pill"
          onClick={() => onSelectSection("compute")}
          title="Inspect connected Mac Studio and app connectors"
        >
          <span className={cx("ws-server-dot", nodeReady && "is-ready")} aria-hidden="true" />
          <span className="ws-server-pill-label">
            Mac Studio · {workspace.computeNode.inboundPorts} ports
          </span>
          <span className="ws-server-pill-badge">{nodeReady ? "Ready" : "Offline"}</span>
        </button>
      )}

      <div className="ws-sidebar-search-row">
        <button
          type="button"
          className="ws-cmdk-btn"
          onClick={onOpenCmdk}
          aria-label="Quick Switcher"
          title="Go to room, agent, or playbook (Command + K)"
        >
          <AgentesIcon name="search" size={14} />
          {!collapsed && (
            <>
              <span>Search or delegate...</span>
              <kbd>⌘K</kbd>
            </>
          )}
        </button>
      </div>

      <div className="ws-sidebar-scroll">
        <nav className="ws-nav-group" aria-label="Workspace views">
          <button
            type="button"
            className={cx("ws-nav-item", section === "home" && tourStep === null && "is-active")}
            onClick={() => onSelectSection("home")}
            title="Morning Brief and Home"
          >
            <AgentesIcon name="home" size={15} />
            {!collapsed && (
              <>
                <span>Home</span>
                <span className="ws-nav-tag">Brief</span>
              </>
            )}
          </button>

          <button
            type="button"
            className={cx("ws-nav-item", section === "markets" && "is-active")}
            onClick={() => onSelectSection("markets")}
            data-testid="sidebar-markets-btn"
            title="Agentic Markets: x402, Uniswap v4, ENS, Hedera"
          >
            <AgentesIcon name="dashboards" size={15} />
            {!collapsed && (
              <>
                <span>Markets</span>
                <span className="ws-nav-tag">4</span>
              </>
            )}
          </button>

          <button
            type="button"
            className={cx("ws-nav-item", section === "approvals" && "is-active")}
            onClick={() => onSelectSection("approvals")}
            title="Approvals"
          >
            <AgentesIcon name="approvals" size={15} />
            {!collapsed && (
              <>
                <span>Approvals</span>
                {pendingCount > 0 && <span className="ws-badge-count">{pendingCount}</span>}
              </>
            )}
          </button>

          <button
            type="button"
            className={cx("ws-nav-item", section === "threads" && "is-active")}
            onClick={() => onSelectSection("threads")}
            title="Threads"
          >
            <AgentesIcon name="threads" size={15} />
            {!collapsed && <span>Threads</span>}
          </button>

          <button
            type="button"
            className={cx("ws-nav-item", section === "runs" && "is-active")}
            onClick={() => onSelectSection("runs")}
            title="Runs and Tasks"
          >
            <AgentesIcon name="tasks" size={15} />
            {!collapsed && <span>Runs &amp; Tasks</span>}
          </button>

          <button
            type="button"
            className={cx("ws-nav-item", section === "drive" && "is-active")}
            onClick={() => onSelectSection("drive")}
            title="Signed Drive"
          >
            <AgentesIcon name="drive" size={15} />
            {!collapsed && <span>Drive</span>}
          </button>

          <button
            type="button"
            className={cx("ws-nav-item", section === "team" && "is-active")}
            onClick={() => onSelectSection("team")}
            title="Team and Agents"
          >
            <AgentesIcon name="team" size={15} />
            {!collapsed && <span>Team &amp; Agents</span>}
          </button>

          <button
            type="button"
            className={cx("ws-nav-item", section === "compute" && "is-active")}
            onClick={() => onSelectSection("compute")}
            title="Compute and Vault"
          >
            <AgentesIcon name="compute" size={15} />
            {!collapsed && <span>Compute &amp; Vault</span>}
          </button>

          <button
            type="button"
            className={cx("ws-nav-item", tourStep !== null && tourStep !== undefined && "is-active")}
            onClick={() => onStartTour(0)}
            data-testid="sidebar-tour-btn"
            title="Start 4-step Product Tour"
          >
            <AgentesIcon name="sparkles" size={15} />
            {!collapsed && (
              <>
                <span>Product Tour</span>
                <span className="ws-nav-tag">4 steps</span>
              </>
            )}
          </button>

          <button
            type="button"
            className="ws-nav-item ws-nav-item--zen"
            onClick={onOpenZenModal}
            data-testid="ws-safety-trigger"
            title="Safety rules, activity log, and workspace export"
          >
            <AgentesIcon name="shield" size={15} />
            {!collapsed && (
              <>
                <span>Safety &amp; Export</span>
                <span className="ws-nav-dot" aria-hidden="true" />
              </>
            )}
          </button>

          <div className="ws-more-wrap" ref={moreWrapRef}>
            <button
              type="button"
              className={cx(
                "ws-nav-item",
                ["wiki", "routines", "calendar", "dashboards", "staff"].includes(section) && "is-active",
              )}
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              title="More workspace tools"
            >
              <AgentesIcon name="more" size={15} />
              {!collapsed && <span>More</span>}
            </button>

            {moreOpen && (
              <div className="ws-more-popover" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    onSelectSection("staff");
                  }}
                >
                  <AgentesIcon name="tasks" size={15} />
                  <span>24/7 AI Staff</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    onSelectSection("wiki");
                  }}
                >
                  <AgentesIcon name="wiki" size={15} />
                  <span>Wiki</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    onSelectSection("routines");
                  }}
                >
                  <AgentesIcon name="routines" size={15} />
                  <span>Routines</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    onSelectSection("calendar");
                  }}
                >
                  <AgentesIcon name="calendar" size={15} />
                  <span>Calendar</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    onSelectSection("dashboards");
                  }}
                >
                  <AgentesIcon name="dashboards" size={15} />
                  <span>Dashboards</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    onSelectSection("templates");
                  }}
                >
                  <AgentesIcon name="routines" size={15} />
                  <span>Templates</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    onNavigate("/deck");
                  }}
                >
                  <AgentesIcon name="external" size={15} />
                  <span>Pitch Deck</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    onNavigate("/updates");
                  }}
                >
                  <AgentesIcon name="updates" size={15} />
                  <span>Updates (v0.1)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenDocs();
                  }}
                >
                  <AgentesIcon name="external" size={15} />
                  <span>Product Docs</span>
                </button>
              </div>
            )}
          </div>
        </nav>

        {!collapsed && (
          <div className="ws-sidebar-section" data-testid="sidebar-rooms-group">
            <button
              type="button"
              className="ws-section-head"
              onClick={() => setChannelsOpen((v) => !v)}
              aria-expanded={channelsOpen}
            >
              <AgentesIcon name={channelsOpen ? "chevronDown" : "chevronRight"} size={11} />
              <span>Rooms</span>
            </button>
            {channelsOpen && (
              <div className="ws-section-list">
                {channels.map((ch: ChannelRoom) => {
                  const cleanSlug = ch.name.replace(/^#+/, "");
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      className={cx(
                        "ws-room-subitem",
                        section === "channels" && activeChannelId === ch.id && "is-active",
                      )}
                      onClick={() => onSelectChannel(ch.id)}
                    >
                      <span className="ws-room-prefix">
                        {ch.visibility === "private" || ch.visibility === "guest" ? (
                          <AgentesIcon name="lock" size={13} />
                        ) : (
                          <AgentesIcon name="hash" size={13} />
                        )}
                      </span>
                      <span className="ws-room-name">
                        <span className="sr-only">#</span>
                        {cleanSlug}
                      </span>
                      {ch.visibility !== "public" && (
                        <span className="ws-room-scope">{ch.visibility}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="ws-sidebar-section">
          {!collapsed && (
            <button
              type="button"
              className="ws-section-head"
              onClick={() => setAgentsOpen((v) => !v)}
              aria-expanded={agentsOpen}
            >
              <AgentesIcon name={agentsOpen ? "chevronDown" : "chevronRight"} size={11} />
              <span>Companion &amp; Agents</span>
            </button>
          )}
          <div className="ws-section-list">
            <button
              type="button"
              className={cx(
                "ws-agent-row ws-agent-row--featured",
                section === "agent" && selectedAgentHandle === "@lodi" && "is-active",
              )}
              onClick={() => onSelectAgent("@lodi")}
              title="Lodi · your right hand"
            >
              <AgentesAgentAvatar
                agentHandle="@lodi"
                size="sm"
                busy={busyAgentHandle === "@lodi"}
              />
              {!collapsed && (
                <>
                  <span className="ws-agent-row-text">
                    <strong>Lodi</strong>
                    <small>Your right hand</small>
                  </span>
                  <span className="ws-new-pill">Ready</span>
                </>
              )}
            </button>

            {(agentsOpen || collapsed) &&
              DEPARTMENTS.map((dept) => (
                <div key={dept.id} className="ws-agent-dept-group">
                  {!collapsed && <div className="ws-agent-dept-label">{dept.name}</div>}
                  {dept.agentHandles.map((handle) => {
                    const ag = agentByHandle.get(handle);
                    const meta = agentMetaOf(handle);
                    const isBusy = busyAgentHandle === handle;
                    const isActive = section === "agent" && selectedAgentHandle === handle;
                    return (
                      <button
                        key={handle}
                        type="button"
                        className={cx("ws-agent-row", isActive && "is-active")}
                        onClick={() => onSelectAgent(handle)}
                        title={`${ag?.name ?? meta.name} (${ag?.role ?? meta.department})`}
                      >
                        <AgentesAgentAvatar
                          agentHandle={handle}
                          name={ag?.name ?? meta.name}
                          size="sm"
                          busy={isBusy}
                          waiting={meta.waitingOnUser}
                        />
                        {!collapsed && (
                          <span className="ws-agent-row-text">
                            <strong>{ag?.name ?? meta.name}</strong>
                            <small>{isBusy ? "Running task..." : meta.statusText}</small>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
          </div>
        </div>

        {!collapsed && (
          <div className="ws-sidebar-section ws-sessions-box" data-testid="sidebar-sessions-box">
            <div className="ws-sessions-head">
              <span className="ws-sessions-label">Sessions</span>
              <div
                className="ws-sessions-seg"
                data-testid="sidebar-sessions-toggle"
                role="tablist"
                aria-label="Group active sessions"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={sessionLens === "agent"}
                  className={cx("ws-sessions-seg-btn", sessionLens === "agent" && "is-active")}
                  onClick={() => setSessionLens("agent")}
                >
                  By Agent
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sessionLens === "room"}
                  className={cx("ws-sessions-seg-btn", sessionLens === "room" && "is-active")}
                  onClick={() => setSessionLens("room")}
                >
                  By Room
                </button>
              </div>
            </div>

            <div className="ws-sessions-list">
              {sessionLens === "agent"
                ? (actorMember?.role === "guest"
                    ? agents.filter((ag) => ag.handle === "@theo")
                    : agents
                  ).map((ag) => {
                    const info = AGENT_SESSION_SUMMARIES[ag.handle];
                    const isBusy = busyAgentHandle === ag.handle;
                    return (
                      <button
                        key={`sess-ag-${ag.id}`}
                        type="button"
                        className="ws-session-pill-row"
                        title={`${ag.name}: ${isBusy ? "Running now..." : info?.summary ?? ag.role}`}
                        onClick={() =>
                          onSelectChannel(
                            actorMember?.role === "guest"
                              ? "ch_lp_shared"
                              : info?.channelId ?? "ch_uniswap_v4",
                          )
                        }
                      >
                        <AgentesAgentAvatar
                          agentHandle={ag.handle}
                          name={ag.name}
                          size="xs"
                          busy={isBusy}
                          waiting={ag.handle === "@lia" && pendingCount > 0}
                          framed={false}
                        />
                        <span className="ws-session-pill-inline">
                          <strong>{ag.name}</strong>
                          <small>{isBusy ? "Running now..." : info?.summary ?? ag.role}</small>
                        </span>
                        <span className="ws-session-time">{info?.scheduleLabel ?? "Live"}</span>
                      </button>
                    );
                  })
                : visibleSessionChannels.map((ch) => {
                    const cleanSlug = ch.name.replace(/^#+/, "");
                    return (
                      <button
                        key={`sess-rm-${ch.id}`}
                        type="button"
                        className="ws-session-pill-row"
                        title={`#${cleanSlug}: ${ch.activeAgent} · ${ch.messages.length} turns`}
                        onClick={() => onSelectChannel(ch.id)}
                      >
                        <span className="ws-room-prefix">
                          {ch.visibility === "private" || ch.visibility === "guest" ? (
                            <AgentesIcon name="lock" size={12} />
                          ) : (
                            <AgentesIcon name="hash" size={12} />
                          )}
                        </span>
                        <span className="ws-session-pill-inline">
                          <strong>{cleanSlug}</strong>
                          <small>{ch.activeAgent} · {ch.messages.length} turns</small>
                        </span>
                        <span className="ws-session-time">Active</span>
                      </button>
                    );
                  })}
            </div>
          </div>
        )}

        {!collapsed && (
          <div className="ws-sidebar-section">
            <button
              type="button"
              className="ws-section-head"
              onClick={() => setDmsOpen((v) => !v)}
              aria-expanded={dmsOpen}
            >
              <AgentesIcon name={dmsOpen ? "chevronDown" : "chevronRight"} size={11} />
              <span>Direct Messages</span>
            </button>
            {dmsOpen && (
              <div className="ws-section-list">
                {dmMembers.map((m: TeamMember) => {
                  const meta = memberMetaOf(m.id, m.name);
                  const isActive = section === "dm" && selectedDmMemberId === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={cx("ws-dm-row", isActive && "is-active")}
                      onClick={() => onSelectDm(m.id)}
                    >
                      <AgentesPersonAvatar
                        memberId={m.id}
                        name={m.name}
                        size="sm"
                        presence={meta.presence}
                      />
                      <span className="ws-dm-text">
                        <strong>{m.name}</strong>
                        <small>{m.title}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="ws-sidebar-footer">
        <SidebarHorizon
          working={busyAgentHandle ? 1 : 0}
          total={agents.length}
          theme={theme}
        />
        <div className="ws-foot-persona">
          {actorMember && (
            <AgentesPersonAvatar
              memberId={actorMember.id}
              name={actorMember.name}
              size="sm"
              presence="online"
            />
          )}
          {!collapsed && (
            <label className="ws-persona-wrap">
              <span className="sr-only">Active persona</span>
              {actorMember && (
                <span className="ws-persona-display" aria-hidden="true">
                  <span className="ws-persona-copy">
                    <strong>{actorMember.name}</strong>
                    <small>{actorMember.title}</small>
                  </span>
                  <AgentesIcon name="chevronDown" size={12} />
                </span>
              )}
              <select
                id="ws-persona-select"
                className="ws-persona-select"
                value={actorId}
                onChange={(e) => onSwitchPersona(e.target.value)}
                aria-label="Acting persona"
              >
                {primaryPersonaOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.title})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="ws-foot-actions">
          <div className="ws-notif-wrap" ref={notifWrapRef}>
            <button
              type="button"
              className="ws-icon-btn"
              onClick={() => setNotifOpen((v) => !v)}
              aria-label={`Notifications (${unreadNotifs})`}
              title="Notifications"
            >
              <AgentesIcon name="bell" size={15} />
              {unreadNotifs > 0 && <span className="ws-notif-dot" />}
            </button>

            {notifOpen && (
              <div className="ws-notif-popover" role="dialog" aria-label="Workspace notifications">
                <div className="ws-notif-head">
                  <strong>Proactive Activity</strong>
                  <button
                    type="button"
                    className="ws-icon-btn"
                    onClick={() => setNotifOpen(false)}
                    aria-label="Close notifications"
                  >
                    <AgentesIcon name="close" size={14} />
                  </button>
                </div>
                <div className="ws-notif-list">
                  {workspace.notifications.slice(0, 5).map((n) => (
                    <div key={n.id} className="ws-notif-item">
                      <strong>{n.title}</strong>
                      <p>
                        {n.subtitle} · {n.relativeTime}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            className="ws-icon-btn"
            onClick={onToggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
          >
            <AgentesIcon name={theme === "dark" ? "sun" : "moon"} size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
}
