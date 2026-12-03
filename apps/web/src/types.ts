export interface AgentProfile {
  id: string;
  handle: string;
  name: string;
  role: string;
  status: string;
  model: string;
  provider: string;
  computeTarget: string;
  accentHex: string;
  seed: number;
  summary: string;
}

export interface TeamMember {
  id: string;
  name: string;
  title: string;
  role: string;
  status: string;
}

export interface ChannelMessage {
  id: string;
  authorName: string;
  authorHandle: string;
  authorKind: string;
  body: string;
  createdAt: string;
  receiptId: string | null;
  steps?: ActionStepPreview[];
}

export interface ChannelRoom {
  id: string;
  name: string;
  visibility: string;
  summary: string;
  isolationNote: string;
  activeAgent: string;
  members: string[];
  messages: ChannelMessage[];
}

export interface ApprovalCheckpoint {
  id: string;
  channelId: string;
  agentHandle: string;
  title: string;
  summary: string;
  targetAccount: string;
  toolName: string;
  diffPreview: string[];
  payloadArgs: Record<string, unknown>;
  payloadSha256: string;
  status: string;
  reviewerName: string | null;
  resolvedAt: string | null;
  receiptId: string | null;
}

export interface DialCategory {
  id: string;
  label: string;
  shortLabel: string;
  current: number;
  goal: number;
  unit: string;
}

export interface TelemetryDial {
  totalRuns: number;
  goalRuns: number;
  verifiedSharePct: number;
  activeDays: number;
  dailySpendUsd: number;
  spendDeltaLabel: string;
  weeklyRunBars: number[];
  heatmapCells: number[];
  latencySeriesMs: number[];
  categories: DialCategory[];
}

export interface BentoNotification {
  id: string;
  agentHandle: string;
  title: string;
  subtitle: string;
  relativeTime: string;
  kind: string;
}

export interface ComputeNodeSummary {
  id: string;
  hostname: string;
  mode: string;
  inboundPorts: number;
  status: string;
  cpuSummary: string;
  region: string;
}

export interface PortableSkillEntry {
  slug: string;
  sha256: string;
  summary: string;
}

export interface WorkspaceResponse {
  orgName: string;
  orgHandle: string;
  agents: AgentProfile[];
  teamMembers: TeamMember[];
  channels: ChannelRoom[];
  approvals: ApprovalCheckpoint[];
  telemetry: TelemetryDial;
  notifications: BentoNotification[];
  computeNode: ComputeNodeSummary;
  portableSkills: PortableSkillEntry[];
  waitlistCount: number;
  signedReceiptCount: number;
  headHash: string;
}

export interface ReceiptEnvelope {
  v: number;
  alg: string;
  orgId: string;
  actorId: string;
  actorName: string;
  actorKind: string;
  actionType: string;
  summary: string;
  epicRef: string;
  targetRef: string;
  payloadHash: string;
  prevHash: string;
  createdAt: string;
}

export interface SignedReceipt {
  id: string;
  sequence: number;
  envelope: ReceiptEnvelope;
  receiptHash: string;
  signatureHex: string;
  signaturePreview: string;
  publicKeyHex: string;
  keyFingerprint: string;
  causalParentId: string | null;
}

export interface ReceiptFailure {
  sequence: number;
  receiptId: string;
  field: string;
  reason: string;
}

export interface ChainVerificationReport {
  valid: boolean;
  algorithm: string;
  totalReceipts: number;
  verifiedReceipts: number;
  headHash: string;
  verifiedAt: string;
  failures: ReceiptFailure[];
}

export interface ActionStepPreview {
  step: string;
  detail: string;
  owner: string;
  timing: string;
}

export interface DemoChatResponse {
  turnId: string;
  agentHandle: string;
  channelId: string;
  prompt: string;
  replyTitle: string;
  replySummary: string;
  steps: ActionStepPreview[];
  receipt: SignedReceipt;
  telemetry: TelemetryDial;
}

