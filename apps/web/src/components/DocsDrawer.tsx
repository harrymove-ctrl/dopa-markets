import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type {
  DocsDecisionsResponse,
  DocsEpicsResponse,
  DocsUpdatesResponse,
  ErgoBundleExport,
  LedgerInspectResponse,
  TamperCheckResponse,
  TeamMember,
} from '../types';

export type DrawerTab = 'epics' | 'decisions' | 'proof' | 'team' | 'updates';

interface Props {
  open: boolean;
  initialTab?: DrawerTab;
  teamMembers?: TeamMember[];
  onClose: () => void;
  onLedgerChanged?: () => void;
}

export function DocsDrawer({
  open,
  initialTab = 'epics',
  teamMembers = [],
  onClose,
  onLedgerChanged,
}: Props) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previewBtnRef = useRef<HTMLButtonElement>(null);
  const backToLedgerBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const backdropMouseDownRef = useRef(false);
  const [tab, setTab] = useState<DrawerTab>(initialTab);
  const [epicsData, setEpicsData] = useState<DocsEpicsResponse | null>(null);
  const [decisionsData, setDecisionsData] = useState<DocsDecisionsResponse | null>(null);
  const [updatesData, setUpdatesData] = useState<DocsUpdatesResponse | null>(null);
  const [ledgerData, setLedgerData] = useState<LedgerInspectResponse | null>(null);
  const [tamperResult, setTamperResult] = useState<TamperCheckResponse | null>(null);
  const [bundlePreview, setBundlePreview] = useState<ErgoBundleExport | null>(null);
  const [epicQuery, setEpicQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setErrorMsg(null);

    void Promise.all([
      api.getEpics(),
      api.getDecisions(),
      api.getUpdates(),
      api.verifyLedger(),
    ])
      .then(([epics, decisions, updates, ledger]) => {
        if (cancelled) return;
        setEpicsData(epics);
        setDecisionsData(decisions);
        setUpdatesData(updates);
        setLedgerData(ledger);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load Docs & PRDs');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      window.requestAnimationFrame(() => closeBtnRef.current?.focus());
    } else {
      setBundlePreview(null);
      if (previousFocusRef.current) {
        const target = previousFocusRef.current;
        previousFocusRef.current = null;
        if (target.isConnected) target.focus();
      }
    }
  }, [open]);

  function closeBundlePreview() {
    setBundlePreview(null);
    window.requestAnimationFrame(() => previewBtnRef.current?.focus());
  }

  function selectTab(nextTab: DrawerTab) {
    if (nextTab !== 'proof') {
      setBundlePreview(null);
    }
    setTab(nextTab);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (tab === 'proof' && bundlePreview) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        closeBundlePreview();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, tab, bundlePreview, onClose]);

  if (!open) return null;

  async function toggleDecision(id: string, nextStatus: string) {
    setBusyId(id);
    setErrorMsg(null);
    try {
      const updated = await api.updateDecision(id, {
        status: nextStatus,
        ownerNote:
          nextStatus === 'locked'
            ? 'Signed off inside Docs & PRDs drawer'
            : 'Marked for revision in scorecard',
      });
      setDecisionsData((prev) =>
        prev
          ? {
              ...prev,
              lockedCount: updated.lockedCount,
              decisions: prev.decisions.map((item) =>
                item.id === id ? updated.decision : item,
              ),
            }
          : prev,
      );
      const [freshDecisions, freshLedger] = await Promise.all([
        api.getDecisions(),
        api.verifyLedger(),
      ]);
      setDecisionsData(freshDecisions);
      setLedgerData(freshLedger);
      onLedgerChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed updating decision');
    } finally {
      setBusyId(null);
    }
  }

  async function runTamperTest() {
    setBusyId('tamper');
    setErrorMsg(null);
    try {
      const receiptId = ledgerData?.receipts[0]?.id;
      const res = await api.simulateTamper({ receiptId, mode: 'signature' });
      setTamperResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Tamper simulation failed');
    } finally {
      setBusyId(null);
    }
  }

  async function loadBundle() {
    setBusyId('bundle');
    setErrorMsg(null);
    try {
      const b = await api.exportBundle();
      setBundlePreview(b);
      window.requestAnimationFrame(() => backToLedgerBtnRef.current?.focus());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed loading export bundle');
    } finally {
      setBusyId(null);
    }
  }

  const filteredEpics = (epicsData?.epics ?? []).filter((ep) => {
    const q = epicQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      ep.id.toLowerCase().includes(q) ||
      ep.title.toLowerCase().includes(q) ||
      ep.summary.toLowerCase().includes(q) ||
      ep.capabilities.some((c) => c.toLowerCase().includes(q))
    );
  });

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="docs-drawer-title"
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropMouseDownRef.current && e.target === e.currentTarget) {
          onClose();
        }
        backdropMouseDownRef.current = false;
      }}
    >
      <aside className="drawer-panel">
        <div className="drawer-header">
          <div>
            <h2 id="docs-drawer-title" style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
              Product Docs &amp; Activity Log
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--muted)' }}>
              Plain product guides, safety rules, team directory, and signed activity log.
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="secondary-btn"
            onClick={onClose}
            aria-label="Close Docs and PRDs drawer"
          >
            Close
          </button>
        </div>

        <nav className="drawer-tabs" role="tablist" aria-label="Documentation views">
          <button
            type="button"
            role="tab"
            className="drawer-tab"
            aria-selected={tab === 'epics'}
            onClick={() => selectTab('epics')}
          >
            Specs &amp; Tracks (E1..E6)
          </button>
          <button
            type="button"
            role="tab"
            className="drawer-tab"
            aria-selected={tab === 'decisions'}
            onClick={() => selectTab('decisions')}
          >
            Firewall Rules ({decisionsData?.lockedCount ?? 0}/{decisionsData?.totalCount ?? 6})
          </button>
          <button
            type="button"
            role="tab"
            className="drawer-tab"
            aria-selected={tab === 'proof'}
            onClick={() => selectTab('proof')}
          >
            ML-DSA-65 Ledger ({ledgerData?.report.totalReceipts ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            className="drawer-tab"
            aria-selected={tab === 'team'}
            onClick={() => selectTab('team')}
          >
            Team ({teamMembers.length})
          </button>
          <button
            type="button"
            role="tab"
            className="drawer-tab"
            aria-selected={tab === 'updates'}
            onClick={() => selectTab('updates')}
          >
            Updates ({updatesData?.updates.length ?? 0})
          </button>
        </nav>

        <div className="drawer-body">
          {errorMsg && (
            <div className="doc-card" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>
              {errorMsg}
            </div>
          )}

          {tab === 'epics' && (
            <>
              <div className="doc-card">
                <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Product PRD &amp; Epic Map (E1..E16)</h3>
                <p style={{ margin: '0 0 6px', fontSize: 12, color: 'var(--muted-strong)' }}>
                  <strong>E1..E7 · Core Workspace Setup (Oct 29 Baseline):</strong> Accounts, team and guest roles, cloud or self-hosted setup, multi-model routing (zroute.ai), app connectors, SKILL.md guides, and agent sharing.
                </p>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--muted-strong)' }}>
                  <strong>E8..E16 · Safe 24/7 Execution (Completed &amp; Live):</strong> Multi-channel rooms, strict private room isolation, step-by-step background tasks, 3-step agent handoffs, laptop-to-phone control, signed activity log, Hold-to-Approve, .ergo-bundle export, and zero-port Mac Studio connection.
                </p>
              </div>

              <div className="doc-card">
                <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Better AI Stack · AI Staff 24/7 PRD (STAFF-1..8 &amp; D1..D38)</h3>
                <p style={{ margin: '0 0 6px', fontSize: 12, color: 'var(--muted-strong)' }}>
                  <strong>Core Architecture (D1..D3):</strong> Pluggable Policy (Agent Pass + scoped Warrants first; Sui Agent Pass later), pluggable Verifiability (tamper-evident audit log + offline-verifiable org-signed Evidence Packs first; VAA later), and Restate durable step journaling.
                </p>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--muted-strong)' }}>
                  <strong>MVP Scope (STAFF-1.1..8.5, OP-11 Tauri 2):</strong> Local-by-default Claude Code and Codex runs, Always-on Mac mini daemon + Cloud Sandbox bidirectional handoff (secrets stay in OS Keychain / Cloud Vault), write-hold when policy is unreachable, Linear issue to GitHub Draft PR built-in role, slimmed Tauri 2 macOS + iOS/Android apps, and Free/Pro/Team sandbox plans with Zroute or BYOK model access.
                </p>
              </div>

              <input
                type="search"
                className="sandbox-input"
                placeholder="Filter by ID (E8, F13.1, AC14.3, Q5) or keyword..."
                value={epicQuery}
                onChange={(e) => setEpicQuery(e.target.value)}
                aria-label="Filter PRDs and Epics"
              />

              {epicsData && (
                <div className="doc-card">
                  <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>Speed &amp; Reliability Goals (Q1..Q6)</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {epicsData.qualityBar.map((q) => (
                      <div
                        key={q.id}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 12,
                          background: 'var(--surface-inset)',
                          border: '1px solid var(--line)',
                        }}
                      >
                        <div className="doc-card-head">
                          <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                            <span className="code-badge">{q.id}</span>
                            <strong>{q.dimension}</strong>
                          </span>
                          <span className="mono" style={{ fontSize: 11, color: 'var(--mint)' }}>
                            {q.threshold} · {q.metricLink}
                          </span>
                        </div>
                        <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--muted-strong)' }}>
                          {q.criterion}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {filteredEpics.map((ep) => (
                <article className="doc-card" key={ep.id}>
                  <div className="doc-card-head">
                    <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                      <span className="code-badge">{ep.id}</span>
                      <strong>{ep.title}</strong>
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {ep.phase} · {ep.baselineStatus} · {ep.goalLinks.join(', ')}
                    </span>
                  </div>
                  <p style={{ margin: '8px 0 10px', fontSize: 13, color: 'var(--muted-strong)' }}>
                    {ep.summary}
                  </p>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {ep.capabilities.map((cap) => (
                      <div key={cap} className="mono" style={{ marginTop: 3 }}>
                        {cap}
                      </div>
                    ))}
                    {ep.acceptanceCriteria.map((ac) => (
                      <div key={ac} className="mono" style={{ marginTop: 3, color: 'var(--mint)' }}>
                        {ac}
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </>
          )}

          {tab === 'decisions' && decisionsData && (
            <>
              <div className="doc-card">
                <strong>Team Safety Rules (D1..D9)</strong>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--muted)' }}>
                  Lock a rule or request an edit. Every change is saved to the activity log.
                </p>
              </div>
              {decisionsData.decisions.map((d) => (
                <article className="doc-card" key={d.id}>
                  <div className="doc-card-head">
                    <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                      <span className="code-badge">{d.id}</span>
                      <strong>{d.title}</strong>
                    </span>
                    <span
                      className="verify-pin"
                      style={{ color: d.status === 'locked' ? 'var(--mint)' : 'var(--text)' }}
                    >
                      {d.status}
                    </span>
                  </div>
                  <p style={{ margin: '8px 0', fontSize: 13, color: 'var(--muted-strong)' }}>
                    {d.proposal}
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>{d.ownerNote}</span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={busyId === d.id || d.status === 'locked'}
                        onClick={() => void toggleDecision(d.id, 'locked')}
                      >
                        Lock Decision
                      </button>
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={busyId === d.id || d.status === 'needs_revision'}
                        onClick={() => void toggleDecision(d.id, 'needs_revision')}
                      >
                        Request Revision
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </>
          )}

          {tab === 'proof' && (
            <>
              <div className="doc-card">
                <div className="doc-card-head">
                  <strong>
                    Chain Status:{' '}
                    <span style={{ color: ledgerData?.report.valid ? 'var(--mint)' : 'var(--danger)' }}>
                      {ledgerData?.report.valid ? 'VALID (100% ML-DSA-65 verified)' : 'BROKEN'}
                    </span>
                  </strong>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={busyId === 'tamper'}
                      onClick={() => void runTamperTest()}
                    >
                      {busyId === 'tamper' ? 'Testing...' : 'Simulate Tamper Attack'}
                    </button>
                    <button
                      ref={previewBtnRef}
                      type="button"
                      className="secondary-btn"
                      disabled={busyId === 'bundle'}
                      onClick={() => void loadBundle()}
                    >
                      Preview .ergo-bundle
                    </button>
                  </div>
                </div>
                {ledgerData && (
                  <div className="hash-pill">
                    Head SHA-256: {ledgerData.report.headHash} · Verified {ledgerData.report.verifiedReceipts}/
                    {ledgerData.report.totalReceipts}
                  </div>
                )}
              </div>

              {tamperResult && (
                <div className="doc-card" style={{ borderColor: 'var(--danger)' }}>
                  <strong>Tamper Detection Verified</strong>
                  <p style={{ margin: '6px 0', fontSize: 13 }}>{tamperResult.explanation}</p>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--danger)' }}>
                    {tamperResult.tamperedReport.failures[0]?.receiptId}:{' '}
                    {tamperResult.tamperedReport.failures[0]?.reason}
                  </div>
                </div>
              )}

              {bundlePreview ? (
                <section
                  className="doc-card bundle-preview-panel"
                  aria-label="Portable ergo bundle export preview"
                  data-testid="bundle-preview-panel"
                >
                  <div className="doc-card-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <button
                        ref={backToLedgerBtnRef}
                        type="button"
                        className="secondary-btn"
                        onClick={closeBundlePreview}
                      >
                        ← Back to ledger
                      </button>
                      <strong>Export Preview ({bundlePreview.format})</strong>
                    </div>
                    <span className="verify-pin">
                      secretsIncluded: {String(bundlePreview.secretsIncluded)}
                    </span>
                  </div>
                  <pre
                    className="hash-pill"
                    style={{ maxHeight: 360, overflow: 'auto', whiteSpace: 'pre-wrap' }}
                  >
                    {JSON.stringify(
                      {
                        format: bundlePreview.format,
                        orgName: bundlePreview.orgName,
                        secretsIncluded: bundlePreview.secretsIncluded,
                        agentCount: bundlePreview.agentCount,
                        receiptCount: bundlePreview.receiptCount,
                        skills: bundlePreview.skills.map((s) => s.slug),
                        headHash: bundlePreview.headHash,
                      },
                      null,
                      2,
                    )}
                  </pre>
                </section>
              ) : (
                (ledgerData?.receipts ?? []).slice().reverse().map((r) => (
                  <article className="doc-card" key={r.id}>
                    <div className="doc-card-head">
                      <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                        <span className="code-badge">{r.id}</span>
                        <strong>{r.envelope.actionType}</strong>
                      </span>
                      <span className="code-badge">{r.envelope.epicRef}</span>
                    </div>
                    <p style={{ margin: '6px 0', fontSize: 13 }}>{r.envelope.summary}</p>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                      Signer: {r.envelope.actorName} ({r.keyFingerprint}) · Sig: {r.signaturePreview}
                    </div>
                  </article>
                ))
              )}
            </>
          )}

          {tab === 'team' && (
            <>
              <div className="doc-card">
                <strong>Dopa Roster</strong>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--muted)' }}>
                  11 Dopa team members and 1 external guest with read-only room access.
                </p>
              </div>
              {teamMembers.map((member) => (
                <article className="doc-card" key={member.id}>
                  <div className="doc-card-head">
                    <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                      <strong>{member.name}</strong>
                      <span className="code-badge">{member.role}</span>
                    </span>
                    <span className="verify-pin" style={{ color: member.role === 'guest' ? 'var(--warn)' : 'var(--mint)' }}>
                      {member.status}
                    </span>
                  </div>
                  <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--muted-strong)' }}>
                    {member.title}
                  </p>
                </article>
              ))}
            </>
          )}

          {tab === 'updates' && updatesData && (
            <>
              {updatesData.updates.map((u) => (
                <article className="doc-card" key={u.version}>
                  <div className="doc-card-head">
                    <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                      <span className="code-badge">v{u.version}</span>
                      <strong>{u.title}</strong>
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {u.date}
                    </span>
                  </div>
                  <p style={{ margin: '8px 0 4px', fontSize: 13, color: 'var(--muted-strong)' }}>
                    {u.highlight}
                  </p>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--mint)', marginBottom: 8 }}>
                    {u.architecture}
                  </div>
                  <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--muted)' }}>
                    {u.items.map((item) => (
                      <li key={item} style={{ marginTop: 4 }}>
                        {item}
                      </li>
                    ))}
                  </ol>
                </article>
              ))}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
