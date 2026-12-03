import { useMe } from "@agenteschat/client";
import { RIGHT_HAND_DEFAULT } from "@agenteschat/client/lib/right-hand";
import {
  AgentSticker,
  ApprovalCard,
  Button,
  Card,
  CardFooter,
  CardHeader,
  Chip,
  FactStrip,
  GroupHeading,
  Icon,
  Logo,
  PixelSky,
  SKY_TONES,
  StepTrack,
  WidgetCard,
} from "@agenteschat/ui";
import { Link } from "@tanstack/react-router";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useDocumentTitle } from "@/lib/desktop";
import "./landing.css";

const WORKSPACE_STEPS = [
  {
    num: "01",
    title: "Choose Purpose",
    desc: "Pick Team Workspace (shared rooms and risk officer sign-offs) or Personal Desk.",
  },
  {
    num: "02",
    title: "Name & Timezone",
    desc: "Set your workspace name, upload an icon, and lock the desk trading clock.",
  },
  {
    num: "03",
    title: "Ready-Made Team",
    desc: "Spin up @ada, @theo, @lia, and @astra or bring an existing agent roster.",
  },
  {
    num: "04",
    title: "Connect AI & Limits",
    desc: "Link ZRoute, API keys, and ENS ERC-8004 slippage and notional caps.",
  },
  {
    num: "05",
    title: "Invite & Execute",
    desc: "Add risk reviewers and run live swaps with Hold 0.6s warrant approvals.",
  },
];

const ETHGLOBAL_TRACKS = [
  {
    title: "Hedera HTS & HCS Treasury",
    chip: "Self-Sustaining · $15K",
    icon: "coin" as const,
    body: "Autonomous agents pay their own inference and compute bills from earned LP and routing fees anchored on Hedera Consensus Service.",
    foot: "HTS 0.0.5842091 · HCS 0.0.5842109",
  },
  {
    title: "Uniswap v4 DopaRiskGuardHook",
    chip: "BeforeSwap Hook · $5K",
    icon: "swap" as const,
    body: "Verifies agent ENS notional ceilings, max slippage in bps, and stop-loss proofs inside PoolManager before committing liquidity.",
    foot: "Reverts out-of-policy calls deterministically",
  },
  {
    title: "ENS v2 ERC-8004 Policy",
    chip: "On-Chain Identity · $5K",
    icon: "key" as const,
    body: "Each trading teammate resolves risk parameters from text records under ada.dopa.eth, theo.dopa.eth, lia.dopa.eth, and astra.dopa.eth.",
    foot: "Signed policy updates under ML-DSA-65",
  },
  {
    title: "Tachi BTC HTTP x402 Gate",
    chip: "Pay-Per-Signal · $1.75K",
    icon: "bolt" as const,
    body: "Paid orderflow telemetry issues HTTP 402 Payment Required challenges that @astra settles in 250 sats over Tachi SatVM before unlock.",
    foot: "Endpoint /api/markets/x402/signal",
  },
];