export interface ApproveCheckpointResponse {
  checkpoint: ApprovalCheckpoint;
  receipt: SignedReceipt;
  telemetry: TelemetryDial;
}

export interface StageCheckpointResponse {
  checkpoint: ApprovalCheckpoint;
  receipt: SignedReceipt;
}

export interface EpicSpec {
  id: string;
  title: string;
  scopeArea: string;
  phase: string;
  baselineStatus: string;
  goalLinks: string[];
  capabilities: string[];
  acceptanceCriteria: string[];
  summary: string;
}

export interface QualityBarItem {
  id: string;
  dimension: string;
  threshold: string;
  metricLink: string;
  criterion: string;
}

export interface DocsEpicsResponse {
  productName: string;
  epics: EpicSpec[];
  qualityBar: QualityBarItem[];
}

export interface DecisionItem {
  id: string;
  title: string;
  category: string;
  proposal: string;
  status: string;
  ownerNote: string;
  updatedAt: string;
}

export interface DocsDecisionsResponse {
  lockedCount: number;
  totalCount: number;
  decisions: DecisionItem[];
}

export interface UpdateDecisionResponse {
  decision: DecisionItem;
  lockedCount: number;
  totalCount: number;
  receipt: SignedReceipt;
}

export interface UpdateEntry {
  version: string;
  date: string;
  title: string;
  highlight: string;
  architecture: string;
  items: string[];
}

export interface DocsUpdatesResponse {
  updates: UpdateEntry[];
}

export interface WaitlistResponse {
  accepted: boolean;
  alreadyJoined: boolean;
  waitlistCount: number;
  receipt: SignedReceipt | null;
}

export interface TamperCheckResponse {
  canonicalReport: ChainVerificationReport;
  tamperedReport: ChainVerificationReport;
  mutatedReceiptId: string;
  mutatedField: string;
  explanation: string;
}

export interface LedgerInspectResponse {
  report: ChainVerificationReport;
  receipts: SignedReceipt[];
}

export interface ErgoBundleExport {
  format: string;
  exportedAt: string;
  orgName: string;
  secretsIncluded: boolean;
  agentCount: number;
  receiptCount: number;
  headHash: string;
  blueprints: AgentProfile[];
  skills: { slug: string; sha256: string; summary: string }[];
  receipts: SignedReceipt[];
}

export interface StaffDevice {
  id: string;
  label: string;
  kind: string;
  locationTarget: string;
  connected: boolean;
  daemonWithoutApp: boolean;
}

export interface JournalStep {
  index: number;
  label: string;
  completed: boolean;
  completedAt: string | null;
}

export interface SessionAddon {
  name: string;
  kind: string;
  approved: boolean;
}

export interface ClientEncryptedEnvelope {
  cipher: string;
  orgKeyId: string;
  ciphertextB64: string;
  payloadSha256: string;
  operatorReadable: boolean;
}

export interface PrTestResult {
  suite: string;
  passed: number;
  total: number;
  status: string;
}

export interface DraftPullRequestSummary {
  number: number;
  url: string;
  branch: string;
  isDraft: boolean;
  whatChanged: string;
  tests: PrTestResult[];
}

export interface StaffSession {
  id: string;
  title: string;
  codingAgent: string;
  agentLoginMode: string;
  location: string;
  controllingDeviceId: string;
  watchingDeviceIds: string[];
  status: string;
  statusReason: string;
  currentStepIndex: number;
  lastCompletedStep: string;
  journalSteps: JournalStep[];
  wipBranch: string;
  uncommittedFiles: string[];
  conversationSummary: string;
  memoryItems: string[];
  terminalHistory: string[];
  skills: SessionAddon[];
  mcpServers: SessionAddon[];
  secretsSource: string;
  secretsTransferred: boolean;
  encryptedEnvelope: ClientEncryptedEnvelope;
  handoffCount: number;
  issueId: string | null;
  draftPr: DraftPullRequestSummary | null;
  updatedAt: string;
}

