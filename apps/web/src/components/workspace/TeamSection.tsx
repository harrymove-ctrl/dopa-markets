import { useMemo, useState } from "react";
import { cx } from "../../lib/agentes/cx";
import {
  agentMetaOf,
  DEPARTMENTS,
  memberMetaOf,
} from "../../lib/agentes/roster";
import type { AgentProfile, TeamMember, WorkspaceResponse } from "../../types";
import { ErgoTelemetryDial } from "../ErgoTelemetryDial";
import { AgentesAgentAvatar, AgentesPersonAvatar, PersonPortraitCanvas } from "./AgentesAvatar";
import { AgentesIcon } from "./AgentesIcon";
import { handleSlugForMember } from "./wsTypes";

type TeamTab = "list" | "chart" | "map" | "sectors" | "usage";
type AgentsFilter = "all" | "mine" | "working" | "waiting" | "unowned";
type PeopleDisplayMode = "both" | "cards" | "table";

export function TeamSection({
  workspace,
  actorId,
  busyAgentHandle,
  onSwitchPersona,
  onOpenAgent,
  onAskInReleaseChannel,
  onToggleMobileDrawer,
}: {
  workspace: WorkspaceResponse;
  actorId: string;
  busyAgentHandle: string | null;
  onSwitchPersona: (memberId: string) => void;
  onOpenAgent: (handle: string) => void;
  onAskInReleaseChannel: (agentHandle: string) => void;
  onToggleMobileDrawer: () => void;
}) {
  const [tab, setTab] = useState<TeamTab>("list");
  const [peopleMode, setPeopleMode] = useState<PeopleDisplayMode>("both");
  const [peopleSearch, setPeopleSearch] = useState("");
  const [agentFilter, setAgentFilter] = useState<AgentsFilter>("all");
  const [agentSearch, setAgentSearch] = useState("");
  const [groupBy, setGroupBy] = useState<"department" | "owner">("department");

  const memberById = useMemo(() => {
    const map = new Map<string, TeamMember>();
    for (const m of workspace.teamMembers) map.set(m.id, m);
    return map;
  }, [workspace.teamMembers]);

  const commandOssCore = useMemo(
    () => workspace.teamMembers.filter((m) => m.role !== "guest"),
    [workspace.teamMembers],
  );
  const externalGuests = useMemo(
    () => workspace.teamMembers.filter((m) => m.role === "guest"),
    [workspace.teamMembers],
  );

  const filteredPeople = useMemo(() => {
    const q = peopleSearch.trim().toLowerCase();
    if (!q) return workspace.teamMembers;
    return workspace.teamMembers.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.title.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q),
    );
  }, [workspace.teamMembers, peopleSearch]);

  const filteredShowcaseCards = useMemo(() => {
    const q = peopleSearch.trim().toLowerCase();
    if (!q) return commandOssCore;
    return commandOssCore.filter(
      (m) => m.name.toLowerCase().includes(q) || m.title.toLowerCase().includes(q),
    );
  }, [commandOssCore, peopleSearch]);

  const filteredAgents = useMemo(() => {
    const q = agentSearch.trim().toLowerCase();
    return workspace.agents.filter((ag) => {
      const meta = agentMetaOf(ag.handle);
      const isWorking = busyAgentHandle === ag.handle;
      if (agentFilter === "mine" && meta.ownerId !== actorId) return false;
      if (agentFilter === "working" && !isWorking) return false;
      if (agentFilter === "waiting" && !meta.waitingOnUser) return false;
      if (agentFilter === "unowned" && meta.ownerId) return false;
      if (q) {
        return (
          ag.name.toLowerCase().includes(q) ||
          ag.handle.toLowerCase().includes(q) ||
          ag.role.toLowerCase().includes(q) ||
          meta.department.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [workspace.agents, agentFilter, agentSearch, actorId, busyAgentHandle]);

  const groupedAgents = useMemo(() => {
    const groups = new Map<string, AgentProfile[]>();
    for (const ag of filteredAgents) {
      const meta = agentMetaOf(ag.handle);
      const key = groupBy === "department" ? meta.department : meta.ownerName;
      const bucket = groups.get(key) ?? [];
      bucket.push(ag);
      groups.set(key, bucket);
    }
    return Array.from(groups.entries());
  }, [filteredAgents, groupBy]);

  return (
    <div className="ws-page ws-team-page">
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
            <h1>Team</h1>
            <p>Manage team, agent ownership, and permissions.</p>
          </div>
        </div>
      </header>

      <nav className="ws-team-tabs" role="tablist" aria-label="Team views">
        {(
          [
            ["list", "List"],
            ["chart", "Org chart"],
            ["map", "Map"],
            ["sectors", "Departments"],
            ["usage", "Governance and usage"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={cx("ws-tab-btn", tab === key && "is-active")}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === "list" && (
        <div className="ws-team-list-stack">
          <section className="ws-team-block" aria-labelledby="team-people-title">
            <div className="ws-block-head">
              <div>
                <h2 id="team-people-title">
                  People <span>({workspace.teamMembers.length})</span>
                </h2>
                <p>Dopa team members with separate rooms for leadership and clients.</p>
              </div>
              <div className="ws-block-controls">
                <div className="ws-seg-group" role="group" aria-label="People display mode">
                  {(
                    [
                      ["both", "Cards + Table"],
                      ["cards", "Cards"],
                      ["table", "Table"],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      className={cx("ws-seg-btn", peopleMode === mode && "is-active")}
                      onClick={() => setPeopleMode(mode)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="ws-inline-search">
                  <AgentesIcon name="search" size={14} />
                  <input
                    type="search"
                    value={peopleSearch}
                    onChange={(e) => setPeopleSearch(e.target.value)}
                    placeholder="Search people or roles..."
                    aria-label="Search Dopa people"
                  />
                </label>
              </div>
            </div>

            {peopleMode !== "table" && (
              <div className="team-cmdoss-showcase">
                <div className="team-cmdoss-bar">
                  <span className="team-cmdoss-prompt">cmdoss@ergo:~$ ./team</span>
                  <span className="team-cmdoss-meta">
                    {commandOssCore.length} Dopa Team · {externalGuests.length} External Guest
                  </span>
                </div>

                <div className="team-cmdoss-grid">
                  {filteredShowcaseCards.map((m) => {
                    const meta = memberMetaOf(m.id, m.name);
                    const isSelf = m.id === actorId;
                    return (
                      <article
                        key={m.id}
                        className={cx("team-cmdoss-card", isSelf && "is-self")}
                        data-member-id={m.id}
                      >
                        <button
                          type="button"
                          className="team-cmdoss-trigger"
                          onClick={() => onSwitchPersona(m.id)}
                          title={`Act as ${m.name} (${m.title})`}
                        >
                          <div
                            className="team-cmdoss-portrait"
                            style={{ backgroundColor: meta.cardBg }}
                          >
                            <PersonPortraitCanvas recipe={meta.recipe} crop="full" />
                          </div>
                          <div className="team-cmdoss-caption">
                            <span className="team-cmdoss-name">{m.name.toUpperCase()}</span>
                            <span className="team-cmdoss-role">{m.title.toUpperCase()}</span>
                          </div>
                        </button>
                      </article>
                    );
                  })}
                </div>

                {externalGuests.map((guest) => {
                  const meta = memberMetaOf(guest.id, guest.name);
                  return (
                    <div
                      key={guest.id}
                      className="team-cmdoss-guest-strip"
                      data-member-id={guest.id}
                    >
                      <div className="team-cmdoss-guest-face" style={{ backgroundColor: meta.cardBg }}>
                        <PersonPortraitCanvas recipe={meta.recipe} crop="full" />
                      </div>
                      <div className="team-cmdoss-guest-info">
                        <strong>{guest.name.toUpperCase()}</strong>
                        <span>{guest.title.toUpperCase()} · Scoped exclusively to #lp-shared</span>
                      </div>
                      <button
                        type="button"
                        className="ws-btn ws-btn-ghost"
                        onClick={() => onSwitchPersona(guest.id)}
                      >
                        {actorId === guest.id ? "Acting as Guest" : "Test Guest Isolation"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {peopleMode !== "cards" && (
              <div className="ws-borderless-table-wrap">
                <table className="ws-borderless-table">
                  <thead>
                    <tr>
                      <th>NAME</th>
                      <th>ROLE</th>
                      <th>DEPARTMENT</th>
                      <th>ACCESS</th>
                      <th aria-label="Action" />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPeople.map((m) => {
                      const meta = memberMetaOf(m.id, m.name);
                      const isSelf = m.id === actorId;
                      return (
                        <tr key={m.id} className="ws-table-row">
                          <td>
                            <div className="ws-cell-who">
                              <AgentesPersonAvatar
                                memberId={m.id}
                                name={m.name}
                                size="sm"
                                presence={meta.presence}
                              />
                              <div>
                                <strong>{m.name}</strong>
                                <small>{handleSlugForMember(m.id, m.name)}</small>
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="ws-role-pill">{m.title}</span>
                          </td>
                          <td>{meta.department}</td>
                          <td>
                            <span className="ws-scope-text">
                              {m.role === "owner" || m.role === "admin"
                                ? "All rooms + #hedera-treasury"
                                : m.role === "guest"
                                  ? "#lp-shared only"
                                  : "Team channels"}
                            </span>
                          </td>
                          <td className="ws-cell-right">
                            <button
                              type="button"
                              className="ws-btn ws-btn-ghost"
                              disabled={isSelf}
                              onClick={() => onSwitchPersona(m.id)}
                            >
                              {isSelf ? "Active" : "Act as"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="ws-team-block" aria-labelledby="team-agents-title">
            <div className="ws-block-head">
              <div>
                <h2 id="team-agents-title">
                  Agents <span>({workspace.agents.length} autonomous staff)</span>
                </h2>
                <p>Accountability owners, department backups, and monthly runtime budgets.</p>
              </div>
              <div className="ws-block-controls">
                <div className="ws-seg-group" role="group" aria-label="Filter agents">
                  {(
                    [
                      ["all", "All"],
                      ["mine", "Mine"],
                      ["working", "Working now"],
                      ["waiting", "Waiting for you"],
                      ["unowned", "No one responsible"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={cx("ws-seg-btn", agentFilter === key && "is-active")}
                      onClick={() => setAgentFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <label className="ws-group-select">
                  <span>Group by</span>
                  <select
                    value={groupBy}
                    onChange={(e) => setGroupBy(e.target.value as "department" | "owner")}
                  >
                    <option value="department">Department</option>
                    <option value="owner">Owner</option>
                  </select>
                </label>

                <label className="ws-inline-search">
                  <AgentesIcon name="search" size={14} />
                  <input
                    type="search"
                    value={agentSearch}
                    onChange={(e) => setAgentSearch(e.target.value)}
                    placeholder="Filter agents..."
                    aria-label="Filter AI agents"
                  />
                </label>
              </div>
            </div>

            {groupedAgents.length === 0 ? (
              <div className="ws-empty-stream">No agents match this filter yet.</div>
            ) : (
              groupedAgents.map(([groupName, groupItems]) => (
                <div key={groupName} className="ws-dept-table-group">
                  <div className="ws-dept-heading">
                    <span>{groupName}</span>
                    <small>{groupItems.length}</small>
                  </div>

                  <div className="ws-borderless-table-wrap">
                    <table className="ws-borderless-table">
                      <thead>
                        <tr>
                          <th>AGENT</th>
                          <th>RESPONSIBLE OWNER</th>
                          <th>MODEL</th>
                          <th>MONTH SPEND</th>
                          <th>STATUS</th>
                          <th aria-label="Actions" />
                        </tr>
                      </thead>
                      <tbody>
                        {groupItems.map((ag) => {
                          const meta = agentMetaOf(ag.handle);
                          const owner = memberById.get(meta.ownerId);
                          const isBusy = busyAgentHandle === ag.handle;
                          const pct = Math.min(
                            100,
                            Math.round((meta.monthSpendUsd / meta.monthlyBudgetUsd) * 100),
                          );
                          return (
                            <tr key={ag.id} className="ws-table-row ws-agent-table-row">
                              <td>
                                <div className="ws-cell-who">
                                  <AgentesAgentAvatar
                                    agentHandle={ag.handle}
                                    name={ag.name}
                                    size="sm"
                                    busy={isBusy}
                                    waiting={meta.waitingOnUser}
                                  />
                                  <div>
                                    <strong>
                                      {ag.name} ({ag.handle})
                                    </strong>
                                    <small>{ag.role}</small>
                                  </div>
                                </div>
                              </td>
                              <td>
                                <div className="ws-cell-owner">
                                  {owner && (
                                    <AgentesPersonAvatar
                                      memberId={owner.id}
                                      name={owner.name}
                                      size="xs"
                                    />
                                  )}
                                  <div>
                                    <strong>{meta.ownerName}</strong>
                                    <small>Backup: {meta.backupName}</small>
                                  </div>
                                </div>
                              </td>
                              <td>
                                <code className="ws-mono-pill">{ag.model}</code>
                              </td>
                              <td>
                                <div className="ws-budget-meter">
                                  <div className="ws-budget-track">
                                    <span style={{ width: `${pct}%` }} />
                                  </div>
                                  <small>
                                    ${meta.monthSpendUsd.toFixed(1)} / ${meta.monthlyBudgetUsd}
                                  </small>
                                </div>
                              </td>
                              <td>
                                <span
                                  className={cx(
                                    "ws-status-dot-label",
                                    isBusy
                                      ? "is-live"
                                      : meta.waitingOnUser
                                        ? "is-warn"
                                        : "is-idle",
                                  )}
                                >
                                  {isBusy
                                    ? "Working now"
                                    : meta.waitingOnUser
                                      ? "Waiting sign-off"
                                      : meta.statusText}
                                </span>
                              </td>
                              <td className="ws-cell-right">
                                <div className="ws-row-actions">
                                  <button
                                    type="button"
                                    className="ws-btn ws-btn-ghost"
                                    onClick={() => onOpenAgent(ag.handle)}
                                  >
                                    Profile
                                  </button>
                                  <button
                                    type="button"
                                    className="ws-btn ws-btn-primary"
                                    onClick={() => onAskInReleaseChannel(ag.handle)}
                                  >
                                    Ask in #uniswap-v4
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {tab === "chart" && (
        <section className="ws-org-chart" aria-label="Organization reporting tree">
          <div className="ws-chart-root">
            <div className="ws-chart-node is-root">
              <AgentesPersonAvatar memberId="usr_daniel" name="Daniel Lam" size="md" presence="online" />
              <div>
                <strong>Daniel Lam</strong>
                <span>Head of Dopa · Customer Zero</span>
              </div>
            </div>
          </div>

          <div className="ws-chart-branches">
            <div className="ws-chart-branch">
              <div className="ws-chart-node">
                <AgentesPersonAvatar memberId="usr_henry" name="Henry Nguyen" size="md" presence="online" />
                <div>
                  <strong>Henry Nguyen</strong>
                  <span>Software Engineer · Eng Lead</span>
                </div>
              </div>
              <div className="ws-chart-children">
                {["usr_harry", "usr_nikola", "usr_uy", "usr_ben", "usr_hulk", "usr_rowan", "usr_ikaris", "usr_toan"].map(
                  (id) => {
                    const m = memberById.get(id);
                    if (!m) return null;
                    return (
                      <div key={id} className="ws-chart-leaf">
                        <AgentesPersonAvatar memberId={m.id} name={m.name} size="sm" presence="online" />
                        <div>
                          <strong>{m.name}</strong>
                          <small>{m.title}</small>
                        </div>
                      </div>
                    );
                  },
                )}
                {workspace.agents
                  .filter((ag) => ag.handle === "@ada" || ag.handle === "@theo")
                  .map((ag) => (
                    <button
                      key={ag.id}
                      type="button"
                      className="ws-chart-leaf is-agent"
                      onClick={() => onOpenAgent(ag.handle)}
                    >
                      <AgentesAgentAvatar agentHandle={ag.handle} name={ag.name} size="sm" />
                      <div>
                        <strong>
                          {ag.name} ({ag.handle})
                        </strong>
                        <small>{ag.role}</small>
                      </div>
                    </button>
                  ))}
              </div>
            </div>

            <div className="ws-chart-branch">
              <div className="ws-chart-node">
                <AgentesPersonAvatar memberId="usr_tyr" name="Tyr" size="md" presence="online" />
                <div>
                  <strong>Tyr</strong>
                  <span>Marketing &amp; BD Lead</span>
                </div>
              </div>
              <div className="ws-chart-children">
                {workspace.agents
                  .filter((ag) => ag.handle === "@lia" || ag.handle === "@astra")
                  .map((ag) => (
                    <button
                      key={ag.id}
                      type="button"
                      className="ws-chart-leaf is-agent"
                      onClick={() => onOpenAgent(ag.handle)}
                    >
                      <AgentesAgentAvatar agentHandle={ag.handle} name={ag.name} size="sm" />
                      <div>
                        <strong>
                          {ag.name} ({ag.handle})
                        </strong>
                        <small>{ag.role}</small>
                      </div>
                    </button>
                  ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {tab === "map" && (
        <section className="ws-channel-map" aria-label="Channel staffing map">
          <div className="ws-map-grid">
            {workspace.channels.map((ch) => (
              <div key={ch.id} className="ws-map-column">
                <div className="ws-map-head">
                  <strong>{ch.name.startsWith("#") ? ch.name : `#${ch.name}`}</strong>
                  <span>{ch.visibility}</span>
                </div>
                <p>{ch.summary}</p>
                <div className="ws-map-agents">
                  {workspace.agents
                    .filter((ag) => {
                      if (ch.id === "ch_btc_x402") {
                        return ag.handle === "@theo" || ag.handle === "@astra" || ag.handle === "@lia";
                      }
                      if (ch.id === "ch_hedera_treasury") {
                        return ag.handle === "@astra" || ag.handle === "@ada" || ag.handle === "@lia";
                      }
                      if (ch.id === "ch_lp_shared") {
                        return ag.handle === "@theo" || ag.handle === "@lia";
                      }
                      return true;
                    })
                    .map((ag) => (
                      <button
                        key={ag.id}
                        type="button"
                        className="ws-map-chip"
                        onClick={() => onOpenAgent(ag.handle)}
                      >
                        <AgentesAgentAvatar agentHandle={ag.handle} name={ag.name} size="xs" />
                        <span>{ag.name}</span>
                      </button>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === "sectors" && (
        <section className="ws-sectors-grid" aria-label="Workspace departments">
          {DEPARTMENTS.map((dept) => {
            const lead = memberById.get(dept.leadId);
            const backup = memberById.get(dept.backupId);
            return (
              <div key={dept.id} className="ws-sector-card">
                <div className="ws-sector-head">
                  <h2>{dept.name}</h2>
                  <span className="ws-status-pill is-ok">Healthy coverage</span>
                </div>
                <p>{dept.summary}</p>
                <div className="ws-sector-leads">
                  {lead && (
                    <div className="ws-sector-person">
                      <AgentesPersonAvatar memberId={lead.id} name={lead.name} size="sm" presence="online" />
                      <div>
                        <small>Department Lead</small>
                        <strong>{lead.name}</strong>
                      </div>
                    </div>
                  )}
                  {backup && (
                    <div className="ws-sector-person">
                      <AgentesPersonAvatar memberId={backup.id} name={backup.name} size="sm" presence="online" />
                      <div>
                        <small>Backup Coverage</small>
                        <strong>{backup.name}</strong>
                      </div>
                    </div>
                  )}
                </div>
                <div className="ws-sector-agents">
                  {dept.agentHandles.map((handle) => (
                    <button
                      key={handle}
                      type="button"
                      className="ws-map-chip"
                      onClick={() => onOpenAgent(handle)}
                    >
                      <AgentesAgentAvatar agentHandle={handle} size="xs" />
                      <span>{agentMetaOf(handle).name}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {tab === "usage" && (
        <section className="ws-usage-panel" aria-label="Governance and usage telemetry">
          <div className="ws-usage-top">
            <div className="ws-usage-card">
              <h3>Verification &amp; Activity</h3>
              <p>Every message, task, and Hold-to-Approve sign-off is saved in your team activity log.</p>
              <div className="ws-usage-metrics">
                <div>
                  <span>Saved Actions</span>
                  <strong>{workspace.signedReceiptCount}</strong>
                </div>
                <div>
                  <span>Connected Computer</span>
                  <strong>{workspace.computeNode.hostname}</strong>
                </div>
                <div>
                  <span>Monthly Agent Cap</span>
                  <strong>$125.00</strong>
                </div>
              </div>
            </div>

            <div className="ws-usage-dial-card">
              <ErgoTelemetryDial telemetry={workspace.telemetry} />
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