export function LandingPage() {
  const { i18n } = useTranslation();
  const me = useMe();
  const signedIn = Boolean(me.data?.user);
  const firstOrg = me.data?.organizations[0];
  const barRef = useRef<HTMLElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const stickerRef = useRef<HTMLDivElement>(null);
  useDocumentTitle("dopa · Autonomous Agentic Markets With Verifiable Guardrails");

  return (
    <div className="lp" data-testid="dopa-landing-page">
      <div className="lp__sky">
        <PixelSky
          className="lp__sky-canvas"
          options={{
            pixel: 4,
            palette: SKY_TONES,
            sprites: { area: 1400, max: 20 },
            calm: () => [copyRef.current],
            clear: () => [barRef.current, copyRef.current, stickerRef.current],
            base: (u, v, t) => 0.92 - 0.34 * u - 0.42 * v + 0.04 * Math.sin(u * 4 + t * 0.25),
            blobs: (t) => [
              [0.2 + 0.05 * Math.sin(t * 0.21), 0.25 + 0.05 * Math.cos(t * 0.17), 0.12, 0.14],
              [0.82 + 0.04 * Math.cos(t * 0.15), 0.85, 0.14, -0.22],
            ],
          }}
        />
        <header className="lp__bar" ref={barRef}>
          <Link to="/landing" className="lp__brand" aria-label="Dopa Home">
            <Logo size={24} name="dopa" variant="expanded" />
          </Link>
          <nav className="lp__nav" aria-label="Primary navigation">
            <a href="#workspace-steps" className="lp__nav-link">
              Create Workspace Steps
            </a>
            <a href="#tracks" className="lp__nav-link">
              ETHGlobal Tracks
            </a>
            <Link to="/updates" className="lp__nav-link">
              Updates
            </Link>
          </nav>
          <div className="lp__bar-cta">
            {signedIn && firstOrg ? (
              <>
                <Button size="sm" variant="default" asChild>
                  <Link to="/org/$orgId/home" params={{ orgId: firstOrg.id }}>
                    Open Home
                  </Link>
                </Button>
                <Button size="sm" variant="primary" asChild>
                  <Link to="/onboarding">Create Workspace</Link>
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" variant="default" asChild>
                  <Link to="/login">Sign in</Link>
                </Button>
                <Button size="sm" variant="primary" asChild>
                  <Link to="/onboarding">Create Workspace</Link>
                </Button>
              </>
            )}
          </div>
        </header>

        <section className="lp__hero">
          <div className="lp__hero-copy" ref={copyRef}>
            <span className="lp__pill">
              <Icon name="shield" size={14} />
              ETHGlobal Agentic Markets · 4 Stacked Tracks
            </span>
            <h1 className="lp__title">Autonomous agentic markets, with human guardrails built in.</h1>
            <p className="lp__sub">
              Your team and autonomous market agents share one workspace with ENS ERC-8004 risk bounds, Uniswap v4
              execution hooks, Tachi BTC x402 payments, and self-sustaining Hedera treasuries.
            </p>
            <div className="lp__actions">
              <Button size="lg" variant="primary" icon="plus" asChild>
                <Link to="/onboarding" data-testid="landing-create-workspace-btn">
                  Create Workspace (5 Steps)
                </Link>
              </Button>
              {signedIn && firstOrg ? (
                <Button size="lg" variant="default" icon="chart" asChild>
                  <Link to="/org/$orgId/markets" params={{ orgId: firstOrg.id }}>
                    Open Market Desk
                  </Link>
                </Button>
              ) : (
                <Button size="lg" variant="default" icon="arrowRight" asChild>
                  <Link to="/login">Enter Demo Workspace</Link>
                </Button>
              )}
            </div>
          </div>

          <div className="lp__sticker-wrap" ref={stickerRef} aria-hidden="true">
            <AgentSticker appearance={RIGHT_HAND_DEFAULT.appearance} mood="wave" size={108} />
            <span className="lp__sticker-caption">Lodi · Onboarding Guide</span>
          </div>
        </section>
      </div>

      <main className="lp__main">
        <section className="lp__sec" aria-label="Live telemetry widgets">
          <GroupHeading title="Live protocol telemetry" count={4} />
          <div className="wgrid">
            <div className="wb-cell" data-w="1" data-h="1">
              <WidgetCard
                title="Hedera Net Margin"
                color="teal"
                status="ok"
                size={{ w: 1, h: 1 }}
                locale={i18n.language}
                spec={{
                  kind: "kpi",
                  value: 264.2,
                  prefix: "+$",
                  delta: { text: "2402h runway", up: true },
                  note: "$312 fees · $48 compute",
                  spark: [148, 172, 195, 218, 225, 264.2],
                }}
                footer="HCS 0.0.5842109"
              />
            </div>
            <div className="wb-cell" data-w="1" data-h="1">
              <WidgetCard
                title="Uniswap v4 Guard"
                color="indigo"
                status="ok"
                size={{ w: 1, h: 1 }}
                locale={i18n.language}
                spec={{
                  kind: "kpi",
                  value: 1,
                  suffix: " filled",
                  delta: { text: "1 warrant", up: true },
                  note: "35 bps max slippage",
                  spark: [1, 1, 2, 2, 3, 3],
                }}
                footer="DopaRiskGuardHook"
              />
            </div>
            <div className="wb-cell" data-w="1" data-h="1">
              <WidgetCard
                title="Tachi BTC x402"
                color="green"
                status="ok"
                size={{ w: 1, h: 1 }}
                locale={i18n.language}
                spec={{
                  kind: "kpi",
                  value: 250,
                  suffix: " sats",
                  delta: { text: "1 settled", up: true },
                  note: "HTTP 402 pay-per-signal",
                  spark: [120, 150, 180, 210, 250, 250],
                }}
                footer="SatVM Orderflow"
              />
            </div>
            <div className="wb-cell" data-w="1" data-h="1">
              <WidgetCard
                title="ENS ERC-8004 Caps"
                color="amber"
                status="ok"
                size={{ w: 1, h: 1 }}
                locale={i18n.language}
                spec={{
                  kind: "kpi",
                  value: 5000,
                  prefix: "$",
                  delta: { text: "3% max DD", up: true },
                  note: "ada.dopa.eth · $500 auto",
                  spark: [2500, 3500, 4000, 4500, 5000, 5000],
                }}
                footer="4 .dopa.eth agents"
              />
            </div>
          </div>
        </section>

        <section id="workspace-steps" className="lp__sec">
          <GroupHeading
            title="Create Workspace & Agent Onboarding"
            count="5 steps"
            aside={
              <Button size="sm" variant="primary" icon="plus" asChild>
                <Link to="/onboarding">Start Wizard</Link>
              </Button>
            }
          />
          <Card padded>
            <StepTrack
              steps={[
                { key: "purpose", icon: "agent", label: "Purpose", state: "done" },
                { key: "name", icon: "home", label: "Name & Zone", state: "done" },
                { key: "team", icon: "members", label: "Team Roster", state: "now" },
                { key: "ai", icon: "bolt", label: "AI & Guardrails", state: "after" },
                { key: "launch", icon: "check", label: "Invite & Open", state: "after" },
              ]}
            />
            <div className="lp__steps-grid" style={{ marginTop: 16 }}>
              {WORKSPACE_STEPS.map((s) => (
                <div key={s.num} className="lp__step-card">
                  <span className="lp__step-num">STEP {s.num}</span>
                  <h3 className="lp__step-title">{s.title}</h3>
                  <p className="lp__step-desc">{s.desc}</p>
                </div>
              ))}
            </div>
            <div style={{ marginTop: 16 }}>
              <ApprovalCard
                status="waiting"
                who={
                  <>
                    <b>Lia</b> requests human sign-off
                  </>
                }
                statusLabel="Waiting approval"
                title="ETH/USDC $1850 swap (25 bps)"
                detail="Agent lia.dopa.eth · Signed under ML-DSA-65"
                why="Every swap above ENS autoApproveUsd holds automatically for explicit operator review."
              />
            </div>
          </Card>
        </section>

        <section id="tracks" className="lp__sec">
          <GroupHeading title="ETHGlobal Agentic Markets Integrations" count={4} />
          <FactStrip
            facts={[
              { key: "pqc", icon: "shield", label: "Signatures", value: "ML-DSA-65 (FIPS 204)", tone: "done" },
              { key: "chain", icon: "swap", label: "Liquidity Guard", value: "Uniswap v4 Hook + ENS" },
              { key: "btc", icon: "bolt", label: "Orderflow", value: "Tachi BTC HTTP x402" },
              { key: "hed", icon: "coin", label: "Compute Solvency", value: "Hedera HTS & HCS", tone: "done" },
            ]}
          />
          <div className="lp__tracks">
            {ETHGLOBAL_TRACKS.map((tr) => (
              <Card key={tr.title} padded>
                <CardHeader
                  icon={tr.icon}
                  title={tr.title}
                  action={<Chip tone="done">{tr.chip}</Chip>}
                />
                <p style={{ margin: "10px 0 0", fontSize: 13.5, lineHeight: 1.55, color: "var(--muted)" }}>{tr.body}</p>
                <CardFooter>{tr.foot}</CardFooter>
              </Card>
            ))}
          </div>
        </section>
      </main>

      <footer className="lp__footer">
        <div className="lp__footer-inner">
          <span>Dopa Markets · Built for ETHGlobal Agentic Markets with ML-DSA-65 signed provenance</span>
          <div className="lp__footer-links">
            <Link to="/onboarding">Create Workspace</Link>
            <Link to="/login">Sign in</Link>
            <Link to="/updates">Updates</Link>
            <Link to="/privacy">Privacy</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
