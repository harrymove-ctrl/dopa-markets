import type {
  ActionStepPreview,
  AgentPass,
  ApproveCheckpointResponse,
  BuiltInRoleConfig,
  CreateStaffSessionResponse,
  DemoChatResponse,
  DocsDecisionsResponse,
  DocsEpicsResponse,
  DocsUpdatesResponse,
  EnsAgentRecord,
  ErgoBundleExport,
  EvidencePackVerifyResponse,
  HederaHcsAnchor,
  HederaTreasurySnapshot,
  IssueToPrRun,
  LedgerInspectResponse,
  MarketStateSnapshot,
  PluginRuntimeStatus,
  PolicyCheckResponse,
  SignedReceipt,
  StaffOverviewResponse,
  StaffSession,
  StageCheckpointResponse,
  TamperCheckResponse,
  TaskEvidencePack,
  UniswapQuoteResponse,
  UniswapStageSwapResponse,
  UpdateDecisionResponse,
  WaitlistResponse,
  WarrantRequest,
  WorkspaceResponse,
  X402Challenge,
  X402PaymentReceipt,
  X402SignalResponse,
} from './types';

export interface StreamTurnCallbacks {
  onThinking?: (agentHandle: string, label: string) => void;
  onStep?: (step: ActionStepPreview) => void;
}

const RETRY_DELAYS_MS = [250, 600];

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function isTransientNetworkError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  if (err instanceof Error) {
    return /failed to fetch|networkerror|load failed|network request failed/i.test(err.message);
  }
  return false;
}

export function toFriendlyNetworkError(err: unknown): Error {
  if (isTransientNetworkError(err)) {
    return new Error('Connection to local Dopa API interrupted. Check the server and try again.');
  }
  if (err instanceof Error) return err;
  return new Error('Unexpected request failure.');
}