export interface AlwaysWarrantGrant {
  id: string;
  actionKey: string;
  label: string;
  addedBy: string;
  addedAt: string;
}

export interface AgentPass {
  allowedTools: string[];
  allowedCommands: string[];
  allowedPaths: string[];
  networkAllowlist: string[];
  allowedSecrets: string[];
  budgetLimitUsd: number;
  budgetUsedUsd: number;
  expiresAt: string;
  alwaysWarrantGrants: AlwaysWarrantGrant[];
}

export interface WarrantRequest {
  id: string;
  sessionId: string;
  actionKey: string;
  title: string;
  toolName: string;
  target: string;
  reason: string;
  isWrite: boolean;
  status: string;
  scope: string;
  notifiedMobile: boolean;
  notifiedDesktop: boolean;
  requestedAt: string;
  expiresAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  agentFeedback: string | null;
  receiptId: string | null;
}

export interface PluginRuntimeStatus {
  activePolicyPlugin: string;
  availablePolicyPlugins: string[];
  policyReachable: boolean;
  activeVerifiabilityPlugin: string;
  availableVerifiabilityPlugins: string[];
  activeTrackerPlugin: string;
  activeGitHostPlugin: string;
}

export interface IssueToPrRun {
  issueId: string;
  title: string;
  sessionId: string;
  linearStatus: string;
  location: string;
  branchName: string;
  draftPr: DraftPullRequestSummary;
  linearOutcomeComment: string;
  outcome: string;
  createdAt: string;
}

export interface BuiltInRoleConfig {
  roleId: string;
  name: string;
  enabled: boolean;
  preferredLocation: string;
  preselectedAlwaysOnMac: boolean;
  runs: IssueToPrRun[];
}

export interface PlanTierOption {
  id: string;
  name: string;
  priceLabel: string;
  includedSummary: string;
  cloudHours: number;
}

export interface PlanUsageSummary {
  activePlan: string;
  ownMachineSessions: string;
  cloudHoursLimit: number;
  cloudHoursUsed: number;
  cloudHoursRemaining: number;
  overageRateLabel: string;
  cloudModelAccess: string;
  consumerLoginCloudBlocked: boolean;
  tiers: PlanTierOption[];
}

export interface StaffOverviewResponse {
  devices: StaffDevice[];
  sessions: StaffSession[];
  pass: AgentPass;
  warrants: WarrantRequest[];
  plugins: PluginRuntimeStatus;
  builtInRole: BuiltInRoleConfig;
  plan: PlanUsageSummary;
  orgPublicKeyHex: string;
  orgKeyFingerprint: string;
}

export interface CreateStaffSessionResponse {
  created: boolean;
  requiresCloudConsent: boolean;
  promptMessage: string | null;
  session: StaffSession | null;
  receipt: SignedReceipt | null;
}

export interface PolicyCheckResponse {
  decision: string;
  allowed: boolean;
  held: boolean;
  message: string;
  warrant: WarrantRequest | null;
  receipt: SignedReceipt;
}

export interface TaskEvidencePack {
  format: string;
  exportedAt: string;
  orgId: string;
  orgName: string;
  orgPublicKeyHex: string;
  orgKeyFingerprint: string;
  signatureAlgorithm: string;
  verifiabilityPlugin: string;
  sessionId: string;
  sessionTitle: string;
  taskOutcome: string;
  outcomeReason: string;
  secretsIncluded: boolean;
  operatorReadablePlaintext: boolean;
  encryptedEnvelope: ClientEncryptedEnvelope;
  auditEntries: SignedReceipt[];
  packPayloadHash: string;
  orgSignatureHex: string;
}

export interface EvidencePackVerifyResponse {
  valid: boolean;
  offlineReady: boolean;
  signatureValid: boolean;
  hashChainReport: ChainVerificationReport;
  secretLeakDetected: boolean;
  reason: string;
}

