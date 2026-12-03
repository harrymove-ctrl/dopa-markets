import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, toFriendlyNetworkError } from './api';
import { BentoSection } from './components/BentoSection';
import { BetaForm } from './components/BetaForm';
import { DeckView } from './components/DeckView';
import { DocsDrawer, type DrawerTab } from './components/DocsDrawer';
import { ErgoIconMark, ErgoWordmark } from './components/ErgoBrandMark';
import { ErgoMascot } from './components/ErgoMascot';
import { ErgoScrollTraveler } from './components/ErgoScrollTraveler';
import { RoomsSection } from './components/RoomsSection';
import { StorySection, type StreamingTurnState } from './components/StorySection';
import { UpdatesView } from './components/UpdatesView';
import { VerifySection } from './components/VerifySection';
import { WorkspaceView } from './components/WorkspaceView';
import { ergoScroll, prefersReducedMotion } from './lib/ergoMotion';
import './styles/updates.css';
import './styles/workspace.css';
import type { ApprovalCheckpoint, DemoChatResponse, WorkspaceResponse } from './types';

function readInitialTheme(): 'dark' | 'light' {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function readRouteUrl(): string {
  if (typeof window === 'undefined') return '/';
  return `${window.location.pathname}${window.location.search}`;
}

export function App() {
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const headerInnerRef = useRef<HTMLDivElement>(null);
  const headerPillRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const prevFlipSnapshotRef = useRef<{
    pill: DOMRect;
    items: Map<Element, DOMRect>;
  } | null>(null);
  const activeFlipAnimsRef = useRef<Animation[]>([]);
  const scrolledRef = useRef(false);
  const wasHeaderMountedRef = useRef(false);
  const [routeUrl, setRouteUrl] = useState<string>(readRouteUrl);
  const [theme, setTheme] = useState<'dark' | 'light'>(readInitialTheme);
  const [scrolled, setScrolled] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('epics');

  const [workspace, setWorkspace] = useState<WorkspaceResponse | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTurn, setActiveTurn] = useState<DemoChatResponse | null>(null);
  const [streamState, setStreamState] = useState<StreamingTurnState | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [approveBusy, setApproveBusy] = useState(false);
  const [stageBusy, setStageBusy] = useState(false);

  const [betaJoined, setBetaJoined] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ergo-beta-joined-v1') === 'true';
    } catch {
      return false;
    }
  });
  const [heroPoseSignal, setHeroPoseSignal] = useState(0);
  const [footerInView, setFooterInView] = useState(() => prefersReducedMotion());
  const [toast, setToast] = useState<{
    id: number;
    message: string;
    tone: 'success' | 'error' | 'info';
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const nextToastIdRef = useRef(1);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const triggerToast = useCallback(
    (message: string, tone: 'success' | 'error' | 'info' = 'success') => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      const cleanMessage = /failed to fetch/i.test(message)
        ? 'Connection to local Ergo API interrupted. Retrying...'
        : message;
      const id = nextToastIdRef.current++;
      setToast({ id, message: cleanMessage, tone });
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        setToast(null);
      }, 3600);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const navigate = useCallback((url: string) => {
    if (typeof window === 'undefined') return;
    const prevPath = window.location.pathname;
    const nextUrl = url.startsWith('/') ? url : `/${url}`;
    const nextPath = nextUrl.split('?')[0].split('#')[0] || '/';
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    setRouteUrl(nextUrl);
    setMobileNavOpen(false);
    if (prevPath !== nextPath) {
      window.scrollTo({ top: 0, behavior: 'auto' });
      ergoScroll.syncNow();
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRouteUrl(readRouteUrl());
      setMobileNavOpen(false);
      ergoScroll.syncNow();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const desktopWin = window as Window & {
      __agentesDesktop?: { platform?: string };
      __agentesNavigate?: (path: string) => void;
      __TAURI_INTERNALS__?: { invoke?: (cmd: string, args: Record<string, unknown>) => Promise<unknown> };
    };
    desktopWin.__agentesNavigate = navigate;
    if (desktopWin.__agentesDesktop) {
      const platform = desktopWin.__agentesDesktop.platform || 'mac';
      document.documentElement.dataset.desktopApp = platform;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          void desktopWin.__TAURI_INTERNALS__?.invoke?.('page_ready', {}).catch(() => {});
        });
      });
    }
    return () => {
      delete desktopWin.__agentesNavigate;
    };
  }, [navigate]);

  const debugMode =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1';

  const refreshWorkspace = useCallback(async (): Promise<WorkspaceResponse | null> => {
    try {
      const data = await api.getWorkspace();
      setWorkspace(data);
      setLoadError(null);
      return data;
    } catch (err) {
      const friendly = toFriendlyNetworkError(err);
      setLoadError(friendly.message);
      triggerToast(friendly.message, 'error');
      return null;
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    void refreshWorkspace();
    const onFocusOrOnline = () => {
      void refreshWorkspace();
    };
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);
    return () => {
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
    };
  }, [refreshWorkspace]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#ffffff' : '#0b0b0c');
  }, [theme]);

  useEffect(() => {
    const captureBeforeFlip = () => {
      if (prefersReducedMotion()) {
        prevFlipSnapshotRef.current = null;
        return;
      }
      const inner = headerInnerRef.current;
      const pill = headerPillRef.current;
      if (!inner || !pill) {
        prevFlipSnapshotRef.current = null;
        return;
      }
      const items = new Map<Element, DOMRect>();
      inner.querySelectorAll('[data-flip-item]').forEach((node) => {
        const rect = node.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          items.set(node, rect);
        }
      });
      prevFlipSnapshotRef.current = {
        pill: pill.getBoundingClientRect(),
        items,
      };
    };

    const sync = () => {
      const next = window.scrollY > (scrolledRef.current ? 20 : 44);
      if (next !== scrolledRef.current) {
        captureBeforeFlip();
        scrolledRef.current = next;
        setScrolled(next);
      }
    };
    window.addEventListener('scroll', sync, { passive: true });
    sync();
    return () => window.removeEventListener('scroll', sync);
  }, [routeUrl]);

  useLayoutEffect(() => {
    const routePathNow = routeUrl.split('?')[0].split('#')[0] || '/';
    const isHomeNow =
      !routePathNow.startsWith('/workspace') &&
      !routePathNow.startsWith('/updates') &&
      !routePathNow.startsWith('/deck');

    for (const anim of activeFlipAnimsRef.current) {
      anim.cancel();
    }
    activeFlipAnimsRef.current = [];

    if (!wasHeaderMountedRef.current) {
      wasHeaderMountedRef.current = true;
      prevFlipSnapshotRef.current = null;
      return;
    }

    const snap = prevFlipSnapshotRef.current;
    prevFlipSnapshotRef.current = null;

    if (!isHomeNow || !snap || prefersReducedMotion()) {
      return;
    }

    const inner = headerInnerRef.current;
    const pill = headerPillRef.current;
    if (!inner || !pill || typeof pill.animate !== 'function') {
      return;
    }

    const easing = 'cubic-bezier(0.22, 1, 0.36, 1)';
    const pillDuration = scrolled ? 680 : 560;
    const itemDuration = scrolled ? 640 : 520;

    const nextPill = pill.getBoundingClientRect();
    if (nextPill.width > 0 && snap.pill.width > 0) {
      const sx = snap.pill.width / nextPill.width;
      const sy = snap.pill.height / Math.max(1, nextPill.height);
      const dx = snap.pill.left + snap.pill.width / 2 - (nextPill.left + nextPill.width / 2);
      const dy = snap.pill.top + snap.pill.height / 2 - (nextPill.top + nextPill.height / 2);
      const pillAnim = pill.animate(
        [
          {
            transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`,
            opacity: scrolled ? 0.35 : 0.92,
          },
          {
            transform: 'translate3d(0, 0, 0) scale(1, 1)',
            opacity: scrolled ? 1 : 0,
          },
        ],
        {
          duration: pillDuration,
          easing,
          fill: 'backwards',
        },
      );
      activeFlipAnimsRef.current.push(pillAnim);
    }

    let flipIdx = 0;
    inner.querySelectorAll('[data-flip-item]').forEach((node) => {
      if (!(node instanceof HTMLElement) || typeof node.animate !== 'function') return;
      const prev = snap.items.get(node);
      if (!prev) return;
      const next = node.getBoundingClientRect();
      if (next.width === 0 || next.height === 0) return;
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
      const itemAnim = node.animate(
        [
          { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        {
          duration: itemDuration,
          delay: flipIdx * 14,
          easing,
          fill: 'backwards',
        },
      );
      flipIdx += 1;
      activeFlipAnimsRef.current.push(itemAnim);
    });
  }, [scrolled, routeUrl]);

  useEffect(() => {
    const el = footerRef.current;
    if (!el) return;
    if (prefersReducedMotion()) {
      setFooterInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setFooterInView(true);
        }
      },
      { threshold: 0.16 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [routeUrl]);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 768 && mobileNavOpen) {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, [mobileNavOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileNavOpen) {
        setMobileNavOpen(false);
        menuToggleRef.current?.focus();
      }
      const activeEl = document.activeElement;
      const tag = activeEl?.tagName;
      const isEditing =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (activeEl instanceof HTMLElement && activeEl.isContentEditable);
      if (
        (e.key === 'd' || e.key === 'D') &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !drawerOpen &&
        !isEditing &&
        !document.querySelector('.ws-cmdk-dialog, [role="dialog"]')
      ) {
        setDrawerTab('epics');
        setDrawerOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileNavOpen, drawerOpen]);

  function openDocs(tab: DrawerTab = 'epics') {
    setDrawerTab(tab);
    setDrawerOpen(true);
    setMobileNavOpen(false);
  }

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try {
      localStorage.setItem('ergo-theme-override', next);
    } catch {
      // Optional preference storage
    }
  }

  async function handleRunChat(payload: {
    agentHandle: string;
    prompt: string;
    channelId?: string;
    actorId?: string;
  }): Promise<boolean> {
    setChatBusy(true);
    setStreamState({
      agentHandle: payload.agentHandle,
      prompt: payload.prompt,
      statusLabel: `${payload.agentHandle} is routing your task across verified compute...`,
      steps: [],
    });
    try {
      const turn = await api.runDemoChatStream(payload, {
        onThinking: (handle, label) => {
          setStreamState((prev) => ({
            agentHandle: handle,
            prompt: payload.prompt,
            statusLabel: label,
            steps: prev?.steps ?? [],
          }));
        },
        onStep: (step) => {
          setStreamState((prev) => ({
            agentHandle: prev?.agentHandle ?? payload.agentHandle,
            prompt: payload.prompt,
            statusLabel: `Executing step ${step.step}: ${step.detail}`,
            steps: [...(prev?.steps ?? []), step],
          }));
        },
      });
      setActiveTurn(turn);
      await refreshWorkspace();
      triggerToast(`Saved verified update ${turn.receipt.id}`, 'success');
      return true;
    } catch (err) {
      const friendly = toFriendlyNetworkError(err);
      triggerToast(friendly.message, 'error');
      return false;
    } finally {
      setStreamState(null);
      setChatBusy(false);
    }
  }

  async function handleRunPrompt(agentHandle: string, prompt: string) {
    await handleRunChat({ agentHandle, prompt });
  }

  async function handleApproveCheckpoint(
    checkpoint: ApprovalCheckpoint,
    decision: 'approved' | 'rejected',
    reviewerId = 'usr_harry',
  ): Promise<boolean> {
    setApproveBusy(true);
    try {
      const res = await api.approveCheckpoint(checkpoint.id, {
        decision,
        reviewerId,
        expectedPayloadHash: checkpoint.payloadSha256,
      });
      await refreshWorkspace();
      triggerToast(`Release ${res.checkpoint.status}. Signed receipt ${res.receipt.id}`, 'success');
      return true;
    } catch (err) {
      const friendly = toFriendlyNetworkError(err);
      triggerToast(friendly.message, 'error');
      return false;
    } finally {
      setApproveBusy(false);
    }
  }

  async function handleApprove(checkpoint: ApprovalCheckpoint, decision: 'approved' | 'rejected') {
    await handleApproveCheckpoint(checkpoint, decision, 'usr_harry');
  }

  async function handleStageCheckpoint(payload?: {
    title?: string;
    channelId?: string;
    actorId?: string;
  }): Promise<ApprovalCheckpoint | null> {
    setStageBusy(true);
    try {
      const res = await api.stageCheckpoint(payload);
      await refreshWorkspace();
      triggerToast(
        `Staged pending checkpoint ${res.checkpoint.id} signed by @lia`,
        'success',
      );
      return res.checkpoint;
    } catch (err) {
      const friendly = toFriendlyNetworkError(err);
      triggerToast(friendly.message, 'error');
      return null;
    } finally {
      setStageBusy(false);
    }
  }

  function handleBetaJoined(count: number) {
    setBetaJoined(true);
    triggerToast('Waitlist spot saved on the Rust ledger.', 'success');
    try {
      localStorage.setItem('ergo-beta-joined-v1', 'true');
    } catch {
      // In-memory state stays intact
    }
    setWorkspace((prev) => (prev ? { ...prev, waitlistCount: count } : prev));
  }

  const routePath = routeUrl.split('?')[0].split('#')[0] || '/';
  const isWorkspaceRoute = routePath === '/workspace' || routePath.startsWith('/workspace/');
  const isUpdatesRoute = routePath === '/updates' || routePath.startsWith('/updates/');
  const isDeckRoute = routePath === '/deck' || routePath.startsWith('/deck/');
  const activeCheckpoint = workspace?.approvals[0] ?? null;
  const pendingApprovalCount = (workspace?.approvals ?? []).filter(
    (item) => item.status === 'pending',
  ).length;
  const teamTotalCount = (workspace?.teamMembers.length ?? 12) + (workspace?.agents.length ?? 4);

  return (
    <div className="ergo-app-shell">
      {isWorkspaceRoute ? (
        <WorkspaceView
          workspace={workspace}
          loading={loadingWorkspace}
          loadError={loadError}
          theme={theme}
          onToggleTheme={toggleTheme}
          onNavigate={navigate}
          onOpenDocs={openDocs}
          onNotify={triggerToast}
          onRefreshWorkspace={refreshWorkspace}
          activeTurn={activeTurn}
          streamState={{
            thinking: Boolean(streamState),
            agentHandle: streamState?.agentHandle ?? '@ada',
            label: streamState?.statusLabel ?? '',
            steps: streamState?.steps ?? [],
          }}
          chatBusy={chatBusy}
          onRunChat={handleRunChat}
          approvalBusy={approveBusy}
          onApproveCheckpoint={handleApproveCheckpoint}
          stageBusy={stageBusy}
          onStageCheckpoint={handleStageCheckpoint}
        />
      ) : isUpdatesRoute ? (
        <UpdatesView
          theme={theme}
          onToggleTheme={toggleTheme}
          onNavigate={navigate}
          onOpenDocs={openDocs}
          pendingApprovalCount={pendingApprovalCount}
        />
      ) : isDeckRoute ? (
        <DeckView
          theme={theme}
          onToggleTheme={toggleTheme}
          onNavigate={navigate}
        />
      ) : (
        <>
          {/* Sticky capsule header */}
          <header className={`site-header ${scrolled ? 'is-scrolled' : ''}`}>
            <div className="header-inner" ref={headerInnerRef}>
              <div className="site-header-pill" ref={headerPillRef} aria-hidden="true" />
              <a
                href="/"
                className="brand-link"
                data-flip-item
                aria-label="Dopa home"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <ErgoIconMark size={28} />
                <span className="brand-wordmark">dopa</span>
              </a>

              <nav className="desktop-nav" aria-label="Primary sections">
                <a href="#how-it-works" data-flip-item>How it works</a>
                <a href="#verify" data-flip-item>Verify</a>
                <a href="#platform" data-flip-item>Markets</a>
                <a
                  href="/deck"
                  data-flip-item
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/deck');
                  }}
                >
                  Deck
                </a>
                <a
                  href="/updates"
                  data-flip-item
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/updates');
                  }}
                >
                  Updates
                </a>
                <button
                  type="button"
                  className="header-docs-btn"
                  data-flip-item
                  onClick={() => openDocs('epics')}
                >
                  Docs
                </button>
              </nav>

              <div className="header-actions">
                <button
                  type="button"
                  className="icon-btn"
                  data-flip-item
                  onClick={toggleTheme}
                  aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
                  title="Toggle contrast theme"
                >
                  {theme === 'dark' ? (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="4" />
                      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
                    </svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                    </svg>
                  )}
                </button>

                <a
                  href="/workspace"
                  className="header-cta-pill"
                  data-flip-item
                  data-testid="nav-open-workspace"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/workspace');
                  }}
                >
                  <span className="header-cta-label-full">Open Workspace ↗</span>
                  <span className="header-cta-label-compact">Workspace ↗</span>
                </a>

                <button
                  ref={menuToggleRef}
                  type="button"
                  className="icon-btn menu-toggle"
                  data-flip-item
                  aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
                  aria-expanded={mobileNavOpen}
                  onClick={() => setMobileNavOpen((v) => !v)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    {mobileNavOpen ? (
                      <path d="M18 6 6 18M6 6l12 12" />
                    ) : (
                      <path d="M4 7h16M4 17h16" />
                    )}
                  </svg>
                </button>
              </div>
            </div>
          </header>

          <ErgoScrollTraveler />

          {mobileNavOpen && (
            <nav className="mobile-menu" aria-label="Mobile navigation">
              <button type="button" onClick={() => navigate('/workspace?view=markets')}>
                Open Market Desk ↗
              </button>
              <a href="#how-it-works" onClick={() => setMobileNavOpen(false)}>How it works</a>
              <a href="#verify" onClick={() => setMobileNavOpen(false)}>Verify</a>
              <a href="#platform" onClick={() => setMobileNavOpen(false)}>Markets</a>
              <button type="button" onClick={() => navigate('/deck')}>Pitch Deck</button>
              <button type="button" onClick={() => navigate('/updates')}>Updates</button>
              <button type="button" className="mobile-docs-btn" onClick={() => openDocs('epics')}>
                Docs
              </button>
            </nav>
          )}

          <main id="top">
            {/* Hero Section */}
            <section className="hero" aria-label="Dopa Agentic Markets introduction">
              <div className="hero-content">
                <h1 className="hero-title" data-hero-enter="0">
                  <span>Meet</span>
                  <button
                    type="button"
                    className="hero-mascot-slot"
                    data-hero-mascot-slot
                    aria-label="Greet Dopa companion"
                    onClick={() => setHeroPoseSignal((n) => n + 1)}
                  >
                    <ErgoMascot size="100%" reactionSignal={heroPoseSignal} celebrateOnEvent />
                  </button>
                  <span>Dopa</span>
                </h1>

                <p className="hero-subtitle" data-hero-enter="1">
                  Autonomous market agents with ENS risk limits, Uniswap v4 hooks, Hedera HCS proofs, and Tachi x402 payments.
                </p>

                <div className="hero-enter-wrap" data-hero-enter="2">
                  <BetaForm
                    idPrefix="hero"
                    joined={betaJoined}
                    waitlistCount={workspace?.waitlistCount ?? 0}
                    onSuccess={handleBetaJoined}
                  />
                </div>

                <div className="hero-launch-strip" data-hero-enter="3" role="navigation" aria-label="Workspace quick launch">
                  <button
                    type="button"
                    className="hero-launch-pill is-primary"
                    onClick={() => navigate('/workspace?view=markets')}
                  >
                    <span>Open Market Desk ↗</span>
                  </button>
                  <button
                    type="button"
                    className="hero-launch-pill"
                    onClick={() => navigate('/workspace?view=approvals')}
                  >
                    <span>Approvals Queue</span>
                    {pendingApprovalCount > 0 && (
                      <span className="hero-launch-badge">{pendingApprovalCount}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    className="hero-launch-pill"
                    onClick={() => navigate('/deck')}
                  >
                    <span>Pitch Deck (8 slides)</span>
                  </button>
                  <button
                    type="button"
                    className="hero-launch-pill"
                    onClick={() => navigate('/workspace?view=team')}
                  >
                    <span>Agents &amp; Desk ({teamTotalCount})</span>
                  </button>
                </div>

                <div className="hero-secondary-row" data-hero-enter="4">
                  <a className="ghost-link" href="#how-it-works">
                    See live workflow ↗
                  </a>
                  <button
                    type="button"
                    className="ghost-link"
                    onClick={() => openDocs('proof')}
                  >
                    {workspace
                      ? `${workspace.signedReceiptCount} signed actions verified`
                      : 'Inspect signed actions'}
                  </button>
                </div>

                {loadError && (
                  <p className="beta-status is-error" role="alert" style={{ marginTop: 18 }}>
                    {loadError}
                  </p>
                )}
              </div>
            </section>

            {/* Stage 1: Conversation & Live Sandbox */}
            <StorySection
              activeTurn={activeTurn}
              streamState={streamState}
              busy={chatBusy}
              onRunPrompt={handleRunPrompt}
              onOpenProof={() => openDocs('proof')}
              onNavigate={navigate}
            />

            {/* Stage 2: Exact Payload Verification & Hold-to-Approve */}
            <VerifySection
              checkpoint={activeCheckpoint}
              busy={approveBusy}
              onApprove={handleApprove}
              onOpenProof={() => openDocs('proof')}
              onNavigate={navigate}
            />

            {/* 7-Card Bento Platform Showcase */}
            {workspace && (
              <BentoSection
                workspace={workspace}
                onOpenProof={() => openDocs('proof')}
                onNavigate={navigate}
              />
            )}

            {/* Team Channels & Private/Guest Isolation */}
            {workspace && <RoomsSection channels={workspace.channels} onNavigate={navigate} />}
          </main>

          {/* Signature Pumpy Peeking Mascot Footer */}
          <footer
            id="contact"
            ref={footerRef}
            className={`site-footer ${footerInView ? 'is-inview' : ''}`}
            data-inview={footerInView ? 'true' : 'false'}
          >
            <div className="footer-character" aria-hidden="true">
              <ErgoMascot size="100%" interactive={false} celebrateOnEvent />
            </div>

            <div className={`footer-messages ${footerInView ? 'is-visible' : ''}`} aria-hidden="true">
              <p className="footer-bubble">Self-sustaining on Hedera.</p>
              <p className="footer-bubble footer-bubble-followup">
                Guarded by ENS &amp; Uniswap v4.
              </p>
            </div>

            <div className="footer-content">
              <a
                href="/"
                className="footer-lockup"
                aria-label="Back to top"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <ErgoWordmark variant="lockup" />
              </a>

              <p>
                Built for ETHGlobal Agentic Markets on the ErgoBot continuity foundation. Autonomous market execution backed by ENS limits, Uniswap v4 hooks, Tachi x402, and Hedera HCS.
              </p>

              <BetaForm
                idPrefix="footer"
                joined={betaJoined}
                waitlistCount={workspace?.waitlistCount ?? 0}
                onSuccess={handleBetaJoined}
              />

              <div style={{ marginTop: 28, display: 'flex', gap: 18, flexWrap: 'wrap' }}>
                <button type="button" className="ghost-link" onClick={() => navigate('/workspace?view=markets')}>
                  Market Desk ↗
                </button>
                <button type="button" className="ghost-link" onClick={() => navigate('/deck')}>
                  Pitch Deck
                </button>
                <button type="button" className="ghost-link" onClick={() => navigate('/updates')}>
                  Updates
                </button>
                <button type="button" className="ghost-link" onClick={() => openDocs('epics')}>
                  Specs
                </button>
                <button type="button" className="ghost-link" onClick={() => openDocs('proof')}>
                  Receipts
                </button>
              </div>
            </div>
          </footer>
        </>
      )}

      <DocsDrawer
        open={drawerOpen}
        initialTab={drawerTab}
        teamMembers={workspace?.teamMembers ?? []}
        onClose={() => setDrawerOpen(false)}
        onLedgerChanged={() => void refreshWorkspace()}
      />

      {toast && (
        <div
          key={toast.id}
          className={`beta-toast ${isWorkspaceRoute ? 'is-workspace' : ''} ${
            toast.tone === 'error'
              ? 'is-error'
              : toast.tone === 'info'
                ? 'is-info'
                : 'is-success'
          }`}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
          data-testid="status-toast"
          data-tone={toast.tone}
        >
          <span className="beta-toast-dot" aria-hidden="true" />
          <span className="beta-toast-text">{toast.message}</span>
          <button
            type="button"
            className="beta-toast-close"
            aria-label="Dismiss notification"
            onClick={dismissToast}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {debugMode && workspace && (
        <div className="debug-banner" data-testid="debug-telemetry">
          {theme} | receipts: {workspace.signedReceiptCount} | checkpoint: {activeCheckpoint?.status ?? 'none'}
        </div>
      )}
    </div>
  );
}
export default App;