async function fetchWithRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  shouldRetry = true,
): Promise<Response> {
  let attempt = 0;
  while (true) {
    try {
      return await fetch(input, init);
    } catch (err) {
      if (shouldRetry && isTransientNetworkError(err) && attempt < RETRY_DELAYS_MS.length) {
        await delay(RETRY_DELAYS_MS[attempt]);
        attempt += 1;
        continue;
      }
      throw toFriendlyNetworkError(err);
    }
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error?.message) message = data.error.message;
    } catch {
      // Fallback to HTTP status message
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getWorkspace: () =>
    fetchWithRetry('/api/workspace').then((r) => parseJson<WorkspaceResponse>(r)),

  runDemoChat: (payload: {
    agentHandle: string;
    prompt: string;
    channelId?: string;
    actorId?: string;
  }) =>
    fetchWithRetry(
      '/api/demo/chat',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<DemoChatResponse>(r)),

  runDemoChatStream: async (
    payload: {
      agentHandle: string;
      prompt: string;
      channelId?: string;
      actorId?: string;
    },
    callbacks: StreamTurnCallbacks = {},
  ): Promise<DemoChatResponse> => {
    const res = await fetchWithRetry(
      '/api/demo/chat/stream',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    );
    if (!res.ok) {
      return parseJson<DemoChatResponse>(res);
    }
    if (!res.body) {
      return api.runDemoChat(payload);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let completed: DemoChatResponse | null = null;

    const processFrame = (frame: string) => {
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const rawLine of frame.split(/\r?\n/)) {
        if (rawLine.startsWith('event:')) {
          eventName = rawLine.slice(6).trim();
        } else if (rawLine.startsWith('data:')) {
          dataLines.push(rawLine.slice(5).trim());
        }
      }
      if (dataLines.length === 0) return;
      const parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
      if (eventName === 'step') {
        if (parsed.phase === 'thinking') {
          callbacks.onThinking?.(
            String(parsed.agentHandle ?? payload.agentHandle),
            String(parsed.label ?? 'Routing task across verified compute...'),
          );
        } else if (parsed.phase === 'step' && parsed.step) {
          callbacks.onStep?.(parsed.step as ActionStepPreview);
        }
      } else if (eventName === 'complete') {
        completed = parsed as unknown as DemoChatResponse;
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (value) {
        buffer += decoder.decode(value, { stream: !done });
        let sep = buffer.indexOf('\n\n');
        while (sep !== -1) {
          const frame = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          if (frame.trim()) processFrame(frame);
          sep = buffer.indexOf('\n\n');
        }
      }
      if (done) {
        if (buffer.trim()) processFrame(buffer);
        break;
      }
    }

    if (!completed) {
      throw new Error('SSE stream finished without a completion payload');
    }
    return completed;
  },

  approveCheckpoint: (
    checkpointId: string,
    payload: { decision: 'approved' | 'rejected'; reviewerId: string; expectedPayloadHash: string },
  ) =>
    fetchWithRetry(
      `/api/demo/approvals/${encodeURIComponent(checkpointId)}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<ApproveCheckpointResponse>(r)),

  stageCheckpoint: (payload: { title?: string; channelId?: string; actorId?: string } = {}) =>
    fetchWithRetry(
      '/api/demo/approvals/stage',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<StageCheckpointResponse>(r)),

  joinWaitlist: (payload: { email: string; website?: string }) =>
    fetchWithRetry(
      '/api/waitlist',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<WaitlistResponse>(r)),

  getEpics: () =>
    fetchWithRetry('/api/docs/epics').then((r) => parseJson<DocsEpicsResponse>(r)),

  getDecisions: () =>
    fetchWithRetry('/api/docs/decisions').then((r) => parseJson<DocsDecisionsResponse>(r)),

  updateDecision: (
    id: string,
    payload: { status: string; ownerNote?: string; reviewerId?: string },
  ) =>
    fetchWithRetry(
      `/api/docs/decisions/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<UpdateDecisionResponse>(r)),

  getUpdates: () =>
    fetchWithRetry('/api/docs/updates').then((r) => parseJson<DocsUpdatesResponse>(r)),

  verifyLedger: () =>
    fetchWithRetry('/api/ledger/verify').then((r) => parseJson<LedgerInspectResponse>(r)),

  simulateTamper: (payload: { receiptId?: string; mode?: 'payload' | 'signature' }) =>
    fetchWithRetry(
      '/api/ledger/tamper-check',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      true,
    ).then((r) => parseJson<TamperCheckResponse>(r)),

  exportBundle: () =>
    fetchWithRetry('/api/ledger/export-bundle').then((r) => parseJson<ErgoBundleExport>(r)),

  getStaffOverview: () =>
    fetchWithRetry('/api/staff/overview').then((r) => parseJson<StaffOverviewResponse>(r)),

  createStaffSession: (payload: {
    title: string;
    codingAgent?: string;
    originDevice?: string;
    location?: string;
    confirmCloud?: boolean;
    modelAccess?: string;
    actorId?: string;
  }) =>
    fetchWithRetry(
      '/api/staff/sessions',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<CreateStaffSessionResponse>(r)),

  handoffStaffSession: (
    sessionId: string,
    payload: { targetLocation?: string; targetDeviceId: string; actorId?: string },
  ) =>
    fetchWithRetry(
      `/api/staff/sessions/${encodeURIComponent(sessionId)}/handoff`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<{ session: StaffSession; receipt: SignedReceipt }>(r)),

  setSessionConnection: (sessionId: string, payload: { online: boolean; actorId?: string }) =>
    fetchWithRetry(
      `/api/staff/sessions/${encodeURIComponent(sessionId)}/connection`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<{ session: StaffSession }>(r)),

  checkStaffPolicy: (payload: {
    sessionId: string;
    actionKey: string;
    toolName: string;
    target: string;
    isWrite: boolean;
    reason?: string;
    actorId?: string;
  }) =>
    fetchWithRetry(
      '/api/staff/policy/check',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<PolicyCheckResponse>(r)),

  resolveStaffWarrant: (
    warrantId: string,
    payload: { decision: string; scope?: string; actorId?: string },
  ) =>
    fetchWithRetry(
      `/api/staff/warrants/${encodeURIComponent(warrantId)}/resolve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<{ warrant: WarrantRequest; receipt: SignedReceipt }>(r)),

  updateStaffPass: (payload: {
    addNetworkHost?: string;
    removeNetworkHost?: string;
    removeAlwaysGrantId?: string;
    budgetLimitUsd?: number;
    actorId?: string;
  }) =>
    fetchWithRetry(
      '/api/staff/pass',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<{ pass: AgentPass; receipt: SignedReceipt }>(r)),

  updateStaffPlugins: (payload: {
    policyReachable?: boolean;
    activePolicyPlugin?: string;
    activeVerifiabilityPlugin?: string;
    cloudModelAccess?: string;
    alwaysOnMacConnected?: boolean;
    actorId?: string;
  }) =>
    fetchWithRetry(
      '/api/staff/plugins',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<{ plugins: PluginRuntimeStatus }>(r)),

  configureStaffRole: (payload: {
    preferredLocation: string;
    enabled?: boolean;
    actorId?: string;
  }) =>
    fetchWithRetry(
      '/api/staff/role',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<{ builtInRole: BuiltInRoleConfig }>(r)),

  assignStaffIssue: (payload: { issueId: string; title: string; actorId?: string }) =>
    fetchWithRetry(
      '/api/staff/role/assign-issue',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<{ run: IssueToPrRun; session: StaffSession }>(r)),

  exportEvidencePack: (sessionId: string) =>
    fetchWithRetry(`/api/staff/sessions/${encodeURIComponent(sessionId)}/evidence-pack`).then(
      (r) => parseJson<TaskEvidencePack>(r),
    ),

  verifyEvidencePack: (pack: TaskEvidencePack) =>
    fetchWithRetry(
      '/api/staff/evidence-pack/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pack),
      },
      false,
    ).then((r) => parseJson<EvidencePackVerifyResponse>(r)),

  getMarketsOverview: () =>
    fetchWithRetry('/api/markets/overview').then((r) => parseJson<MarketStateSnapshot>(r)),

  resolveEnsAgent: (name: string) =>
    fetchWithRetry(`/api/markets/ens/resolve/${encodeURIComponent(name)}`).then((r) =>
      parseJson<EnsAgentRecord>(r),
    ),

  updateEnsPolicy: (
    name: string,
    payload: {
      autoApproveUsd?: number;
      maxNotionalUsd?: number;
      maxSlippageBps?: number;
      maxDailyDrawdownPct?: number;
      cooldownSecs?: number;
      paused?: boolean;
      actorId?: string;
    },
  ) =>
    fetchWithRetry(
      `/api/markets/ens/policy/${encodeURIComponent(name)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) =>
      parseJson<{ record: EnsAgentRecord; receipt: SignedReceipt; hcsAnchor: HederaHcsAnchor }>(r),
    ),

  quoteUniswapSwap: (payload: {
    pair: string;
    amountUsd: number;
    slippageBps: number;
    agentHandle?: string;
    hasStopLoss?: boolean;
    dailyDrawdownPct?: number;
    secondsSinceLastTrade?: number;
  }) =>
    fetchWithRetry(
      '/api/markets/uniswap/quote',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<UniswapQuoteResponse>(r)),

  stageUniswapSwap: (payload: {
    pair: string;
    amountUsd: number;
    slippageBps: number;
    agentHandle?: string;
    actorId?: string;
    hasStopLoss?: boolean;
    dailyDrawdownPct?: number;
    secondsSinceLastTrade?: number;
  }) =>
    fetchWithRetry(
      '/api/markets/uniswap/stage',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<UniswapStageSwapResponse>(r)),

  requestX402Signal: async (
    xPaymentToken?: string,
    signalId = 'btc-orderflow-v1',
  ): Promise<
    | { status: 402; challenge: X402Challenge; rawHeader: string | null }
    | { status: 200; signal: X402SignalResponse }
  > => {
    const headers: Record<string, string> = {};
    if (xPaymentToken) headers['X-PAYMENT'] = xPaymentToken;
    const res = await fetchWithRetry(
      `/api/markets/x402/signal?signalId=${encodeURIComponent(signalId)}`,
      { headers },
      false,
    );
    if (res.status === 402) {
      const challenge = (await res.json()) as X402Challenge;
      return {
        status: 402,
        challenge,
        rawHeader: res.headers.get('X-PAYMENT-REQUIRED'),
      };
    }
    const signal = await parseJson<X402SignalResponse>(res);
    return { status: 200, signal };
  },

  payX402ViaTachi: (payload: {
    nonce: string;
    signalId?: string;
    payerAgent?: string;
    actorId?: string;
  }) =>
    fetchWithRetry(
      '/api/markets/x402/pay',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) => parseJson<X402PaymentReceipt>(r)),

  settleHederaTreasury: (payload: {
    kind: 'fee_earned' | 'compute_spend';
    amountUsd: number;
    memo: string;
    actorId?: string;
  }) =>
    fetchWithRetry(
      '/api/markets/hedera/settle',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      false,
    ).then((r) =>
      parseJson<{
        treasury: HederaTreasurySnapshot;
        anchor: HederaHcsAnchor;
        receipt: SignedReceipt;
      }>(r),
    ),
};