export interface EnsPolicyTextRecords {
  autoApproveUsd: number;
  maxNotionalUsd: number;
  maxSlippageBps: number;
  maxDailyDrawdownPct: number;
  cooldownSecs: number;
  paused: boolean;
  allowedVenues: string[];
}

export interface EnsAgentRecord {
  ensName: string;
  agentHandle: string;
  role: string;
  resolverAddress: string;
  erc8004AgentId: string;
  namehashHex: string;
  policy: EnsPolicyTextRecords;
  textRecords: Record<string, string>;
  updatedAt: string;
}

export interface HederaHcsAnchor {
  topicId: string;
  sequenceNumber: number;
  consensusTimestamp: string;
  runningHash: string;
  receiptHash: string;
  actionType: string;
  mirrorNodeUrl: string;
}

export interface HederaTreasurySnapshot {
  accountId: string;
  topicId: string;
  network: string;
  hbarBalance: number;
  htsUsdcBalance: number;
  earnedFeesUsd: number;
  computeSpendUsd: number;
  netMarginUsd: number;
  selfSustaining: boolean;
  runwayHours: number;
  hcsAnchorsCount: number;
  mirrorNodeTopicUrl: string;
}

export interface RiskFirewallVerdict {
  decision: 'AUTO_ALLOW' | 'REQUIRE_HUMAN_HOLD' | 'BLOCKED';
  ruleCode: string;
  reason: string;
  ensName: string | null;
  notionalUsd: number;
  autoApproveUsd: number;
  maxNotionalUsd: number;
  slippageBps: number;
  maxSlippageBps: number;
}

export interface UniswapQuoteResponse {
  quoteId: string;
  pair: string;
  poolVersion: string;
  hookAddress: string;
  spotPrice: number;
  amountInUsd: number;
  expectedOutAmount: number;
  outSymbol: string;
  priceImpactBps: number;
  estimatedGasUsd: number;
  feeTierBps: number;
  verdict: RiskFirewallVerdict;
}

export interface UniswapExecutionRecord {
  id: string;
  pair: string;
  amountUsd: number;
  expectedOutAmount: number;
  outSymbol: string;
  status: string;
  hookAddress: string;
  checkpointId: string | null;
  receiptId: string;
  hcsSequence: number;
  createdAt: string;
}

export interface UniswapStageSwapResponse {
  status: 'executed' | 'pending_approval';
  quote: UniswapQuoteResponse;
  execution: UniswapExecutionRecord | null;
  checkpointId: string | null;
  receipt: SignedReceipt;
  hcsAnchor: HederaHcsAnchor;
}

export interface X402Challenge {
  protocol: string;
  scheme: string;
  network: string;
  signalId: string;
  resource: string;
  amountSats: number;
  amountUsd: number;
  payToTaurusVault: string;
  satvmVerifier: string;
  nonce: string;
  expiresAt: string;
  description: string;
}

export interface X402PaymentReceipt {
  xPaymentToken: string;
  nonce: string;
  signalId: string;
  amountSats: number;
  amountUsd: number;
  taurusVault: string;
  satvmTxHash: string;
  payerEns: string;
  settledAt: string;
  receipt: SignedReceipt;
  hcsAnchor: HederaHcsAnchor;
}

export interface X402SignalPayload {
  signalId: string;
  pair: string;
  bias: string;
  confidencePct: number;
  entryZone: string;
  invalidationStop: string;
  target2r: string;
  tachiBtcOrderflow: string;
  uniswapV4Depth: string;
  generatedAt: string;
}

export interface X402SignalResponse {
  unlocked: boolean;
  paymentScheme: string;
  settledNonce: string;
  signal: X402SignalPayload;
}

export interface MarketStateSnapshot {
  ensRecords: EnsAgentRecord[];
  hederaTreasury: HederaTreasurySnapshot;
  hcsAnchors: HederaHcsAnchor[];
  uniswapExecutions: UniswapExecutionRecord[];
  tachiPaymentsCount: number;
  hookAddress: string;
  activeX402Resource: string;
}
