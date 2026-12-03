import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { cx } from "../../lib/agentes/cx";
import type {
  EvidencePackVerifyResponse,
  StaffOverviewResponse,
  TaskEvidencePack,
  TeamMember,
} from "../../types";
import { AgentesIcon } from "./AgentesIcon";

type StaffSubTab = "sessions" | "policy" | "role" | "proof";

export function AiStaffSection({
  actor,
  onNotify,
  onRefreshWorkspace,
  onToggleMobileDrawer,
}: {
  actor: TeamMember;
  onNotify: (message: string, tone?: "success" | "error") => void;
  onRefreshWorkspace: () => Promise<unknown>;
  onToggleMobileDrawer: () => void;
}) {
  const [subTab, setSubTab] = useState<StaffSubTab>("sessions");
  const [data, setData] = useState<StaffOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState("");
  const [newAgent, setNewAgent] = useState<"Claude Code" | "Codex">("Claude Code");
  const [newOrigin, setNewOrigin] = useState("dev_macbook_pro");
  const [newLocation, setNewLocation] = useState("auto");
  const [cloudConsentPrompt, setCloudConsentPrompt] = useState<string | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState("sess_handoff_live");

  const [warrantScopes, setWarrantScopes] = useState<Record<string, string>>({});
  const [newAllowedHost, setNewAllowedHost] = useState("");
  const [policyOutcomeNote, setPolicyOutcomeNote] = useState<string | null>(null);

  const [issueKey, setIssueKey] = useState("ISS-489");
  const [issueTitle, setIssueTitle] = useState("Preserve uncommitted WIP diff across cloud handoff");

  const [exportedPack, setExportedPack] = useState<TaskEvidencePack | null>(null);
  const [verifyReport, setVerifyReport] = useState<EvidencePackVerifyResponse | null>(null);

  const isGuest = actor.role === "guest";

  const loadOverview = useCallback(async () => {
    try {
      const res = await api.getStaffOverview();
      setData(res);
      if (res.sessions.length > 0) {
        setSelectedSessionId((prev) =>
          res.sessions.some((s) => s.id === prev) ? prev : res.sessions[0].id,
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load AI Staff state", "error");
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadOverview();
    const onResume = () => {
      if (document.visibilityState === "hidden") return;
      void loadOverview();
    };
    window.addEventListener("focus", onResume);
    window.addEventListener("online", onResume);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.removeEventListener("focus", onResume);
      window.removeEventListener("online", onResume);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [loadOverview]);

  if (loading && !data) {
    return (
      <div className="ws-page ws-staff-page" data-testid="ws-ai-staff-page">
        <p className="ws-muted-note">Loading 24/7 AI Staff runtime...</p>
      </div>
    );
  }

  if (!data) return null;

  const activeSession =
    data.sessions.find((s) => s.id === selectedSessionId) ?? data.sessions[0] ?? null;
  const pendingWarrants = data.warrants.filter((w) => w.status === "pending");

  const handleStartSession = async (confirmCloud = false) => {
    if (isGuest || !newTitle.trim()) return;
    setBusyKey("start-session");
    try {
      const res = await api.createStaffSession({
        title: newTitle.trim(),
        codingAgent: newAgent,
        originDevice: newOrigin,
        location: newLocation === "auto" ? undefined : newLocation,
        confirmCloud,
        actorId: actor.id,
      });
      if (res.requiresCloudConsent) {
        setCloudConsentPrompt(res.promptMessage ?? "Confirm before running in cloud sandbox.");
        return;
      }
      setCloudConsentPrompt(null);
      setNewTitle("");
      if (res.session) setSelectedSessionId(res.session.id);
      await Promise.all([loadOverview(), onRefreshWorkspace()]);
      onNotify(`Started ${newAgent} session on ${res.session?.location ?? "local"}`, "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not start session", "error");
    } finally {
      setBusyKey(null);
    }
  };

  const handleHandoff = async (
    sessionId: string,
    targetDeviceId: string,
    targetLocation?: string,
  ) => {
    if (isGuest) return;
    setBusyKey(`handoff-${targetDeviceId}`);
    try {
      const res = await api.handoffStaffSession(sessionId, {
        targetDeviceId,
        targetLocation,
        actorId: actor.id,
      });
      await Promise.all([loadOverview(), onRefreshWorkspace()]);
      onNotify(
        `Moved control to ${res.session.location} (step ${res.session.currentStepIndex}, zero secrets transferred)`,
        "success",
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Handoff failed", "error");
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleOffline = async (sessionId: string, online: boolean) => {
    if (isGuest) return;
    setBusyKey("offline-toggle");
    try {
      await api.setSessionConnection(sessionId, { online, actorId: actor.id });
      await Promise.all([loadOverview(), onRefreshWorkspace()]);
      onNotify(
        online
          ? "Reconnected to journal and resumed from paused step"
          : "Session paused safely while offline",
        "success",
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Connection update failed", "error");
    } finally {
      setBusyKey(null);
    }
  };

  const handlePolicyProbe = async (
    actionKey: string,
    toolName: string,
    target: string,
    isWrite: boolean,
  ) => {
    if (isGuest || !activeSession) return;
    setBusyKey(`probe-${actionKey}`);
    try {
      const res = await api.checkStaffPolicy({
        sessionId: activeSession.id,
        actionKey,
        toolName,
        target,
        isWrite,
        reason: `Requested ${toolName} on ${target}`,
        actorId: actor.id,
      });
      setPolicyOutcomeNote(`${res.decision}: ${res.message}`);
      await Promise.all([loadOverview(), onRefreshWorkspace()]);
      onNotify(res.message, res.allowed ? "success" : "error");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Policy check failed", "error");
    } finally {
      setBusyKey(null);
    }
  };

  const handleResolveWarrant = async (warrantId: string, decision: string) => {
    if (isGuest) return;
    setBusyKey(`war-${warrantId}-${decision}`);
    try {
      const scope = warrantScopes[warrantId] ?? "action";
      await api.resolveStaffWarrant(warrantId, { decision, scope, actorId: actor.id });
      await Promise.all([loadOverview(), onRefreshWorkspace()]);
      onNotify(`Warrant ${decision} (${scope})`, "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Warrant update failed", "error");
    } finally {
      setBusyKey(null);
    }
  };

  const handleExportAndVerifyPack = async (sessionId: string, tamper = false) => {
    setBusyKey(tamper ? "tamper-pack" : "export-pack");
    try {
      const pack = await api.exportEvidencePack(sessionId);
      const candidate: TaskEvidencePack = tamper
        ? { ...pack, taskOutcome: "forged_outcome" }
        : pack;
      setExportedPack(candidate);
      const report = await api.verifyEvidencePack(candidate);
      setVerifyReport(report);
      onNotify(
        report.valid
          ? "Evidence pack verified offline with organization public key"
          : "Tampered evidence pack caught by offline verifier",
        "success",
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Evidence pack check failed", "error");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="ws-page ws-staff-page" data-testid="ws-ai-staff-page">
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
            <h1>24/7 AI Staff &amp; Session Handoff</h1>
            <p>
              Run Claude Code or Codex locally, on your always-on Mac mini, or in a cloud sandbox with standing Pass limits and signed evidence packs.
            </p>
          </div>
        </div>

        <div className="ws-seg-group" role="tablist" aria-label="AI Staff views">
          {(
            [
              ["sessions", `Sessions (${data.sessions.length})`],
              ["policy", `Pass & Warrants (${pendingWarrants.length})`],
              ["role", `Issue to PR (${data.builtInRole.runs.length})`],
              ["proof", "Evidence & Plan"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              className={cx("ws-seg-btn", subTab === id && "is-active")}
              onClick={() => setSubTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {subTab === "sessions" && (
        <div className="ws-staff-stack">
          <form
            className="ws-staff-launch-bar"
            onSubmit={(e) => {
              e.preventDefault();
              void handleStartSession(false);
            }}
          >
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Delegate coding work (for example: Fix OAuth token refresh on mobile handoff)..."
              aria-label="New AI Staff session task"
              disabled={isGuest}
            />
            <select
              value={newAgent}
              onChange={(e) => setNewAgent(e.target.value as "Claude Code" | "Codex")}
              aria-label="Coding agent"
              disabled={isGuest}
            >
              <option value="Claude Code">Claude Code</option>
              <option value="Codex">Codex</option>
            </select>
            <select
              value={newOrigin}
              onChange={(e) => setNewOrigin(e.target.value)}
              aria-label="Starting device"
              disabled={isGuest}
            >
              <option value="dev_macbook_pro">From MacBook Pro</option>
              <option value="dev_iphone">From iPhone</option>
              <option value="dev_android">From Android</option>
            </select>
            <select
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
              aria-label="Execution target"
              disabled={isGuest}
            >
              <option value="auto">Default location (Local / Always-on Mac)</option>
              <option value="laptop">This Mac (Seatbelt sandbox)</option>
              <option value="always_on_mac">Always-on Mac mini</option>
              <option value="cloud">Cloud Sandbox (1 vCPU, 2 GiB)</option>
            </select>
            <button
              type="submit"
              className="ws-btn ws-btn-primary"
              disabled={isGuest || !newTitle.trim() || busyKey === "start-session"}
            >
              <span>{busyKey === "start-session" ? "Starting..." : "Start Session"}</span>
            </button>
          </form>

          {cloudConsentPrompt && (
            <div className="ws-staff-consent-banner" role="alert" data-testid="cloud-consent-banner">
              <span>{cloudConsentPrompt}</span>
              <div className="ws-staff-row-actions">
                <button
                  type="button"
                  className="ws-btn ws-btn-primary ws-btn-xs"
                  onClick={() => void handleStartSession(true)}
                >
                  Use Cloud Sandbox
                </button>
                <button
                  type="button"
                  className="ws-btn ws-btn-ghost ws-btn-xs"
                  onClick={() => setCloudConsentPrompt(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="ws-staff-split">
            <section className="ws-staff-list" aria-label="Active and finished sessions">
              {data.sessions.map((sess) => (
                <button
                  key={sess.id}
                  type="button"
                  className={cx(
                    "ws-staff-session-card",
                    activeSession?.id === sess.id && "is-selected",
                  )}
                  onClick={() => setSelectedSessionId(sess.id)}
                >
                  <div className="ws-staff-card-head">
                    <strong>{sess.title}</strong>
                    <span
                      className={cx(
                        "ws-status-pill",
                        sess.status === "done" || sess.status === "running" ? "is-ok" : "is-warn",
                      )}
                    >
                      {sess.status.replace(/_/g, " ")}
                    </span>
                  </div>
                  <small>
                    {sess.codingAgent} · {sess.location.replace(/_/g, " ")} · Step {sess.currentStepIndex}/{sess.journalSteps.length}
                  </small>
                  <p>{sess.statusReason}</p>
                </button>
              ))}
            </section>

            {activeSession && (
              <section className="ws-staff-detail" data-testid="staff-session-detail">
                <div className="ws-staff-card-head">
                  <div>
                    <h2>{activeSession.title}</h2>
                    <small>
                      Controlling device: <code>{activeSession.controllingDeviceId}</code> · Watching:{" "}
                      {activeSession.watchingDeviceIds.length} devices · Handoffs: {activeSession.handoffCount}
                    </small>
                  </div>
                  <div className="ws-staff-row-actions">
                    <span
                      className={cx(
                        "ws-status-pill",
                        activeSession.status === "done" || activeSession.status === "running"
                          ? "is-ok"
                          : "is-warn",
                      )}
                    >
                      {activeSession.status.replace(/_/g, " ")}
                    </span>
                    <button
                      type="button"
                      className="ws-btn ws-btn-ghost ws-btn-xs"
                      disabled={isGuest || busyKey !== null}
                      onClick={() =>
                        void handleToggleOffline(
                          activeSession.id,
                          activeSession.status === "paused_offline",
                        )
                      }
                    >
                      {activeSession.status === "paused_offline"
                        ? "Reconnect & Resume"
                        : "Simulate Offline Pause"}
                    </button>
                  </div>
                </div>

                <div className="ws-staff-handoff-strip">
                  <span className="ws-staff-label">Move or take over control:</span>
                  <div className="ws-staff-row-actions">
                    <button
                      type="button"
                      className="ws-btn ws-btn-ghost ws-btn-xs"
                      disabled={isGuest || busyKey !== null || activeSession.location === "laptop"}
                      onClick={() =>
                        void handleHandoff(activeSession.id, "dev_macbook_pro", "laptop")
                      }
                    >
                      Move to Laptop
                    </button>
                    <button
                      type="button"
                      className="ws-btn ws-btn-ghost ws-btn-xs"
                      disabled={isGuest || busyKey !== null || activeSession.location === "always_on_mac"}
                      onClick={() =>
                        void handleHandoff(activeSession.id, "dev_mac_mini", "always_on_mac")
                      }
                    >
                      Move to Always-on Mac
                    </button>
                    <button
                      type="button"
                      className="ws-btn ws-btn-ghost ws-btn-xs"
                      disabled={isGuest || busyKey !== null || activeSession.location === "cloud"}
                      onClick={() =>
                        void handleHandoff(activeSession.id, "dev_cloud_sandbox", "cloud")
                      }
                    >
                      Move to Cloud Sandbox
                    </button>
                    <button
                      type="button"
                      className="ws-btn ws-btn-ghost ws-btn-xs"
                      disabled={isGuest || busyKey !== null || activeSession.controllingDeviceId === "dev_iphone"}
                      onClick={() => void handleHandoff(activeSession.id, "dev_iphone")}
                    >
                      Take Over on iPhone
                    </button>
                  </div>
                </div>

                <div className="ws-staff-meta-grid">
                  <div className="ws-staff-kv">
                    <small>WIP Git Branch</small>
                    <code>{activeSession.wipBranch}</code>
                  </div>
                  <div className="ws-staff-kv">
                    <small>Secrets Store (Never Transferred)</small>
                    <strong>{activeSession.secretsSource}</strong>
                  </div>
                  <div className="ws-staff-kv">
                    <small>Journal Encryption</small>
                    <code>{activeSession.encryptedEnvelope.cipher} · Blind on server</code>
                  </div>
                </div>

                <div className="ws-staff-journal">
                  <h3>Durable Step Journal</h3>
                  {activeSession.journalSteps.map((st) => (
                    <div key={st.index} className="ws-staff-step-row">
                      <span className={cx("ws-status-pill", st.completed ? "is-ok" : "is-warn")}>
                        {st.completed ? "Done" : "Next"}
                      </span>
                      <span>
                        {st.index + 1}. {st.label}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="ws-staff-terminal">
                  <small>Carried Terminal History &amp; Uncommitted Files</small>
                  {activeSession.terminalHistory.map((line, idx) => (
                    <code key={`${activeSession.id}-term-${idx}`}>{line}</code>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {subTab === "policy" && (
        <div className="ws-staff-stack">
          <div className="ws-staff-policy-bar">
            <div>
              <strong>Policy Plugin: {data.plugins.activePolicyPlugin}</strong>
              <p>
                {data.plugins.policyReachable
                  ? "Online: every action checks Pass limits before running."
                  : "Unreachable: read-only actions continue while all write actions wait."}
              </p>
            </div>
            <div className="ws-staff-row-actions">
              <button
                type="button"
                className="ws-btn ws-btn-ghost ws-btn-xs"
                disabled={isGuest}
                onClick={async () => {
                  await api.updateStaffPlugins({
                    policyReachable: !data.plugins.policyReachable,
                    actorId: actor.id,
                  });
                  await loadOverview();
                }}
              >
                {data.plugins.policyReachable
                  ? "Simulate Policy Unreachable"
                  : "Restore Policy Plugin"}
              </button>
              <button
                type="button"
                className="ws-btn ws-btn-ghost ws-btn-xs"
                disabled={isGuest}
                onClick={() =>
                  void handlePolicyProbe(
                    "tool:read_file",
                    "read_file",
                    "/workspace/ergo-labs/README.md",
                    false,
                  )
                }
              >
                Test Read Action
              </button>
              <button
                type="button"
                className="ws-btn ws-btn-ghost ws-btn-xs"
                disabled={isGuest}
                onClick={() =>
                  void handlePolicyProbe(
                    "git:merge_pr",
                    "github_merge_pr",
                    "Pull Request #428",
                    true,
                  )
                }
              >
                Test Merge PR (Warrant)
              </button>
            </div>
          </div>

          {policyOutcomeNote && (
            <div className="ws-staff-note" data-testid="policy-probe-outcome">
              {policyOutcomeNote}
            </div>
          )}

          <div className="ws-staff-split">
            <section className="ws-staff-detail" data-testid="agent-pass-card">
              <h2>Standing Agent Pass</h2>
              <div className="ws-staff-meta-grid">
                <div className="ws-staff-kv">
                  <small>Task Budget</small>
                  <strong>
                    ${data.pass.budgetUsedUsd.toFixed(2)} / ${data.pass.budgetLimitUsd.toFixed(2)}
                  </strong>
                </div>
                <div className="ws-staff-kv">
                  <small>Workspace Boundary</small>
                  <code>{data.pass.allowedPaths.join(", ")}</code>
                </div>
                <div className="ws-staff-kv">
                  <small>Pass Expiry</small>
                  <code>{data.pass.expiresAt.slice(0, 10)}</code>
                </div>
              </div>

              <div>
                <small className="ws-staff-label">Allowed Tools &amp; Commands</small>
                <div className="ws-agent-skills">
                  {data.pass.allowedTools.map((t) => (
                    <code key={t} className="ws-mono-pill">
                      {t}
                    </code>
                  ))}
                </div>
              </div>

              <div>
                <small className="ws-staff-label">Network Allowlist</small>
                <div className="ws-agent-skills">
                  {data.pass.networkAllowlist.map((host) => (
                    <span key={host} className="ws-mono-pill ws-staff-chip">
                      <code>{host}</code>
                      {!isGuest && (
                        <button
                          type="button"
                          aria-label={`Remove ${host} from allowlist`}
                          onClick={async () => {
                            await api.updateStaffPass({
                              removeNetworkHost: host,
                              actorId: actor.id,
                            });
                            await loadOverview();
                          }}
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <form
                  className="ws-staff-inline-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newAllowedHost.trim() || isGuest) return;
                    await api.updateStaffPass({
                      addNetworkHost: newAllowedHost.trim(),
                      actorId: actor.id,
                    });
                    setNewAllowedHost("");
                    await loadOverview();
                  }}
                >
                  <input
                    type="text"
                    value={newAllowedHost}
                    onChange={(e) => setNewAllowedHost(e.target.value)}
                    placeholder="Add allowlisted domain (for example: docs.rs)..."
                    aria-label="Add network allowlist domain"
                    disabled={isGuest}
                  />
                  <button
                    type="submit"
                    className="ws-btn ws-btn-ghost ws-btn-xs"
                    disabled={isGuest || !newAllowedHost.trim()}
                  >
                    Add Host
                  </button>
                </form>
              </div>

              <div>
                <small className="ws-staff-label">Permissions Added by "Always" Warrants</small>
                {data.pass.alwaysWarrantGrants.length === 0 ? (
                  <p className="ws-muted-note">No standing Warrant additions active.</p>
                ) : (
                  data.pass.alwaysWarrantGrants.map((g) => (
                    <div key={g.id} className="ws-staff-grant-row">
                      <div>
                        <strong>{g.label}</strong>
                        <small>Added by {g.addedBy}</small>
                      </div>
                      <button
                        type="button"
                        className="ws-btn ws-btn-ghost ws-btn-xs"
                        disabled={isGuest}
                        onClick={async () => {
                          await api.updateStaffPass({
                            removeAlwaysGrantId: g.id,
                            actorId: actor.id,
                          });
                          await loadOverview();
                          onNotify("Removed permission from Pass; next attempt will require a Warrant", "success");
                        }}
                      >
                        Revoke
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="ws-staff-detail" data-testid="warrant-queue-card">
              <h2>Warrant Requests ({data.warrants.length})</h2>
              {data.warrants.map((war) => (
                <article key={war.id} className="ws-zen-card">
                  <div className="ws-zen-card-top">
                    <strong>{war.title}</strong>
                    <span
                      className={cx(
                        "ws-status-pill",
                        war.status === "pending" ? "is-warn" : "is-ok",
                      )}
                    >
                      {war.status}
                    </span>
                  </div>
                  <p>{war.reason}</p>
                  <small>
                    Notified on Desktop &amp; Mobile · Scope: <code>{war.scope}</code>
                  </small>
                  {war.status === "pending" && (
                    <div className="ws-staff-row-actions">
                      <select
                        value={warrantScopes[war.id] ?? "action"}
                        onChange={(e) =>
                          setWarrantScopes((prev) => ({ ...prev, [war.id]: e.target.value }))
                        }
                        aria-label={`Approval scope for ${war.id}`}
                        disabled={isGuest}
                      >
                        <option value="action">This action only (default)</option>
                        <option value="session">This session</option>
                        <option value="always">Always (add to Pass)</option>
                      </select>
                      <button
                        type="button"
                        className="ws-btn ws-btn-primary ws-btn-xs"
                        disabled={isGuest || busyKey !== null}
                        onClick={() => void handleResolveWarrant(war.id, "approved")}
                      >
                        Approve Warrant
                      </button>
                      <button
                        type="button"
                        className="ws-btn ws-btn-ghost ws-btn-xs"
                        disabled={isGuest || busyKey !== null}
                        onClick={() => void handleResolveWarrant(war.id, "denied")}
                      >
                        Deny
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </section>
          </div>
        </div>
      )}

      {subTab === "role" && (
        <div className="ws-staff-stack">
          <section className="ws-staff-detail">
            <div className="ws-staff-card-head">
              <div>
                <h2>Built-In Role: Linear Issue to GitHub Draft Pull Request</h2>
                <small>
                  Tracker plugin: <code>{data.plugins.activeTrackerPlugin}</code> · Git host plugin:{" "}
                  <code>{data.plugins.activeGitHostPlugin}</code> · Always-on Mac preselected when connected
                </small>
              </div>
              <div className="ws-seg-group" role="group" aria-label="Built-in role target">
                {(
                  [
                    ["always_on_mac", "Always-on Mac mini"],
                    ["cloud", "Cloud Sandbox"],
                  ] as const
                ).map(([loc, label]) => (
                  <button
                    key={loc}
                    type="button"
                    className={cx(
                      "ws-seg-btn",
                      data.builtInRole.preferredLocation === loc && "is-active",
                    )}
                    disabled={isGuest}
                    onClick={async () => {
                      await api.configureStaffRole({
                        preferredLocation: loc,
                        actorId: actor.id,
                      });
                      await loadOverview();
                      onNotify(`Built-in role tasks now run on ${label}`, "success");
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <form
              className="ws-staff-launch-bar"
              onSubmit={async (e) => {
                e.preventDefault();
                if (isGuest || !issueKey.trim() || !issueTitle.trim()) return;
                setBusyKey("assign-issue");
                try {
                  const res = await api.assignStaffIssue({
                    issueId: issueKey.trim(),
                    title: issueTitle.trim(),
                    actorId: actor.id,
                  });
                  await Promise.all([loadOverview(), onRefreshWorkspace()]);
                  onNotify(`Opened Draft PR #${res.run.draftPr.number} for ${res.run.issueId}`, "success");
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : "Issue run failed", "error");
                } finally {
                  setBusyKey(null);
                }
              }}
            >
              <input
                type="text"
                value={issueKey}
                onChange={(e) => setIssueKey(e.target.value)}
                placeholder="Linear issue key"
                aria-label="Linear issue key"
                style={{ maxWidth: 140 }}
                disabled={isGuest}
              />
              <input
                type="text"
                value={issueTitle}
                onChange={(e) => setIssueTitle(e.target.value)}
                placeholder="Issue summary..."
                aria-label="Linear issue summary"
                disabled={isGuest}
              />
              <button
                type="submit"
                className="ws-btn ws-btn-primary"
                disabled={isGuest || busyKey === "assign-issue"}
              >
                <span>{busyKey === "assign-issue" ? "Opening Draft PR..." : "Assign Issue to AI Staff"}</span>
              </button>
            </form>

            <div className="ws-staff-runs-list">
              {data.builtInRole.runs.map((run) => (
                <article key={`${run.issueId}-${run.sessionId}`} className="ws-zen-card">
                  <div className="ws-zen-card-top">
                    <strong>
                      {run.issueId} · {run.title}
                    </strong>
                    <span className="ws-status-pill is-ok">Draft PR #{run.draftPr.number}</span>
                  </div>
                  <p>{run.draftPr.whatChanged}</p>
                  <small>
                    Branch: <code>{run.branchName}</code> · Ran on:{" "}
                    <code>{run.location.replace(/_/g, " ")}</code> · Linear: {run.linearStatus}
                  </small>
                  <div className="ws-agent-skills">
                    {run.draftPr.tests.map((t) => (
                      <code key={t.suite} className="ws-mono-pill">
                        {t.suite}: {t.passed}/{t.total} {t.status}
                      </code>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === "proof" && (
        <div className="ws-staff-split">
          <section className="ws-staff-detail" data-testid="evidence-pack-card">
            <h2>Offline-Verifiable Evidence Pack</h2>
            <p className="ws-muted-note">
              Every finished task exports a hash-chained, secret-free audit log signed with your organization public key ({data.orgKeyFingerprint}).
            </p>
            {activeSession && (
              <div className="ws-staff-row-actions">
                <button
                  type="button"
                  className="ws-btn ws-btn-primary ws-btn-xs"
                  disabled={busyKey !== null}
                  onClick={() => void handleExportAndVerifyPack(activeSession.id, false)}
                >
                  Export &amp; Verify Offline
                </button>
                <button
                  type="button"
                  className="ws-btn ws-btn-ghost ws-btn-xs"
                  disabled={busyKey !== null}
                  onClick={() => void handleExportAndVerifyPack(activeSession.id, true)}
                >
                  Simulate Tampered Pack
                </button>
              </div>
            )}

            {verifyReport && (
              <div
                className={cx("ws-staff-note", !verifyReport.valid && "is-danger")}
                data-testid="evidence-verify-result"
              >
                <strong>{verifyReport.valid ? "Verified Offline" : "Tamper Detected"}</strong>:{" "}
                {verifyReport.reason}
              </div>
            )}

            {exportedPack && (
              <div className="ws-staff-meta-grid">
                <div className="ws-staff-kv">
                  <small>Pack Format</small>
                  <code>{exportedPack.format}</code>
                </div>
                <div className="ws-staff-kv">
                  <small>Secrets Included</small>
                  <strong>{exportedPack.secretsIncluded ? "Yes" : "None (Scrubbed)"}</strong>
                </div>
                <div className="ws-staff-kv">
                  <small>Audit Entries</small>
                  <strong>{exportedPack.auditEntries.length} signed records</strong>
                </div>
              </div>
            )}
          </section>

          <section className="ws-staff-detail" data-testid="plan-usage-card">
            <h2>Sandbox Plan &amp; Cloud Model Access</h2>
            <div className="ws-staff-meta-grid">
              <div className="ws-staff-kv">
                <small>Active Plan</small>
                <strong>{data.plan.activePlan}</strong>
              </div>
              <div className="ws-staff-kv">
                <small>Cloud Hours Used / Remaining</small>
                <strong>
                  {data.plan.cloudHoursUsed.toFixed(1)}h used · {data.plan.cloudHoursRemaining.toFixed(1)}h left
                </strong>
              </div>
              <div className="ws-staff-kv">
                <small>Own Machines</small>
                <strong>{data.plan.ownMachineSessions}</strong>
              </div>
            </div>

            <div>
              <small className="ws-staff-label">
                Cloud Model Routing (Consumer subscriptions blocked in cloud)
              </small>
              <div className="ws-seg-group" role="group" aria-label="Cloud model access">
                {(
                  [
                    ["zroute", "Zroute Credit"],
                    ["byok_api_key", "Own API Key"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    className={cx(
                      "ws-seg-btn",
                      data.plan.cloudModelAccess === mode && "is-active",
                    )}
                    disabled={isGuest}
                    onClick={async () => {
                      await api.updateStaffPlugins({
                        cloudModelAccess: mode,
                        actorId: actor.id,
                      });
                      await loadOverview();
                      onNotify(`Cloud sessions set to ${label}`, "success");
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="ws-staff-runs-list">
              {data.plan.tiers.map((tier) => (
                <div key={tier.id} className="ws-staff-grant-row">
                  <div>
                    <strong>
                      {tier.name} · {tier.priceLabel}
                    </strong>
                    <small>{tier.includedSummary}</small>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
