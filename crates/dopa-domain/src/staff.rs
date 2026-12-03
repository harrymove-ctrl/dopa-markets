use dopa_crypto::{ChainVerificationReport, SignedReceipt};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StaffDevice {
    pub id: String,
    pub label: String,
    pub kind: String,
    pub location_target: String,
    pub connected: bool,
    pub daemon_without_app: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JournalStep {
    pub index: usize,
    pub label: String,
    pub completed: bool,
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionAddon {
    pub name: String,
    pub kind: String,
    pub approved: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClientEncryptedEnvelope {
    pub cipher: String,
    pub org_key_id: String,
    pub ciphertext_b64: String,
    pub payload_sha256: String,
    pub operator_readable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrTestResult {
    pub suite: String,
    pub passed: u32,
    pub total: u32,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DraftPullRequestSummary {
    pub number: u32,
    pub url: String,
    pub branch: String,
    pub is_draft: bool,
    pub what_changed: String,
    pub tests: Vec<PrTestResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StaffSession {
    pub id: String,
    pub title: String,
    pub coding_agent: String,
    pub agent_login_mode: String,
    pub location: String,
    pub controlling_device_id: String,
    pub watching_device_ids: Vec<String>,
    pub status: String,
    pub status_reason: String,
    pub current_step_index: usize,
    pub last_completed_step: String,
    pub journal_steps: Vec<JournalStep>,
    pub wip_branch: String,
    pub uncommitted_files: Vec<String>,
    pub conversation_summary: String,
    pub memory_items: Vec<String>,
    pub terminal_history: Vec<String>,
    pub skills: Vec<SessionAddon>,
    pub mcp_servers: Vec<SessionAddon>,
    pub secrets_source: String,
    pub secrets_transferred: bool,
    pub encrypted_envelope: ClientEncryptedEnvelope,
    pub handoff_count: u32,
    pub issue_id: Option<String>,
    pub draft_pr: Option<DraftPullRequestSummary>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AlwaysWarrantGrant {
    pub id: String,
    pub action_key: String,
    pub label: String,
    pub added_by: String,
    pub added_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AgentPass {
    pub allowed_tools: Vec<String>,
    pub allowed_commands: Vec<String>,
    pub allowed_paths: Vec<String>,
    pub network_allowlist: Vec<String>,
    pub allowed_secrets: Vec<String>,
    pub budget_limit_usd: f64,
    pub budget_used_usd: f64,
    pub expires_at: String,
    pub always_warrant_grants: Vec<AlwaysWarrantGrant>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WarrantRequest {
    pub id: String,
    pub session_id: String,
    pub action_key: String,
    pub title: String,
    pub tool_name: String,
    pub target: String,
    pub reason: String,
    pub is_write: bool,
    pub status: String,
    pub scope: String,
    pub notified_mobile: bool,
    pub notified_desktop: bool,
    pub requested_at: String,
    pub expires_at: String,
    pub decided_by: Option<String>,
    pub decided_at: Option<String>,
    pub agent_feedback: Option<String>,
    pub receipt_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PluginRuntimeStatus {
    pub active_policy_plugin: String,
    pub available_policy_plugins: Vec<String>,
    pub policy_reachable: bool,
    pub active_verifiability_plugin: String,
    pub available_verifiability_plugins: Vec<String>,
    pub active_tracker_plugin: String,
    pub active_git_host_plugin: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IssueToPrRun {
    pub issue_id: String,
    pub title: String,
    pub session_id: String,
    pub linear_status: String,
    pub location: String,
    pub branch_name: String,
    pub draft_pr: DraftPullRequestSummary,
    pub linear_outcome_comment: String,
    pub outcome: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BuiltInRoleConfig {
    pub role_id: String,
    pub name: String,
    pub enabled: bool,
    pub preferred_location: String,
    pub preselected_always_on_mac: bool,
    pub runs: Vec<IssueToPrRun>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlanTierOption {
    pub id: String,
    pub name: String,
    pub price_label: String,
    pub included_summary: String,
    pub cloud_hours: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlanUsageSummary {
    pub active_plan: String,
    pub own_machine_sessions: String,
    pub cloud_hours_limit: f64,
    pub cloud_hours_used: f64,
    pub cloud_hours_remaining: f64,
    pub overage_rate_label: String,
    pub cloud_model_access: String,
    pub consumer_login_cloud_blocked: bool,
    pub tiers: Vec<PlanTierOption>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaffOverviewResponse {
    pub devices: Vec<StaffDevice>,
    pub sessions: Vec<StaffSession>,
    pub pass: AgentPass,
    pub warrants: Vec<WarrantRequest>,
    pub plugins: PluginRuntimeStatus,
    pub built_in_role: BuiltInRoleConfig,
    pub plan: PlanUsageSummary,
    pub org_public_key_hex: String,
    pub org_key_fingerprint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateStaffSessionRequest {
    pub title: String,
    #[serde(default)]
    pub coding_agent: Option<String>,
    #[serde(default)]
    pub origin_device: Option<String>,
    #[serde(default)]
    pub location: Option<String>,
    #[serde(default)]
    pub confirm_cloud: bool,
    #[serde(default)]
    pub model_access: Option<String>,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateStaffSessionResponse {
    pub created: bool,
    pub requires_cloud_consent: bool,
    pub prompt_message: Option<String>,
    pub session: Option<StaffSession>,
    pub receipt: Option<SignedReceipt>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandoffSessionRequest {
    #[serde(default)]
    pub target_location: Option<String>,
    pub target_device_id: String,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionControlInputRequest {
    pub device_id: String,
    pub input: String,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionConnectionRequest {
    pub online: bool,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyCheckRequest {
    pub session_id: String,
    pub action_key: String,
    pub tool_name: String,
    pub target: String,
    pub is_write: bool,
    #[serde(default)]
    pub reason: Option<String>,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyCheckResponse {
    pub decision: String,
    pub allowed: bool,
    pub held: bool,
    pub message: String,
    pub warrant: Option<WarrantRequest>,
    pub receipt: SignedReceipt,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveWarrantRequest {
    pub decision: String,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePassRequest {
    #[serde(default)]
    pub add_network_host: Option<String>,
    #[serde(default)]
    pub remove_network_host: Option<String>,
    #[serde(default)]
    pub remove_always_grant_id: Option<String>,
    #[serde(default)]
    pub budget_limit_usd: Option<f64>,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePluginConfigRequest {
    #[serde(default)]
    pub policy_reachable: Option<bool>,
    #[serde(default)]
    pub active_policy_plugin: Option<String>,
    #[serde(default)]
    pub active_verifiability_plugin: Option<String>,
    #[serde(default)]
    pub cloud_model_access: Option<String>,
    #[serde(default)]
    pub always_on_mac_connected: Option<bool>,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigureRoleRequest {
    pub preferred_location: String,
    #[serde(default)]
    pub enabled: Option<bool>,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssignIssueRequest {
    pub issue_id: String,
    pub title: String,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddSessionAddonRequest {
    pub name: String,
    pub kind: String,
    #[serde(default)]
    pub approved: bool,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskEvidencePack {
    pub format: String,
    pub exported_at: String,
    pub org_id: String,
    pub org_name: String,
    pub org_public_key_hex: String,
    pub org_key_fingerprint: String,
    pub signature_algorithm: String,
    pub verifiability_plugin: String,
    pub session_id: String,
    pub session_title: String,
    pub task_outcome: String,
    pub outcome_reason: String,
    pub secrets_included: bool,
    pub operator_readable_plaintext: bool,
    pub encrypted_envelope: ClientEncryptedEnvelope,
    pub audit_entries: Vec<SignedReceipt>,
    pub pack_payload_hash: String,
    pub org_signature_hex: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidencePackVerifyResponse {
    pub valid: bool,
    pub offline_ready: bool,
    pub signature_valid: bool,
    pub hash_chain_report: ChainVerificationReport,
    pub secret_leak_detected: bool,
    pub reason: String,
}
