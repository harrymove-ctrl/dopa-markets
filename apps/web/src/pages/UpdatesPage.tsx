import { useEffect, useRef, useState } from "react";
import "./updates.css";

interface ReleaseGroup {
  kind: "new" | "improved" | "verified";
  label: string;
  items: Array<{
    lead: string;
    detail: string;
    codes?: string[];
  }>;
}

interface ReleaseEntry {
  version: string;
  date: string;
  latest?: boolean;
  title: string;
  epics: string[];
  groups: ReleaseGroup[];
  actions: Array<{
    label: string;
    target: "workspace" | "staff" | "team" | "decisions" | "approvals";
  }>;
}

interface PrdNoteRow {
  id: string;
  status: string;
  title: string;
  summary: string;
}

const RELEASES: ReleaseEntry[] = [
  {
    version: "0.4.0",
    date: "November 17, 2026",
    latest: true,
    title: "24/7 AI Staff, live device handoff, Agent Pass, and Evidence Packs",
    epics: ["AI Staff", "Agent Pass", "Evidence Packs"],
    groups: [
      {
        kind: "new",
        label: "NEW",
        items: [
          {
            lead: "24/7 AI Staff with seamless device handoff.",
            detail:
              "Start Claude Code or Codex on your MacBook Pro, hand off to an always-on Mac mini or Cloud Sandbox, and take over from iPhone while secrets remain in each device vault.",
            codes: ["AI Staff", "Handoff"],
          },
          {
            lead: "Standing Agent Pass and 3-scope Warrants.",
            detail:
              "Bound allowed tools, outbound network hosts, and monthly spend in an Agent Pass, approve out-of-bounds actions for one action, one session, or always, and hold writes safely if policy is unreachable.",
            codes: ["Pass", "Warrants"],
          },
          {
            lead: "Linear Issue to Draft PR role and offline Evidence Packs.",
            detail:
              "Turn assigned Linear issues into tested GitHub Draft PRs without auto-merging, and export organization-signed ML-DSA-65 evidence packs verifiable offline.",
            codes: ["Issue to PR", "Evidence Pack"],
          },
        ],
      },
    ],
    actions: [
      { label: "Open 24/7 AI Staff", target: "staff" },
      { label: "Open Safety Rules", target: "decisions" },
    ],
  },
  {
    version: "0.3.0",
    date: "November 15, 2026",
    title: "4-step Product Tour, simpler approvals, and plain safety rules",
    epics: ["Onboarding", "Approvals", "Safety Rules"],
    groups: [
      {
        kind: "new",
        label: "NEW",
        items: [
          {
            lead: "4-step Product Tour.",
            detail:
              "Added a short interactive tour in the left sidebar and Home header so new teammates learn people, rooms, approvals, and Mac pairing in seconds.",
            codes: ["Tour", "Onboarding"],
          },
          {
            lead: "ETHGlobal Agentic Markets builder directory.",
            detail:
              "Added core builders, 4 specialist market agents (@ada, @theo, @lia, @astra), and scoped judge access with crisp pixel avatars.",
            codes: ["Team", "Directory"],
          },
          {
            lead: "Plain Updates and Product Guide page.",
            detail:
              "Updated this page with simple everyday language and direct links into Workspace, Team, Approvals, and Safety Rules.",
            codes: ["Updates", "Guide"],
          },
        ],
      },
      {
        kind: "improved",
        label: "IMPROVED",
        items: [
          {
            lead: "Cleaner Safety & Export controls.",
            detail: "Simplified the 9 safety rules and collapsed optional notes until you click Edit note.",
            codes: ["Safety Rules"],
          },
        ],
      },
    ],
    actions: [
      { label: "Open Team directory", target: "team" },
      { label: "Open Safety Rules", target: "decisions" },
    ],
  },
  {
    version: "0.2.0",
    date: "November 12, 2026",
    title: "ETHGlobal Discord-style channels, Hold-to-Approve checks, and Mac Studio runner",
    epics: ["Team Rooms", "Signed Log", "Own Mac"],
    groups: [
      {
        kind: "new",
        label: "NEW",
        items: [
          {
            lead: "Discord-style hackathon channels with 4 AI teammates.",
            detail:
              "@ada, @theo, @lia, and @astra collaborate in #announcements, #ensv2-agents, #uniswap-v4-hooks, #hedera-treasury, and #tachi-btc-x402, with private #treasury-keys-vault and #demo-showcase.",
            codes: ["Chat Rooms", "Private Vault"],
          },
          {
            lead: "Tamper-checked action history for every step.",
            detail:
              "Every human approval, rule update, and agent edit writes a signed record so anyone can verify who did what.",
            codes: ["Activity Log"],
          },
          {
            lead: "Hold to Approve, portable export, and paired Mac.",
            detail:
              "Live releases and large swaps pause for Hold-to-Approve, export strips out all raw passwords, and tasks can run on your paired Mac Studio with zero open firewall ports.",
            codes: ["Approvals", "Export", "Own Mac"],
          },
        ],
      },
      {
        kind: "verified",
        label: "VERIFIED",
        items: [
          {
            lead: "Automated room privacy and tamper tests passed.",
            detail:
              "Checked multi-model routing, instant fake-edit detection, private #treasury-keys-vault room blocks, and judge visibility limits.",
            codes: ["Privacy Check", "5/5 tests"],
          },
        ],
      },
    ],
    actions: [
      { label: "Open team chat", target: "workspace" },
      { label: "Check approvals", target: "approvals" },
    ],
  },
  {
    version: "0.1.0",
    date: "November 12, 2026",
    title: "First Dopa plan, 9 safety rules, and everyday guides",
    epics: ["Product Plan", "Safety Rules"],
    groups: [
      {
        kind: "new",
        label: "NEW",
        items: [
          {
            lead: "Plain checklists for every core workflow.",
            detail:
              "Documented clear team expectations for rooms, privacy, background runs, teamwork between agents, approvals, exports, and connecting your own Mac.",
            codes: ["Product Guide"],
          },
          {
            lead: "9 team safety rules ready for sign-off.",
            detail: "Grouped the 9 core rules in one short screen so team leads can Agree or Request edits in seconds.",
            codes: ["Safety Rules"],
          },
        ],
      },
    ],
    actions: [{ label: "Review Safety Rules", target: "decisions" }],
  },
];

