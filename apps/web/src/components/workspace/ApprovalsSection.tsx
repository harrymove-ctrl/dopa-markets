import { useEffect, useMemo, useRef, useState } from "react";
import { cx } from "../../lib/agentes/cx";
import type {
  ApprovalCheckpoint,
  TeamMember,
  WorkspaceResponse,
} from "../../types";
import { AgentesAgentAvatar } from "./AgentesAvatar";
import { AgentesIcon } from "./AgentesIcon";

function HoldApproveButton({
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
      className={cx("btn btn-primary ws-hold-btn", holding && "is-holding")}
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
      aria-label="Hold for 0.6 seconds to approve and sign checkpoint"
    >
      <span className="ws-hold-fill" style={{ width: `${progress}%` }} aria-hidden="true" />
      <span className="ws-hold-label">
        {holding ? "Saving approval..." : "Hold 0.6s to Approve"}
      </span>
    </button>
  );
}

type ApprovalFilter = "all" | "pending" | "approved" | "rejected";

function describeAppTarget(target: string): {
  label: string;
  targetLabel: string;
  iconSrc?: string;
  isVercel?: boolean;
} {
  const lower = target.toLowerCase();
  if (lower.startsWith("github:")) {
    return {
      label: "GitHub",
      targetLabel: target.replace(/^github:/i, ""),
      iconSrc: "/connectors/github.svg",
    };
  }
  if (lower.startsWith("gmail:")) {
    return {
      label: "Gmail",
      targetLabel: target.replace(/^gmail:/i, ""),
      iconSrc: "/connectors/gmail.svg",
    };
  }
  if (lower.startsWith("slack:")) {
    return {
      label: "Slack",
      targetLabel: target.replace(/^slack:/i, ""),
      iconSrc: "/connectors/slack.svg",
    };
  }
  if (lower.startsWith("linear:")) {
    return {
      label: "Linear",
      targetLabel: target.replace(/^linear:/i, ""),
      iconSrc: "/connectors/linear.svg",
    };
  }
  if (lower.startsWith("vercel:")) {
    return {
      label: "Vercel",
      targetLabel: "Staging preview",
      isVercel: true,
    };
  }
  return {
    label: "Workspace App",
    targetLabel: target,
  };
}

function renderAppGlyph(app: ReturnType<typeof describeAppTarget>, size = 14) {
  if (app.iconSrc) {
    return (
      <img
        src={app.iconSrc}
        alt={app.label}
        width={size}
        height={size}
        className="ap-app-icon"
      />
    );
  }
  if (app.isVercel) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        className="ap-app-icon"
      >
        <path d="M12 4.5 21 19.5H3z" />
      </svg>
    );
  }
  return <AgentesIcon name="compute" size={size} />;
}

function classifyChangeLine(line: string): {
  kind: "before" | "after" | "check";
  label: string;
  text: string;
} {
  const trimmed = line.trim();
  if (trimmed.startsWith("-")) {
    return {
      kind: "before",
      label: "Before",
      text: trimmed.replace(/^-\s*/, ""),
    };
  }
  const clean = trimmed.replace(/^\+\s*/, "");
  if (/confirm|check|save|exclude|verified|passed|guard|locked|keep/i.test(clean)) {
    return {
      kind: "check",
      label: "Checked",
      text: clean,
    };
  }
  return {
    kind: "after",
    label: "After",
    text: clean,
  };
}

function roomTagFromId(channelId: string): string {
  return `#${channelId.replace(/^ch_/, "").replace(/_/g, "-")}`;
}

