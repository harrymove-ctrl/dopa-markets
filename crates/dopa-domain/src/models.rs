use dopa_crypto::{ChainVerificationReport, SignedReceipt};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentProfile {
    pub id: String,
    pub handle: String,
    pub name: String,
    pub role: String,
    pub status: String,
    pub model: String,
    pub provider: String,
    pub compute_target: String,
    pub accent_hex: String,
    pub seed: u64,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TeamMember {
    pub id: String,
    pub name: String,
    pub title: String,
    pub role: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ActionStepPreview {
    pub step: String,
    pub detail: String,
    pub owner: String,
    pub timing: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChannelMessage {
    pub id: String,
    pub author_name: String,
    pub author_handle: String,
    pub author_kind: String,
    pub body: String,
    pub created_at: String,
    pub receipt_id: Option<String>,
    #[serde(default)]
    pub steps: Vec<ActionStepPreview>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChannelRoom {
    pub id: String,
    pub name: String,
    pub visibility: String,
    pub summary: String,
    pub isolation_note: String,
    pub active_agent: String,
    pub members: Vec<String>,
    pub messages: Vec<ChannelMessage>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalCheckpoint {
    pub id: String,
    pub channel_id: String,
    pub agent_handle: String,
    pub title: String,
    pub summary: String,
    pub target_account: String,
    pub tool_name: String,
    pub diff_preview: Vec<String>,
    pub payload_args: serde_json::Value,
    pub payload_sha256: String,
    pub status: String,
    pub reviewer_name: Option<String>,
    pub resolved_at: Option<String>,
    pub receipt_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DialCategory {
    pub id: String,
    pub label: String,
    pub short_label: String,
    pub current: u32,
    pub goal: u32,
    pub unit: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TelemetryDial {
    pub total_runs: u32,
    pub goal_runs: u32,
    pub verified_share_pct: u32,
    pub active_days: u32,
    pub daily_spend_usd: f64,
    pub spend_delta_label: String,
    pub weekly_run_bars: Vec<u32>,
    pub heatmap_cells: Vec<u8>,
    pub latency_series_ms: Vec<u32>,
    pub categories: Vec<DialCategory>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BentoNotification {
    pub id: String,
    pub agent_handle: String,
    pub title: String,
    pub subtitle: String,
    pub relative_time: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ComputeNodeSummary {
    pub id: String,
    pub hostname: String,
    pub mode: String,
    pub inbound_ports: u16,
    pub status: String,
    pub cpu_summary: String,
    pub region: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceResponse {
    pub org_name: String,
    pub org_handle: String,
    pub agents: Vec<AgentProfile>,
    pub team_members: Vec<TeamMember>,
    pub channels: Vec<ChannelRoom>,
    pub approvals: Vec<ApprovalCheckpoint>,
    pub telemetry: TelemetryDial,
    pub notifications: Vec<BentoNotification>,
    pub compute_node: ComputeNodeSummary,
    pub portable_skills: Vec<PortableSkillEntry>,
    pub waitlist_count: usize,
    pub signed_receipt_count: usize,
    pub head_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DemoChatRequest {
    #[serde(default)]
    pub agent_handle: String,
    pub channel_id: Option<String>,
    pub prompt: String,
    pub author_name: Option<String>,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageCheckpointRequest {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub channel_id: Option<String>,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageCheckpointResponse {
    pub checkpoint: ApprovalCheckpoint,
    pub receipt: SignedReceipt,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DemoChatResponse {
    pub turn_id: String,
    pub agent_handle: String,
    pub channel_id: String,
    pub prompt: String,
    pub reply_title: String,
    pub reply_summary: String,
    pub steps: Vec<ActionStepPreview>,
    pub receipt: SignedReceipt,
    pub telemetry: TelemetryDial,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApproveCheckpointRequest {
    pub decision: String,
    pub reviewer_id: String,
    pub expected_payload_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApproveCheckpointResponse {
    pub checkpoint: ApprovalCheckpoint,
    pub receipt: SignedReceipt,
    pub telemetry: TelemetryDial,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EpicSpec {
    pub id: String,
    pub title: String,
    pub scope_area: String,
    pub phase: String,
    pub baseline_status: String,
    pub goal_links: Vec<String>,
    pub capabilities: Vec<String>,
    pub acceptance_criteria: Vec<String>,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QualityBarItem {
    pub id: String,
    pub dimension: String,
    pub threshold: String,
    pub metric_link: String,
    pub criterion: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocsEpicsResponse {
    pub product_name: String,
    pub epics: Vec<EpicSpec>,
    pub quality_bar: Vec<QualityBarItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DecisionItem {
    pub id: String,
    pub title: String,
    pub category: String,
    pub proposal: String,
    pub status: String,
    pub owner_note: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocsDecisionsResponse {
    pub locked_count: usize,
    pub total_count: usize,
    pub decisions: Vec<DecisionItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDecisionRequest {
    pub status: String,
    pub owner_note: Option<String>,
    pub reviewer_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDecisionResponse {
    pub decision: DecisionItem,
    pub locked_count: usize,
    pub total_count: usize,
    pub receipt: SignedReceipt,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateEntry {
    pub version: String,
    pub date: String,
    pub title: String,
    pub highlight: String,
    pub architecture: String,
    pub items: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocsUpdatesResponse {
    pub updates: Vec<UpdateEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaitlistRequest {
    pub email: String,
    pub website: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaitlistResponse {
    pub accepted: bool,
    pub already_joined: bool,
    pub waitlist_count: usize,
    pub receipt: Option<SignedReceipt>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TamperCheckRequest {
    pub receipt_id: Option<String>,
    pub mode: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TamperCheckResponse {
    pub canonical_report: ChainVerificationReport,
    pub tampered_report: ChainVerificationReport,
    pub mutated_receipt_id: String,
    pub mutated_field: String,
    pub explanation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LedgerInspectResponse {
    pub report: ChainVerificationReport,
    pub receipts: Vec<SignedReceipt>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableSkillEntry {
    pub slug: String,
    pub sha256: String,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ErgoBundleExport {
    pub format: String,
    pub exported_at: String,
    pub org_name: String,
    pub secrets_included: bool,
    pub agent_count: usize,
    pub receipt_count: usize,
    pub head_hash: String,
    pub blueprints: Vec<AgentProfile>,
    pub skills: Vec<PortableSkillEntry>,
    pub receipts: Vec<SignedReceipt>,
}