const PRD_NOTES: PrdNoteRow[] = [
  {
    id: "Accounts & Team",
    status: "Live in v0.2 + v0.3",
    title: "Accounts, Roles, AI Models, and Specialist Agents",
    summary:
      "Clear roles for admins, members, and guests. Switch between Claude, OpenAI, Gemini, or zroute.ai without keeping passwords inside prompts, and manage @ada, @theo, @lia, and @astra.",
  },
  {
    id: "Rooms & Privacy",
    status: "Live",
    title: "ETHGlobal Track Rooms, Private Vaults, and Judge Rooms",
    summary:
      "Shared track rooms (#announcements, #ensv2-agents, #uniswap-v4-hooks, #hedera-treasury, #tachi-btc-x402) stay open to your team, #treasury-keys-vault stays private to admins, and #demo-showcase shows judges only approved demos.",
  },
  {
    id: "Teamwork & Phone",
    status: "Live",
    title: "Background Tasks, Agent Handoffs, and Phone Approvals",
    summary:
      "Daily schedules run in Asia/Ho_Chi_Minh timezone, agents pass tasks up to 3 steps cleanly, and jobs continue when you close your laptop so you can approve from a phone.",
  },
  {
    id: "Approvals & Log",
    status: "Live",
    title: "Signed Action Log and Exact-Change Approvals",
    summary:
      "Every command and change writes a tamper-checked record. Hold-to-Approve locks to the exact preview shown on screen so nothing changes unexpectedly.",
  },
  {
    id: "Export & Own Mac",
    status: "Live",
    title: "One-Click Export and Paired Mac Studio Compute",
    summary:
      "Download your agents, SKILL.md guides, and history anytime with zero passwords included, or connect dopa-byoc-mac-studio-01 with zero open firewall ports.",
  },
  {
    id: "Speed & Rules",
    status: "Interactive",
    title: "Fast Setup and 9 Team Safety Rules",
    summary:
      "Pairs sub-5-minute onboarding and responsive desktop or phone layouts with the 9 interactive Safety Rules saved directly in your workspace.",
  },
];

// 4x4 Bayer ordered dithering matrix (0..15) for authentic pixel-sky gradients
const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const SKY_PALETTE: Array<[number, number, number]> = [
  [5, 6, 10],
  [8, 17, 44],
  [13, 30, 74],
  [24, 52, 116],
  [44, 84, 168],
  [74, 122, 212],
];

function UpdatesSkyCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const pixelScale = 4;
    let raf = 0;
    let width = 0;
    let height = 0;

    const stars = Array.from({ length: 68 }, (_, i) => ({
      rx: ((i * 73 + 19) % 997) / 997,
      ry: ((i * 139 + 41) % 613) / 613,
      phase: (i * 0.67) % (Math.PI * 2),
      cross: i % 9 === 0,
    }));

    const resize = () => {
      width = Math.max(120, Math.ceil(window.innerWidth / pixelScale));
      height = Math.max(100, Math.ceil(window.innerHeight / pixelScale));
      canvas.width = width;
      canvas.height = height;
    };

    const draw = (timeMs: number) => {
      const t = timeMs * 0.00025;
      const img = ctx.createImageData(width, height);
      const data = img.data;

      const moonX = Math.round(width * 0.835);
      const moonY = Math.round(Math.min(height * 0.25, 62));
      const moonR = 9.5;

      for (let y = 0; y < height; y++) {
        const ny = y / height;
        for (let x = 0; x < width; x++) {
          const nx = x / width;

          // Layered night-cloud bands rising toward top-right around the crescent moon
          const wave1 = Math.sin(nx * 5.2 + t) * 0.5 + 0.5;
          const wave2 = Math.cos(nx * 3.4 - ny * 4.1 - t * 0.7) * 0.5 + 0.5;
          const dxMoon = (x - moonX) / (width * 0.28);
          const dyMoon = (y - moonY) / (height * 0.28);
          const moonGlow = Math.exp(-(dxMoon * dxMoon + dyMoon * dyMoon) * 2.1);

          const skyHeightMask = Math.max(0, 1 - ny * 1.18);
          let level = skyHeightMask * (0.28 + wave1 * 0.34 + wave2 * 0.28) + moonGlow * 0.72;
          level = Math.max(0, Math.min(0.999, level));

          const scaled = level * (SKY_PALETTE.length - 1);
          const baseIdx = Math.floor(scaled);
          const frac = scaled - baseIdx;
          const bayerRow = BAYER_4X4[y & 3] ?? [0, 0, 0, 0];
          const threshold = ((bayerRow[x & 3] ?? 0) + 0.5) / 16;
          const colorIdx = Math.min(SKY_PALETTE.length - 1, baseIdx + (frac > threshold ? 1 : 0));
          let [r, g, b] = SKY_PALETTE[colorIdx] ?? [5, 6, 10];

          // Pixel-dithered crescent moon at top right
          const mdx = x - moonX;
          const mdy = y - moonY;
          const distMain = Math.sqrt(mdx * mdx + mdy * mdy);
          const distCut = Math.sqrt((mdx + 4.2) * (mdx + 4.2) + (mdy - 1.2) * (mdy - 1.2));
          if (distMain <= moonR && distCut > moonR * 0.86) {
            const edge = (moonR - distMain) / 2.5;
            if (edge > threshold * 0.65) {
              if (distCut < moonR * 1.04) {
                r = 166;
                g = 198;
                b = 250;
              } else {
                r = 244;
                g = 246;
                b = 251;
              }
            }
          }

          const offset = (y * width + x) * 4;
          data[offset] = r;
          data[offset + 1] = g;
          data[offset + 2] = b;
          data[offset + 3] = 255;
        }
      }

      ctx.putImageData(img, 0, 0);

      // Crisp pixel stars and cross glints
      for (const s of stars) {
        const sx = Math.floor(s.rx * width);
        const sy = Math.floor(s.ry * height * 0.78);
        const twinkle = 0.45 + 0.55 * Math.sin(timeMs * 0.0016 + s.phase);
        if (twinkle < 0.35) continue;
        ctx.fillStyle = twinkle > 0.84 ? "rgba(244, 246, 251, 0.92)" : "rgba(143, 178, 245, 0.58)";
        ctx.fillRect(sx, sy, 1, 1);
        if (s.cross && twinkle > 0.72) {
          ctx.fillStyle = "rgba(182, 208, 252, 0.52)";
          ctx.fillRect(sx - 1, sy, 1, 1);
          ctx.fillRect(sx + 1, sy, 1, 1);
          ctx.fillRect(sx, sy - 1, 1, 1);
          ctx.fillRect(sx, sy + 1, 1, 1);
        }
      }
    };

    resize();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    draw(1200);

    if (!reduced) {
      let lastPaint = 0;
      const loop = (now: number) => {
        if (now - lastPaint >= 120) {
          lastPaint = now;
          draw(now);
        }
        raf = window.requestAnimationFrame(loop);
      };
      raf = window.requestAnimationFrame(loop);
    }

    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className="up-sky-wrap" aria-hidden="true">
      <canvas ref={canvasRef} className="up-sky-canvas" />
      <div className="up-sky-vignette" />
    </div>
  );
}

