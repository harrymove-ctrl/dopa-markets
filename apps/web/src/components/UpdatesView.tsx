import { useEffect, useState } from 'react';
import { api } from '../api';
import { DocsUpdatesResponse, UpdateEntry } from '../types';
import { ErgoIconMark } from './ErgoBrandMark';

interface UpdatesViewProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onNavigate: (url: string) => void;
  onOpenDocs: (tab?: 'epics' | 'decisions' | 'proof' | 'team' | 'updates') => void;
  pendingApprovalCount: number;
}

type ChangeKind = 'NEW' | 'IMPROVED' | 'VERIFIED';

const PUBLIC_RELEASE_OVERRIDES: Record<
  string,
  {
    title?: string;
    highlight?: string;
    items?: string[];
    prdCoverage?: string[];
  }
> = {
  '0.7.0': {
    title: '24/7 Remote Staff, Session Handoff, Agent Pass, and Evidence Packs',
    highlight:
      'Added bidirectional session handoff across laptop, always-on Mac, phone, and cloud sandboxes with standing Pass limits, scoped Warrants, and offline-verifiable evidence packs.',
    items: [
      'Added live session handoff across laptop, always-on Mac mini, phone, and cloud sandboxes without transferring secret values',
      'Built editable Agent Pass limits and 3-scope Warrant approvals with write-hold safety when policy is unreachable',
      'Added the built-in Linear issue to GitHub draft pull request role and organization-signed offline evidence packs',
      'Aligned macOS desktop and iOS and Android mobile views with Zroute credit and API-key cloud controls',
    ],
    prdCoverage: ['E10', 'E12', 'E13', 'E14', 'E15', 'E16', 'D4', 'D5'],
  },
  '0.6.0': {
    title: 'Guided Product Tour, Plain Approvals, and Smooth Motion',
    highlight:
      'Added a 4-step workspace tour, plain Before and After approvals, and smooth scroll.',
    items: [
      'Added a 4-step Product Tour right inside Workspace Home',
      'Updated Approvals Queue with simple Before and After previews',
      'Added smooth top navigation bar and interactive mascot motion',
      'Checked light and dark views across desktop and phone screens',
    ],
    prdCoverage: ['E12', 'E14', 'Q1', 'Q2', 'Q5'],
  },
  '0.5.0': {
    title: 'Team Workspace, Updates Page, and Room Privacy',
    highlight:
      'Added the 5-room team workspace, public updates timeline, and role access rules.',
    items: [
      'Built shared, private, and guest rooms inside Workspace',
      'Added Team & Agents directory, Approvals Queue, and quick search',
      'Published this Updates timeline with quick version links',
    ],
    prdCoverage: ['E2', 'E4', 'E5', 'E6', 'E7', 'E11', 'Q1', 'Q3', 'Q5'],
  },
  '0.4.0': {
    title: 'Signed Action History, Live Runs, and Home Previews',
    highlight:
      'Connected live agent tasks, approval checks, workspace export, and signed history.',
    items: [
      'Signed every approval and agent action so history is easy to verify',
      'Connected live chat tasks, Hold-to-Approve checks, and workspace export',
      'Redesigned the home page with clear workflow cards and official logos',
      'Kept deep engineering notes inside the optional Docs drawer',
    ],
    prdCoverage: ['E1..E16', 'Q1..Q6', 'D1..D9'],
  },
  '0.3.0': {
    title: 'Phone Handoff, Tamper Check, and Dopa Team',
    highlight:
      'Added background runs, one-click tamper checks, and the 11-person Dopa team.',
    items: [
      'Added all 11 Dopa team members, 4 agents, and 1 guest',
      'Added one-click Tamper Check to catch fake edits right away',
      'Added secret-free workspace export with reusable SKILL.md files',
    ],
    prdCoverage: ['E3', 'E6', 'E12', 'E14', 'E15'],
  },
  '0.2.0': {
    title: '9 Plain Safety Rules and 6 Speed Targets',
    highlight:
      'Wrote simple rules for private rooms, approvals, agent teamwork, and exports.',
    items: [
      'Defined 9 plain safety rules for private rooms, approvals, and exports',
      'Set 6 speed and reliability checks for cloud and Mac computers',
    ],
    prdCoverage: ['E8..E16', 'Q1..Q6', 'D1..D9', 'R1'],
  },
  '0.1.0': {
    title: 'First Ergo Goals and Everyday Team Workflows',
    highlight:
      'Set our core goal: helpful AI teammates that pause for human approval.',
    items: [
      'Focused first workflows on engineering, QA, release, and operations teams',
      'Required human approval before publishing code, sending emails, or live edits',
    ],
    prdCoverage: ['G1..G3', 'M5', 'E1..E16'],
  },
};