export function ApprovalsSection({
  workspace,
  actor,
  approvalBusy,
  stageBusy,
  onApproveCheckpoint,
  onStageCheckpoint,
  onToggleMobileDrawer,
}: {
  workspace: WorkspaceResponse;
  actor: TeamMember;
  approvalBusy: boolean;
  stageBusy: boolean;
  onApproveCheckpoint: (
    checkpoint: ApprovalCheckpoint,
    decision: "approved" | "rejected",
    reviewerId?: string,
  ) => Promise<boolean>;
  onStageCheckpoint: (payload?: {
    title?: string;
    channelId?: string;
    actorId?: string;
  }) => Promise<ApprovalCheckpoint | null>;
  onToggleMobileDrawer: () => void;
}) {
  const [filter, setFilter] = useState<ApprovalFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workspace.approvals.filter((ap) => {
      if (filter !== "all" && ap.status !== filter) return false;
      if (q) {
        return (
          ap.title.toLowerCase().includes(q) ||
          ap.toolName.toLowerCase().includes(q) ||
          ap.agentHandle.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [workspace.approvals, filter, query]);

  const activeItem: ApprovalCheckpoint | null =
    items.find((ap) => ap.id === selectedId) ??
    items.find((ap) => ap.status === "pending") ??
    items[0] ??
    null;

  const pendingCount = workspace.approvals.filter((a) => a.status === "pending").length;
  const activeApp = activeItem ? describeAppTarget(activeItem.targetAccount) : null;

  return (
    <div className="ws-page ws-approvals-page">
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
            <h1>Approvals Queue</h1>
            <p>Check plain before-and-after changes before your team sends drafts or publishes updates.</p>
          </div>
        </div>

        <button
          type="button"
          className="ws-btn ws-btn-primary"
          disabled={stageBusy || actor.role === "guest"}
          title={
            actor.role === "guest"
              ? "External guests cannot ask agents to stage updates"
              : "Create a sample approval request"
          }
          onClick={async () => {
            const created = await onStageCheckpoint({
              title: "Send v2.4.1 customer release note",
              channelId: "ch_uniswap_v4",
              actorId: actor.id,
            });
            if (created) {
              setFilter("all");
              setSelectedId(created.id);
            }
          }}
        >
          <AgentesIcon name="plus" size={15} />
          <span>{stageBusy ? "Creating..." : "New Approval Request"}</span>
        </button>
      </header>

      <div className="ws-ap-toolbar">
        <div className="ws-seg-group" role="tablist" aria-label="Approval status filter">
          {(
            [
              ["all", `All (${workspace.approvals.length})`],
              ["pending", `Pending (${pendingCount})`],
              ["approved", "Approved"],
              ["rejected", "Refused"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={cx("ws-seg-btn", filter === key && "is-active")}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="ws-inline-search">
          <AgentesIcon name="search" size={14} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search approvals by teammate or app..."
            aria-label="Search approvals"
          />
        </label>
      </div>

      <div className="ap-split">
        <div className="ap-list" role="list">
          {items.map((ap) => {
            const isSelected = activeItem?.id === ap.id;
            const app = describeAppTarget(ap.targetAccount);
            const pillText = ap.status === "rejected" ? "Refused" : ap.status;
            return (
              <button
                key={ap.id}
                type="button"
                role="listitem"
                className={cx("ap-item", isSelected && "is-selected")}
                onClick={() => setSelectedId(ap.id)}
              >
                <AgentesAgentAvatar agentHandle={ap.agentHandle} size="sm" />
                <div className="ap-item__body">
                  <div className="ap-item__top">
                    <strong>{ap.title}</strong>
                    <span className={cx("ws-ap-pill", `is-${ap.status}`)}>{pillText}</span>
                  </div>
                  <div className="ap-item__meta">
                    <span className="ap-app-chip">
                      {renderAppGlyph(app, 12)}
                      <span>{app.label}</span>
                    </span>
                    <span>{ap.agentHandle}</span>
                    <span>{roomTagFromId(ap.channelId)}</span>
                  </div>
                </div>
              </button>
            );
          })}
          {items.length === 0 && (
            <div className="ws-empty-stream">No approval requests match this filter.</div>
          )}
        </div>

        <div className="ap-detail">
          {activeItem && activeApp ? (
            <div className="ap-detail__card">
              <div className="ap-detail__head">
                <div className="ws-cell-who">
                  <AgentesAgentAvatar agentHandle={activeItem.agentHandle} size="md" />
                  <div>
                    <h2>{activeItem.title}</h2>
                    <span>
                      Asked by {activeItem.agentHandle} in {roomTagFromId(activeItem.channelId)} via{" "}
                      {activeApp.label}
                    </span>
                  </div>
                </div>
                <span className={cx("ws-ap-pill", `is-${activeItem.status}`)}>
                  {activeItem.status === "rejected" ? "Refused" : activeItem.status}
                </span>
              </div>

              <p className="ap-detail__note">{activeItem.summary}</p>

              <div className="ap-facts-grid">
                <div className="ap-fact-tile">
                  <small>Teammate</small>
                  <strong>{activeItem.agentHandle}</strong>
                  <span>From {roomTagFromId(activeItem.channelId)}</span>
                </div>
                <div className="ap-fact-tile">
                  <small>Connected app</small>
                  <strong className="ap-app-inline">
                    {renderAppGlyph(activeApp, 15)}
                    <span>{activeApp.label}</span>
                  </strong>
                  <span>{activeApp.targetLabel}</span>
                </div>
                <div className="ap-fact-tile">
                  <small>Reviewing as</small>
                  <strong>{actor.name}</strong>
                  <span>{actor.title}</span>
                </div>
              </div>

              <div className="ap-detail__section">
                <h3>What will change</h3>
                <div className="ap-change-list">
                  {activeItem.diffPreview.map((line, index) => {
                    const row = classifyChangeLine(line);
                    return (
                      <div key={`${activeItem.id}_chg_${index}`} className={cx("ap-change-row", `is-${row.kind}`)}>
                        <span className="ap-change-tag">
                          {row.kind === "check" && <AgentesIcon name="check" size={11} />}
                          <span>{row.label}</span>
                        </span>
                        <span className="ap-change-text">{row.text}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {activeItem.status === "pending" ? (
                <>
                  {actor.role === "guest" && (
                    <p
                      className="ap-detail__note"
                      style={{ color: "var(--ws-danger)", marginBottom: 8 }}
                      data-testid="guest-approval-guard"
                    >
                      Guest view only: External Client cannot approve or request sensitive releases.
                    </p>
                  )}
                  <div className="ws-approval-actions ap-detail__actions">
                    <HoldApproveButton
                      disabled={approvalBusy}
                      onConfirmed={() =>
                        void onApproveCheckpoint(activeItem, "approved", actor.id)
                      }
                    />
                    <button
                      type="button"
                      className="ws-btn ws-btn-danger"
                      disabled={approvalBusy}
                      onClick={() =>
                        void onApproveCheckpoint(activeItem, "rejected", actor.id)
                      }
                    >
                      Reject
                    </button>
                  </div>
                </>
              ) : (
                <div className="ap-signed-stamp">
                  <strong>
                    {activeItem.status === "approved" ? "Approved by your team" : "Refused"}
                  </strong>
                  <span>
                    Signed off by {activeItem.reviewerName || actor.name}
                    {activeItem.resolvedAt ? ` · Recorded` : ""}
                  </span>
                </div>
              )}

              <details className="ap-tech-details" data-testid="approval-tech-details">
                <summary>Verification details (record ID and data check)</summary>
                <div className="ap-tech-body">
                  <p>
                    Ergo ties your approval to this exact request so the action cannot be altered after you approve.
                  </p>
                  <div className="ap-tech-row">
                    <span>Request ID</span>
                    <code>{activeItem.id}</code>
                  </div>
                  <div className="ap-tech-row">
                    <span>Action</span>
                    <code>{activeItem.toolName}</code>
                  </div>
                  <div className="ap-tech-row">
                    <span>Data check (SHA-256)</span>
                    <code className="ap-hash-box">{activeItem.payloadSha256}</code>
                  </div>
                </div>
              </details>
            </div>
          ) : (
            <div className="ws-empty-stream">Select an approval request to see what it changes.</div>
          )}
        </div>
      </div>
    </div>
  );
}