export function UpdatesPage() {
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [openingTarget, setOpeningTarget] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Updates · Dopa Markets";
    let cancelled = false;
    void fetch("/api/app/me", { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { organizations?: Array<{ id: string }> } | null;
      })
      .then((me) => {
        if (!cancelled && me?.organizations?.[0]?.id) {
          setActiveOrgId(me.organizations[0].id);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const buildPath = (orgId: string, target: "workspace" | "staff" | "team" | "decisions" | "approvals"): string => {
    if (target === "staff") return `/org/${orgId}/staff`;
    if (target === "team") return `/org/${orgId}/team`;
    if (target === "approvals") return `/org/${orgId}/approvals`;
    if (target === "decisions") return `/org/${orgId}/home?zen=1`;
    return `/org/${orgId}/home`;
  };

  const openTarget = async (target: "workspace" | "staff" | "team" | "decisions" | "approvals") => {
    if (activeOrgId) {
      window.location.assign(buildPath(activeOrgId, target));
      return;
    }
    setOpeningTarget(target);
    try {
      await fetch("/api/auth/zen-demo-login", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "harry.phan@commandoss.com" }),
      });
      const meRes = await fetch("/api/app/me", { credentials: "include" });
      if (meRes.ok) {
        const me = (await meRes.json()) as { organizations?: Array<{ id: string }> };
        const orgId = me.organizations?.[0]?.id;
        if (orgId) {
          window.location.assign(buildPath(orgId, target));
          return;
        }
      }
      window.location.assign("/");
    } finally {
      setOpeningTarget(null);
    }
  };

  return (
    <div className="up-root" data-testid="ergo-updates-page">
      <UpdatesSkyCanvas />

      <div className="up-shell">
        <header className="up-nav">
          <a
            href="/"
            className="up-brand"
            onClick={(e) => {
              e.preventDefault();
              void openTarget("workspace");
            }}
          >
            <span>dopa</span>
            <span className="up-brand-sub">markets</span>
          </a>

          <nav className="up-nav-links" aria-label="Dopa Updates navigation">
            <button type="button" className="up-nav-link" onClick={() => void openTarget("workspace")}>
              Workspace
            </button>
            <button type="button" className="up-nav-link" onClick={() => void openTarget("team")}>
              Team
            </button>
            <button type="button" className="up-nav-link" onClick={() => void openTarget("decisions")}>
              Safety Rules
            </button>
            <a href="#prd-coverage" className="up-nav-link">
              Product Guide
            </a>
            <a href="/updates" className="up-nav-link" data-active="true" aria-current="page">
              Updates
            </a>
            <button
              type="button"
              className="up-cta"
              data-testid="updates-open-workspace"
              disabled={openingTarget !== null}
              onClick={() => void openTarget("workspace")}
            >
              {openingTarget ? "Opening..." : "Open Workspace"}
            </button>
          </nav>
        </header>

        <main>
          <section className="up-hero" id="top">
            <p className="up-eyebrow">Updates</p>
            <h1 className="up-title">What’s new in Dopa.</h1>
            <p className="up-lead">
              Follow new agent workflows, ETHGlobal track rooms, simpler approvals, and clearer safety rules.
            </p>
            <div className="up-hero-pills">
              <span className="up-stat-pill">
                <span className="up-stat-dot" />
                100% Signed Action Log
              </span>
              <span className="up-stat-pill">
                <span className="up-stat-dot" />
                ETHGlobal Builders + 4 Market Agents
              </span>
              <span className="up-stat-pill">
                <span className="up-stat-dot" />9 Team Safety Rules Live
              </span>
            </div>
          </section>

          <section className="up-sheet" aria-labelledby="up-releases-heading">
            <div className="up-sheet-head">
              <h2 className="up-sheet-label" id="up-releases-heading">
                Releases
              </h2>
              <p className="up-sheet-caption">Latest workspace updates</p>
            </div>

            <div className="up-timeline">
              {RELEASES.map((rel) => (
                <article key={rel.version} className="up-release" data-testid={`release-${rel.version}`}>
                  <span className="up-release-marker" aria-hidden="true" />

                  <div className="up-release-rail">
                    <div className="up-ver-row">
                      <span className="up-ver">{rel.version}</span>
                      <span className="up-date">{rel.date}</span>
                    </div>
                    {rel.latest && <span className="up-latest-pill">Latest</span>}
                    <h3 className="up-release-title">{rel.title}</h3>
                    <div className="up-epic-chips">
                      {rel.epics.map((ep) => (
                        <span key={ep} className="up-epic-chip">
                          {ep}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="up-release-body">
                    {rel.groups.map((grp) => (
                      <div key={grp.label} className="up-group">
                        <span className="up-tag" data-kind={grp.kind}>
                          {grp.label}
                        </span>
                        <ul className="up-list">
                          {grp.items.map((item) => (
                            <li key={item.lead} className="up-list-item">
                              <strong>{item.lead}</strong> {item.detail}{" "}
                              {item.codes?.map((c) => (
                                <span key={c} className="up-code" style={{ marginRight: 5 }}>
                                  {c}
                                </span>
                              ))}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}

                    <div className="up-actions-row">
                      {rel.actions.map((act) => (
                        <button
                          key={act.label}
                          type="button"
                          className="up-pill-btn"
                          onClick={() => void openTarget(act.target)}
                        >
                          {act.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="up-sheet" id="prd-coverage" aria-labelledby="up-prd-heading">
            <div className="up-sheet-head">
              <h2 className="up-sheet-label" id="up-prd-heading">
                How Dopa Works Across Your Team
              </h2>
              <p className="up-sheet-caption">Plain guide to every core feature</p>
            </div>

            <div className="up-log-list">
              {PRD_NOTES.map((row) => (
                <div key={row.id} className="up-log-row">
                  <div className="up-log-meta">
                    <span className="up-log-id">{row.id}</span>
                    <span className="up-log-status">{row.status}</span>
                  </div>
                  <div className="up-log-content">
                    <h3>{row.title}</h3>
                    <p>{row.summary}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </main>

        <footer className="up-footer">
          <div>
            <a href="#top" className="up-brand">
              <span>dopa</span>
              <span className="up-brand-sub">markets</span>
            </a>
            <p className="up-footer-desc">
              AI teammates that work on any model and any computer, while pausing for human approval and logging every
              step.
            </p>
          </div>

          <div className="up-footer-col">
            <h4>Workspace</h4>
            <div className="up-footer-links">
              <button type="button" className="up-footer-link" onClick={() => void openTarget("workspace")}>
                Open Workspace
              </button>
              <button type="button" className="up-footer-link" onClick={() => void openTarget("team")}>
                Team Directory
              </button>
              <button type="button" className="up-footer-link" onClick={() => void openTarget("approvals")}>
                Hold-to-Approve Queue
              </button>
              <button type="button" className="up-footer-link" onClick={() => void openTarget("decisions")}>
                Safety Rules
              </button>
            </div>
          </div>

          <div className="up-footer-col">
            <h4>Product Guide</h4>
            <div className="up-footer-links">
              <a href="#up-releases-heading" className="up-footer-link">
                Releases (v0.1 to v0.4)
              </a>
              <a href="#prd-coverage" className="up-footer-link">
                Core Feature Guide
              </a>
              <button type="button" className="up-footer-link" onClick={() => void openTarget("decisions")}>
                Activity Log &amp; Export
              </button>
            </div>
          </div>

          <div className="up-footer-col">
            <h4>Workspace</h4>
            <div className="up-footer-links">
              <span className="up-footer-link" style={{ cursor: "default" }}>
                Track: ETHGlobal Agentic Markets
              </span>
              <span className="up-footer-link" style={{ cursor: "default" }}>
                Local Control Plane
              </span>
              <button
                type="button"
                className="up-footer-link"
                onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              >
                Back to top ↑
              </button>
            </div>
          </div>
        </footer>

        <div className="up-footer-bottom">
          <span>Dopa Markets · ETHGlobal Agentic Markets</span>
          <span>Updated December 3, 2026 · v0.4.0</span>
        </div>
      </div>
    </div>
  );
}
