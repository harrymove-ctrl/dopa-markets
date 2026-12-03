import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { cx } from "../../lib/agentes/cx";
import { memberMetaOf } from "../../lib/agentes/roster";
import type {
  DecisionItem,
  LedgerInspectResponse,
  WorkspaceResponse,
} from "../../types";
import { AgentesPersonAvatar } from "./AgentesAvatar";
import { AgentesIcon } from "./AgentesIcon";

type ZenTab = "decisions" | "ledger" | "personas";

export function ZenControlModal({
  open,
  workspace,
  actorId,
  onClose,
  onSwitchPersona,
  onNotify,
  onRefreshWorkspace,
}: {
  open: boolean;
  workspace: WorkspaceResponse;
  actorId: string;
  onClose: () => void;
  onSwitchPersona: (memberId: string) => void;
  onNotify: (message: string, tone?: "success" | "error") => void;
  onRefreshWorkspace: () => Promise<WorkspaceResponse | null>;
}) {
  const [tab, setTab] = useState<ZenTab>("decisions");
  const [decisions, setDecisions] = useState<DecisionItem[]>([]);
  const [ledger, setLedger] = useState<LedgerInspectResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyDecisionId, setBusyDecisionId] = useState<string | null>(null);
  const [tamperError, setTamperError] = useState<string | null>(null);
  const [noteEdits, setNoteEdits] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [decData, verifyData] = await Promise.all([api.getDecisions(), api.verifyLedger()]);
      setDecisions(decData.decisions);
      setLedger(verifyData);
      setTamperError(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to load architecture state", "error");
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (open) void loadData();
  }, [open, loadData]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const personaList = workspace.teamMembers.filter((m) =>
    ["usr_harry", "usr_henry", "usr_daniel", "usr_tyr", "usr_guest"].includes(m.id),
  );

  const isGuestActor =
    actorId === "usr_guest" ||
    workspace.teamMembers.some((member) => member.id === actorId && member.role === "guest");

  const handleSaveDecision = async (dec: DecisionItem) => {
    if (busyDecisionId || isGuestActor) return;
    setBusyDecisionId(dec.id);
    try {
      const nextStatus = dec.status === "locked" ? "needs_revision" : "locked";
      const updated = await api.updateDecision(dec.id, {
        status: nextStatus,
        ownerNote: noteEdits[dec.id] ?? dec.ownerNote,
        reviewerId: actorId,
      });
      setDecisions((prev) =>
        prev.map((item) => (item.id === dec.id ? updated.decision : item)),
      );
      await Promise.all([loadData(), onRefreshWorkspace()]);
      onNotify(`Rule ${dec.id.replace(/^D/i, "")} saved`, "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not save rule", "error");
    } finally {
      setBusyDecisionId(null);
    }
  };

  const handleSimulateTamper = async () => {
    try {
      const firstId = ledger?.receipts[0]?.id;
      const res = await api.simulateTamper({ receiptId: firstId, mode: "payload" });
      if (!res.tamperedReport.valid) {
        const failure = res.tamperedReport.failures[0];
        setTamperError(
          failure ? `${failure.receiptId} (${failure.field}): ${failure.reason}` : res.explanation,
        );
        onNotify("Tamper check worked: fake edit blocked", "success");
      }
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Tamper test failed", "error");
    }
  };

  const handleExportBundle = async () => {
    try {
      const bundle = await api.exportBundle();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "commandoss-ergo-zen.ergo-bundle.json";
      a.click();
      URL.revokeObjectURL(url);
      onNotify(`Downloaded .ergo-bundle (${bundle.receiptCount} signed records)`, "success");
      await onRefreshWorkspace();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Bundle export failed", "error");
    }
  };

  return (
    <div
      className="ws-zen-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Safety, Approvals & Export"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ws-zen-modal">
        <div className="ws-zen-head">
          <div>
            <h2>Safety, Approvals &amp; Export</h2>
            <p>Team safety rules, verified activity log, and portable workspace export.</p>
          </div>
          <button
            type="button"
            className="ws-icon-btn"
            onClick={onClose}
            aria-label="Close safety and export window"
          >
            <AgentesIcon name="close" size={16} />
          </button>
        </div>

        <div className="ws-zen-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "decisions"}
            className={cx("ws-seg-tab", tab === "decisions" && "is-active")}
            onClick={() => setTab("decisions")}
          >
            Safety Rules ({decisions.length || 9})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "ledger"}
            className={cx("ws-seg-tab", tab === "ledger" && "is-active")}
            onClick={() => setTab("ledger")}
          >
            Activity Log ({workspace.signedReceiptCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "personas"}
            className={cx("ws-seg-tab", tab === "personas" && "is-active")}
            onClick={() => setTab("personas")}
          >
            Personas &amp; Export
          </button>
        </div>

        <div className="ws-zen-body">
          {tab === "decisions" && (
            <div className="ws-zen-decisions">
              {isGuestActor && (
                <p className="ws-muted-note">
                  External partner persona has view-only access. Switch to Daniel Lam or
                  Harry Phan to update safety rules.
                </p>
              )}
              {loading && decisions.length === 0 ? (
                <p className="ws-muted-note">Loading team safety rules...</p>
              ) : (
                decisions.map((dec) => {
                  const isBusy = busyDecisionId === dec.id;
                  const ruleLabel = `Rule ${dec.id.replace(/^D/i, "")}`;
                  return (
                    <div key={dec.id} className="ws-zen-card">
                      <div className="ws-zen-card-top">
                        <strong>
                          {ruleLabel} · {dec.title}
                        </strong>
                        <span
                          className={cx(
                            "ws-status-pill",
                            dec.status === "locked" ? "is-ok" : "is-warn",
                          )}
                        >
                          {dec.status === "locked" ? "Active" : "Needs review"}
                        </span>
                      </div>
                      <p>{dec.proposal}</p>
                      <div className="ws-zen-card-actions">
                        <input
                          type="text"
                          aria-label={`Owner note for ${ruleLabel}`}
                          disabled={isGuestActor || isBusy}
                          value={noteEdits[dec.id] ?? dec.ownerNote}
                          onChange={(e) =>
                            setNoteEdits((prev) => ({ ...prev, [dec.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="ws-btn ws-btn-ghost"
                          disabled={isGuestActor || Boolean(busyDecisionId)}
                          title={
                            isGuestActor
                              ? "External partner persona cannot change team rules"
                              : undefined
                          }
                          onClick={() => void handleSaveDecision(dec)}
                        >
                          {isBusy
                            ? "Saving..."
                            : dec.status === "locked"
                              ? "Request Edit"
                              : "Lock Rule"}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === "ledger" && (
            <div className="ws-zen-ledger">
              <div className="ws-zen-summary-bar">
                <div>
                  <strong>
                    {ledger?.report.valid
                      ? "All activity records verified"
                      : "Activity check complete"}
                  </strong>
                  <p>
                    {ledger?.report.verifiedReceipts ?? workspace.signedReceiptCount} verified
                    actions recorded
                  </p>
                </div>
                <div className="ws-zen-btn-row">
                  <button
                    type="button"
                    className="ws-btn ws-btn-ghost"
                    onClick={() => void loadData()}
                  >
                    Re-check Log
                  </button>
                  <button
                    type="button"
                    className="ws-btn ws-btn-danger"
                    onClick={() => void handleSimulateTamper()}
                  >
                    Test Tamper Check
                  </button>
                </div>
              </div>

              {tamperError && (
                <div className="ws-tamper-alert">
                  <strong>Tamper Check Caught:</strong> {tamperError}
                </div>
              )}

              <div className="ws-zen-receipts">
                {(ledger?.receipts ?? []).slice(0, 8).map((rc) => (
                  <div key={rc.id} className="ws-zen-receipt-row">
                    <div>
                      <strong>{rc.envelope.summary}</strong>
                      <span>
                        {rc.envelope.actorName} · {rc.envelope.actionType}
                      </span>
                    </div>
                    <code>{rc.id}</code>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "personas" && (
            <div className="ws-zen-personas">
              <div className="ws-zen-summary-bar">
                <div>
                  <strong>Open Workspace Export (.ergo-bundle)</strong>
                  <p>Export all rooms, team roles, and action history as a portable file.</p>
                </div>
                <button
                  type="button"
                  className="ws-btn ws-btn-primary"
                  onClick={() => void handleExportBundle()}
                >
                  <AgentesIcon name="download" size={15} />
                  <span>Export .ergo-bundle</span>
                </button>
              </div>

              <div className="ws-zen-persona-grid">
                {personaList.map((m) => {
                  const meta = memberMetaOf(m.id, m.name);
                  const current = m.id === actorId;
                  return (
                    <div
                      key={m.id}
                      className={cx("ws-zen-persona-card", current && "is-current")}
                    >
                      <AgentesPersonAvatar
                        memberId={m.id}
                        name={m.name}
                        size="md"
                        presence={meta.presence}
                      />
                      <div className="ws-zen-persona-info">
                        <strong>{m.name}</strong>
                        <span>
                          {m.title} · {m.role}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="ws-btn ws-btn-ghost"
                        disabled={current}
                        onClick={() => onSwitchPersona(m.id)}
                      >
                        {current ? "Active" : "Switch"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
