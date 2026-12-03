import { useEffect, useMemo, useRef, useState } from "react";
import { cx } from "../../lib/agentes/cx";
import { agentMetaOf, memberMetaOf } from "../../lib/agentes/roster";
import type { AgentProfile, ChannelRoom, TeamMember } from "../../types";
import { AgentesAgentAvatar, AgentesPersonAvatar } from "./AgentesAvatar";
import { AgentesIcon } from "./AgentesIcon";
import type { WorkspaceSection } from "./wsTypes";

interface QuickItem {
  id: string;
  kind: "channel" | "agent" | "member" | "section" | "ask";
  title: string;
  subtitle: string;
  channelId?: string;
  agentHandle?: string;
  memberId?: string;
  section?: WorkspaceSection;
  prompt?: string;
}

export function QuickSwitcherModal({
  open,
  channels,
  agents,
  members,
  onClose,
  onSelectChannel,
  onSelectAgent,
  onSelectMember,
  onSelectSection,
  onAskAgent,
}: {
  open: boolean;
  channels: ChannelRoom[];
  agents: AgentProfile[];
  members: TeamMember[];
  onClose: () => void;
  onSelectChannel: (channelId: string) => void;
  onSelectAgent: (handle: string) => void;
  onSelectMember: (memberId: string) => void;
  onSelectSection: (section: WorkspaceSection) => void;
  onAskAgent: (handle: string, prompt: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCursor(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: QuickItem[] = [
      {
        id: "sec-home",
        kind: "section",
        title: "Morning Brief & Home",
        subtitle: "Overnight proactive work, ready drafts, and 4-step tour",
        section: "home",
      },
      {
        id: "sec-approvals",
        kind: "section",
        title: "Approvals Queue",
        subtitle: "Pending updates waiting for Hold to Approve",
        section: "approvals",
      },
      {
        id: "sec-templates",
        kind: "section",
        title: "Templates & Playbooks",
        subtitle: "One-click proactive watches for GitHub, Drive, and Pilot rooms",
        section: "templates",
      },
      { id: "sec-team", kind: "section", title: "Team & Agents", subtitle: "People, roles, and AI teammates", section: "team" },
      { id: "sec-runs", kind: "section", title: "Runs & Tasks", subtitle: "Active and finished team jobs", section: "runs" },
      {
        id: "sec-staff",
        kind: "section",
        title: "24/7 AI Staff & Handoff",
        subtitle: "Session handoff, standing Agent Pass, Warrants, and Evidence Packs",
        section: "staff",
      },
      { id: "sec-threads", kind: "section", title: "Threads", subtitle: "Recent conversations across rooms", section: "threads" },
      { id: "sec-drive", kind: "section", title: "Drive", subtitle: "Shared files and browser screenshots", section: "drive" },
      {
        id: "sec-compute",
        kind: "section",
        title: "Compute & Vault",
        subtitle: "Connected computers, daily apps, and AI skills",
        section: "compute",
      },
    ];

    for (const ch of channels) {
      list.push({
        id: `ch-${ch.id}`,
        kind: "channel",
        title: ch.name.startsWith("#") ? ch.name : `#${ch.name}`,
        subtitle: ch.summary,
        channelId: ch.id,
      });
    }

    list.push({
      id: "ag-lodi",
      kind: "agent",
      title: "Lodi",
      subtitle: "Companion · your workspace right hand",
      agentHandle: "@lodi",
    });

    for (const ag of agents) {
      const meta = agentMetaOf(ag.handle);
      list.push({
        id: `ag-${ag.id}`,
        kind: "agent",
        title: `${ag.name} (${ag.handle})`,
        subtitle: `${ag.role} · ${meta.department}`,
        agentHandle: ag.handle,
      });
    }

    for (const m of members) {
      list.push({
        id: `mb-${m.id}`,
        kind: "member",
        title: m.name,
        subtitle: m.title,
        memberId: m.id,
      });
    }

    const titleMatches: QuickItem[] = [];
    const subtitleMatches: QuickItem[] = [];
    if (q) {
      for (const item of list) {
        if (item.title.toLowerCase().includes(q)) titleMatches.push(item);
        else if (item.subtitle.toLowerCase().includes(q)) subtitleMatches.push(item);
      }
    }
    const filtered = q ? [...titleMatches, ...subtitleMatches] : list;

    if (q.length > 2) {
      filtered.push({
        id: "ask-ada",
        kind: "ask",
        title: `Ask @ada: "${query.trim()}"`,
        subtitle: "Dispatch live agent turn in current channel",
        agentHandle: "@ada",
        prompt: query.trim(),
      });
    }

    return filtered;
  }, [query, channels, agents, members]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  if (!open) return null;

  const activateItem = (item: QuickItem) => {
    if (item.kind === "channel" && item.channelId) onSelectChannel(item.channelId);
    else if (item.kind === "agent" && item.agentHandle) onSelectAgent(item.agentHandle);
    else if (item.kind === "member" && item.memberId) onSelectMember(item.memberId);
    else if (item.kind === "section" && item.section) onSelectSection(item.section);
    else if (item.kind === "ask" && item.agentHandle && item.prompt) {
      onAskAgent(item.agentHandle, item.prompt);
    }
    onClose();
  };

  return (
    <div
      className="ws-cmdk-backdrop ws-cmdk-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Switcher"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          setCursor((c) => Math.min(items.length - 1, c + 1));
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          setCursor((c) => Math.max(0, c - 1));
        } else if (e.key === "Enter" && items[cursor]) {
          e.preventDefault();
          activateItem(items[cursor]);
        }
      }}
    >
      <div className="ws-cmdk-panel">
        <div className="ws-cmdk-search">
          <AgentesIcon name="search" size={16} />
          <input
            ref={inputRef}
            type="text"
            className="ws-cmdk-input"
            aria-label="Quick Switcher search"
            placeholder="Jump to channel, agent, teammate, or ask @ada..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className="ws-cmdk-esc" onClick={onClose}>
            Esc
          </button>
        </div>

        <div className="ws-cmdk-results" role="listbox">
          {items.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={idx === cursor}
              className={cx("ws-cmdk-row", idx === cursor && "is-selected")}
              onMouseEnter={() => setCursor(idx)}
              onClick={() => activateItem(item)}
            >
              <span className="ws-cmdk-lead">
                {item.kind === "agent" && item.agentHandle ? (
                  <AgentesAgentAvatar agentHandle={item.agentHandle} size="xs" />
                ) : item.kind === "member" && item.memberId ? (
                  <AgentesPersonAvatar
                    memberId={item.memberId}
                    name={item.title}
                    size="xs"
                    presence={memberMetaOf(item.memberId, item.title).presence}
                  />
                ) : item.kind === "channel" ? (
                  <AgentesIcon name="hash" size={15} />
                ) : item.kind === "ask" ? (
                  <AgentesIcon name="sparkles" size={15} />
                ) : (
                  <AgentesIcon name="approvals" size={15} />
                )}
              </span>
              <span className="ws-cmdk-text">
                <strong>{item.title}</strong>
                <small>{item.subtitle}</small>
              </span>
            </button>
          ))}
          {items.length === 0 && (
            <div className="ws-cmdk-empty">No matching channels, agents, or teammates found.</div>
          )}
        </div>
      </div>
    </div>
  );
}