function sanitizePublicCopy(text: string): string {
  return text
    .replace(/\b(E1[0-6]|E[1-9]|Q[1-6]|D[1-9]|F\d+\.\d+|AC\d+\.\d+|M5|OQ\d+|G[1-3]|R1)\b/g, '')
    .replace(/\(\s*,*\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function classifyUpdateItem(text: string): ChangeKind {
  const lower = text.toLowerCase();
  if (
    lower.includes('verif') ||
    lower.includes('checked') ||
    lower.includes('tested') ||
    /\bsigned\b/.test(lower) ||
    lower.includes('tamper') ||
    lower.includes('acl')
  ) {
    return 'VERIFIED';
  }
  if (
    lower.includes('built') ||
    lower.includes('added') ||
    lower.includes('shipped') ||
    lower.includes('published') ||
    lower.includes('defined') ||
    lower.includes('connected') ||
    lower.includes('set ') ||
    lower.includes('focused') ||
    lower.includes('required')
  ) {
    return 'NEW';
  }
  return 'IMPROVED';
}

export function UpdatesView({
  theme,
  onToggleTheme,
  onNavigate,
  onOpenDocs,
  pendingApprovalCount,
}: UpdatesViewProps) {
  const [data, setData] = useState<DocsUpdatesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeVersion, setActiveVersion] = useState<string>('0.6.0');
  const [pulsingVersion, setPulsingVersion] = useState<string | null>(null);
  const [showTechnicalPrd, setShowTechnicalPrd] = useState(false);

  const loadUpdates = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getUpdates();
      setData(res);
      if (res.updates.length > 0) {
        setActiveVersion(res.updates[0].version);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load release changelog.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUpdates();
  }, []);

  const updates = data?.updates ?? [];

  const jumpToVersion = (version: string) => {
    setActiveVersion(version);
    setPulsingVersion(version);
    window.setTimeout(() => {
      setPulsingVersion((cur) => (cur === version ? null : cur));
    }, 520);
    const el = document.getElementById(`release-${version}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="updates-shell">
      <header className="updates-topbar">
        <div className="updates-topbar-inner">
          <div className="updates-brand-cluster">
            <button
              type="button"
              className="brand-link updates-brand-btn"
              onClick={() => onNavigate('/')}
              aria-label="Back to Dopa landing"
            >
              <ErgoIconMark size={22} className="brand-mark-svg" />
              <span className="brand-wordmark">dopa</span>
            </button>
            <span className="updates-crumb-sep" aria-hidden="true">/</span>
            <span className="updates-crumb-current">Updates</span>
          </div>

          <nav className="updates-nav-links" aria-label="Updates navigation">
            <button
              type="button"
              className="updates-nav-link"
              onClick={() => onNavigate('/')}
            >
              ← Landing
            </button>
            <button
              type="button"
              className="updates-nav-link"
              onClick={() => onOpenDocs('epics')}
            >
              Docs
            </button>
          </nav>

          <div className="updates-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? (
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                </svg>
              )}
            </button>
            <button
              type="button"
              className="header-cta-pill"
              onClick={() => onNavigate('/workspace')}
            >
              <span>Open Workspace</span>
              {pendingApprovalCount > 0 && (
                <span className="nav-count-badge" aria-label={`${pendingApprovalCount} pending approvals`}>
                  {pendingApprovalCount}
                </span>
              )}
              <span aria-hidden="true">↗</span>
            </button>
          </div>
        </div>
      </header>

      <main className="updates-main">
        <section className="updates-hero">
          <div className="eyebrow">PRODUCT UPDATES</div>
          <h1 className="updates-title">What’s New in Dopa</h1>
          <p className="updates-subtitle">
            Agentic market guardrails, Hedera HCS proofs, ENS policy records, and Tachi x402 releases.
          </p>

          <div className="updates-controls-bar">
            <span className="updates-meta-pill">
              {updates.length > 0 ? `${updates.length} releases shipped` : 'Release timeline'}
            </span>
            <button
              type="button"
              className={`updates-prd-toggle ${showTechnicalPrd ? 'is-active' : ''}`}
              aria-pressed={showTechnicalPrd}
              onClick={() => setShowTechnicalPrd((v) => !v)}
            >
              <span className="updates-toggle-dot" aria-hidden="true" />
              <span>Show Technical PRD Coverage</span>
            </button>
          </div>
        </section>

        {loading && (
          <div className="updates-state-card" role="status">
            Loading product updates...
          </div>
        )}

        {error && (
          <div className="updates-state-card is-error" role="alert">
            <p>{error}</p>
            <button type="button" className="btn btn-secondary" onClick={() => void loadUpdates()}>
              Retry Load
            </button>
          </div>
        )}

        {!loading && !error && (
          <div className="updates-layout">
            <aside className="updates-rail" aria-label="Release versions">
              <div className="updates-rail-card">
                <div className="updates-rail-heading">Versions</div>
                <div className="updates-rail-list">
                  {updates.map((entry, idx) => (
                    <button
                      key={entry.version}
                      type="button"
                      className={`updates-rail-item ${activeVersion === entry.version ? 'is-active' : ''}`}
                      onClick={() => jumpToVersion(entry.version)}
                    >
                      <span className="updates-rail-ver">
                        <span>v{entry.version}</span>
                        {idx === 0 && <span className="updates-latest-tag">Latest</span>}
                      </span>
                      <span className="updates-rail-date">{entry.date}</span>
                    </button>
                  ))}
                </div>
              </div>
            </aside>

            <div className="updates-feed">
              {updates.map((entry: UpdateEntry, idx) => {
                const override = PUBLIC_RELEASE_OVERRIDES[entry.version];
                const title = showTechnicalPrd
                  ? entry.title
                  : override?.title ?? sanitizePublicCopy(entry.title);
                const highlight = showTechnicalPrd
                  ? entry.highlight
                  : override?.highlight ?? sanitizePublicCopy(entry.highlight);
                const items = showTechnicalPrd
                  ? entry.items
                  : override?.items ?? entry.items.map(sanitizePublicCopy);
                const coverageTags = override?.prdCoverage ?? [];

                return (
                  <article
                    key={entry.version}
                    id={`release-${entry.version}`}
                    className={`updates-entry-card ${pulsingVersion === entry.version ? 'is-highlighted' : ''}`}
                  >
                    <header className="updates-entry-header">
                      <div className="updates-entry-meta">
                        <span className="updates-version-pill">v{entry.version}</span>
                        {idx === 0 && <span className="updates-latest-badge">Latest Release</span>}
                        <time className="updates-date" dateTime={entry.date}>
                          {entry.date}
                        </time>
                      </div>
                      <h2 className="updates-entry-title">{title}</h2>
                      <p className="updates-entry-highlight">{highlight}</p>
                    </header>

                    <ol className="updates-item-list">
                      {items.map((item, itemIdx) => {
                        const kind = classifyUpdateItem(item);
                        return (
                          <li key={itemIdx} className="updates-item-row">
                            <span className={`updates-kind-badge is-${kind.toLowerCase()}`}>
                              {kind}
                            </span>
                            <span className="updates-item-text">{item}</span>
                          </li>
                        );
                      })}
                    </ol>

                    {showTechnicalPrd && (
                      <div className="updates-prd-panel">
                        <div className="updates-prd-panel-top">
                          <span className="updates-prd-label">Technical Architecture &amp; PRD Coverage</span>
                          <button
                            type="button"
                            className="ghost-link"
                            onClick={() => onOpenDocs('epics')}
                          >
                            Open Specs Drawer ↗
                          </button>
                        </div>
                        <div className="updates-prd-arch">{entry.architecture}</div>
                        {coverageTags.length > 0 && (
                          <div className="updates-prd-chips">
                            {coverageTags.map((tag) => (
                              <span key={tag} className="updates-prd-chip">
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
