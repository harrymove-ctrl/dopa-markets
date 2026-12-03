use crate::{sign_and_append, ErgoLedger, LedgerError};
use chrono::Utc;
use dopa_crypto::{
    canonical_json, sha256_hex, verify_detached_hex, verify_receipt_chain, DeterministicIdentity,
    SIGNATURE_ALGORITHM,
};
use dopa_domain::staff::{
    AddSessionAddonRequest, AgentPass, AlwaysWarrantGrant, AssignIssueRequest, BuiltInRoleConfig,
    ConfigureRoleRequest, CreateStaffSessionRequest, CreateStaffSessionResponse,
    DraftPullRequestSummary, EvidencePackVerifyResponse, HandoffSessionRequest, IssueToPrRun,
    JournalStep, PlanUsageSummary, PluginRuntimeStatus, PolicyCheckRequest, PolicyCheckResponse,
    PrTestResult, ResolveWarrantRequest, SessionAddon, SessionConnectionRequest,
    SessionControlInputRequest, StaffDevice, StaffOverviewResponse, StaffSession, TaskEvidencePack,
    UpdatePassRequest, UpdatePluginConfigRequest, WarrantRequest,
};
use dopa_domain::staff_seed::{
    contains_raw_secret, redact_secrets, seal_client_envelope, seed_agent_pass, seed_built_in_role,
    seed_plan_usage, seed_plugin_runtime, seed_staff_devices, seed_staff_sessions, seed_warrants,
};
use serde::{Deserialize, Serialize};
use serde_json::json;

const ORG_KMS_LABEL: &str = "org_commandoss_kms_v1";
const ORG_KMS_NAME: &str = "CommandOSS Organization Signing Key";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StaffPersistedState {
    pub devices: Vec<StaffDevice>,
    pub sessions: Vec<StaffSession>,
    pub pass: AgentPass,
    pub warrants: Vec<WarrantRequest>,
    pub plugins: PluginRuntimeStatus,
    pub built_in_role: BuiltInRoleConfig,
    pub plan: PlanUsageSummary,
}

pub(crate) fn default_staff_state() -> StaffPersistedState {
    let sessions = seed_staff_sessions();
    let built_in_role = seed_built_in_role(&sessions);
    StaffPersistedState {
        devices: seed_staff_devices(),
        sessions,
        pass: seed_agent_pass(),
        warrants: seed_warrants(),
        plugins: seed_plugin_runtime(),
        built_in_role,
        plan: seed_plan_usage(),
    }
}

fn org_kms_identity() -> DeterministicIdentity {
    DeterministicIdentity::from_label(ORG_KMS_LABEL, ORG_KMS_NAME)
}

fn secrets_source_for_location(location: &str) -> &'static str {
    match location {
        "cloud" => "Infisical Cloud Vault",
        "always_on_mac" => "macOS Keychain (Always-on Mac)",
        _ => "macOS Keychain",
    }
}

fn ensure_not_guest(actor_id: Option<&str>, members: &[dopa_domain::models::TeamMember]) -> Result<(String, String), LedgerError> {
    let id = actor_id.unwrap_or("usr_harry");
    let member = members
        .iter()
        .find(|m| m.id == id)
        .ok_or_else(|| LedgerError::NotFound(format!("member {id} not found")))?;
    if member.role == "guest" {
        return Err(LedgerError::Forbidden(
            "external guests cannot modify AI Staff sessions or policy".into(),
        ));
    }
    Ok((member.id.clone(), member.name.clone()))
}

fn is_workspace_path_allowed(target: &str, allowed_paths: &[String]) -> bool {
    let trimmed = target.trim();
    if trimmed.is_empty() || trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return true;
    }
    if trimmed.split(['/', '\\']).any(|seg| seg == "..") {
        return false;
    }
    if !trimmed.starts_with('/') {
        return true;
    }
    allowed_paths.iter().any(|pattern| {
        let prefix = pattern.trim_end_matches("/**").trim_end_matches('/');
        trimmed == prefix || trimmed.starts_with(&format!("{prefix}/"))
    })
}

fn extract_outbound_host(action_key: &str, target: &str) -> Option<String> {
    if let Some(h) = action_key.strip_prefix("network:").or_else(|| action_key.strip_prefix("net:")) {
        let clean = h.trim().trim_start_matches("https://").trim_start_matches("http://");
        let host = clean.split('/').next().unwrap_or(clean).trim().to_ascii_lowercase();
        if !host.is_empty() {
            return Some(host);
        }
    }
    let trimmed = target.trim();
    if let Some(rest) = trimmed.strip_prefix("https://").or_else(|| trimmed.strip_prefix("http://")) {
        let host = rest.split(['/', ':', '?']).next().unwrap_or(rest).trim().to_ascii_lowercase();
        if !host.is_empty() {
            return Some(host);
        }
    }
    None
}

fn pass_allows_action(
    pass: &AgentPass,
    active_warrants: &[&WarrantRequest],
    req: &PolicyCheckRequest,
) -> Result<bool, String> {
    if !is_workspace_path_allowed(&req.target, &pass.allowed_paths) {
        return Err(format!(
            "workspace isolation blocked file access outside workspace: {}",
            req.target
        ));
    }

    let has_warrant_override = |key: &str| {
        active_warrants
            .iter()
            .any(|w| w.action_key.eq_ignore_ascii_case(key))
    };
    let has_always_grant = |key: &str| {
        pass.always_warrant_grants
            .iter()
            .any(|g| g.action_key.eq_ignore_ascii_case(key))
    };

    let outbound_host = extract_outbound_host(&req.action_key, &req.target);
    let net_key = outbound_host.as_ref().map(|h| format!("network:{h}"));
    let net_short_key = outbound_host.as_ref().map(|h| format!("net:{h}"));

    let warrant_overridden = has_warrant_override(&req.action_key)
        || net_key.as_deref().is_some_and(has_warrant_override)
        || net_short_key.as_deref().is_some_and(has_warrant_override);

    if !warrant_overridden
        && let Ok(expiry) = chrono::DateTime::parse_from_rfc3339(&pass.expires_at)
        && expiry.with_timezone(&Utc) <= Utc::now()
    {
        return Ok(false);
    }

    if !warrant_overridden && pass.budget_used_usd >= pass.budget_limit_usd && req.is_write {
        return Ok(false);
    }

    if let Some(host) = outbound_host.as_ref() {
        let host_allowed = pass
            .network_allowlist
            .iter()
            .any(|h| h.eq_ignore_ascii_case(host))
            || warrant_overridden
            || has_always_grant(&req.action_key)
            || net_key.as_deref().is_some_and(has_always_grant)
            || net_short_key.as_deref().is_some_and(has_always_grant);
        if !host_allowed {
            return Ok(false);
        }
        if req.action_key.starts_with("network:") || req.action_key.starts_with("net:") {
            return Ok(true);
        }
    }

    if let Some(secret_ref) = req.action_key.strip_prefix("secret:") {
        let secret_trimmed = secret_ref.trim();
        let granted = warrant_overridden
            || has_always_grant(&req.action_key)
            || (!secret_trimmed.is_empty()
                && secret_trimmed != "use_ungranted"
                && pass.allowed_secrets.iter().any(|s| s == secret_trimmed));
        if !granted {
            return Ok(false);
        }
    }

    if let Some(cmd) = req
        .action_key
        .strip_prefix("cmd:")
        .or_else(|| req.action_key.strip_prefix("command:"))
    {
        let cmd_trimmed = cmd.trim();
        let has_shell_meta = cmd_trimmed
            .chars()
            .any(|c| matches!(c, ';' | '&' | '|' | '`' | '$' | '>' | '<' | '\n' | '\r'));
        let cmd_allowed = warrant_overridden
            || has_always_grant(&req.action_key)
            || (!has_shell_meta
                && pass.allowed_commands.iter().any(|allowed| {
                    cmd_trimmed == allowed || cmd_trimmed.starts_with(&format!("{allowed} "))
                }));
        if !cmd_allowed {
            return Ok(false);
        }
    }

    if matches!(
        req.action_key.as_str(),
        "git:merge_pr" | "git:push_other_branch" | "ci:edit_config" | "secret:use_ungranted"
    ) {
        return Ok(warrant_overridden || has_always_grant(&req.action_key));
    }

    let tool_ok = pass.allowed_tools.iter().any(|t| t == &req.tool_name)
        || warrant_overridden
        || has_always_grant(&req.action_key);
    Ok(tool_ok)
}

impl ErgoLedger {
    pub async fn staff_overview(&self) -> StaffOverviewResponse {
        let s = self.state.read().await;
        let kms = org_kms_identity();
        StaffOverviewResponse {
            devices: s.staff.devices.clone(),
            sessions: s.staff.sessions.clone(),
            pass: s.staff.pass.clone(),
            warrants: s.staff.warrants.clone(),
            plugins: s.staff.plugins.clone(),
            built_in_role: s.staff.built_in_role.clone(),
            plan: s.staff.plan.clone(),
            org_public_key_hex: kms.public_key_hex,
            org_key_fingerprint: kms.key_fingerprint,
        }
    }

    pub async fn create_staff_session(
        &self,
        req: CreateStaffSessionRequest,
    ) -> Result<CreateStaffSessionResponse, LedgerError> {
        let mut s = self.state.write().await;
        let (actor_id, actor_name) = ensure_not_guest(req.actor_id.as_deref(), &s.team_members)?;
        let clean_title = redact_secrets(req.title.trim());
        if clean_title.is_empty() {
            return Err(LedgerError::Validation("session title must not be empty".into()));
        }

        let coding_agent = match req.coding_agent.as_deref().unwrap_or("Claude Code") {
            "Codex" | "codex" => "Codex",
            _ => "Claude Code",
        };
        let origin = req.origin_device.as_deref().unwrap_or("dev_macbook_pro");
        let is_mobile = matches!(origin, "dev_iphone" | "dev_android" | "mobile");
        let always_on_connected = s
            .staff
            .devices
            .iter()
            .any(|d| d.id == "dev_mac_mini" && d.connected);

        let resolved_location = match req.location.as_deref() {
            Some("cloud") => "cloud",
            Some("always_on_mac") => "always_on_mac",
            Some("laptop") => "laptop",
            _ if is_mobile && always_on_connected => "always_on_mac",
            _ if is_mobile && !always_on_connected => {
                if !req.confirm_cloud {
                    return Ok(CreateStaffSessionResponse {
                        created: false,
                        requires_cloud_consent: true,
                        prompt_message: Some(
                            "No always-on Mac is connected. Confirm before spending cloud sandbox hours."
                                .into(),
                        ),
                        session: None,
                        receipt: None,
                    });
                }
                "cloud"
            }
            _ => "laptop",
        };

        if resolved_location == "always_on_mac" && !always_on_connected {
            return Err(LedgerError::Conflict(
                "always-on Mac is currently offline; connect it or choose laptop / cloud".into(),
            ));
        }

        if resolved_location == "cloud" {
            let access = req
                .model_access
                .as_deref()
                .unwrap_or(&s.staff.plan.cloud_model_access);
            if access == "consumer_login" || access == "consumer_subscription" {
                return Err(LedgerError::Validation(
                    "consumer subscription logins cannot be used to run agents in cloud sandboxes; choose zroute or byok_api_key".into(),
                ));
            }
        }

        let controlling_device_id = match resolved_location {
            "always_on_mac" => "dev_mac_mini",
            "cloud" => {
                if is_mobile {
                    origin
                } else {
                    "dev_cloud_sandbox"
                }
            }
            _ => "dev_macbook_pro",
        };
        let watching_device_ids: Vec<String> = s
            .staff
            .devices
            .iter()
            .filter(|d| d.connected && d.id != controlling_device_id && d.kind != "cloud_sandbox")
            .map(|d| d.id.clone())
            .collect();

        let now = Utc::now().to_rfc3339();
        let sess_num = s.staff.sessions.len() + 1;
        let session_id = format!("sess_staff_{sess_num:03}");
        let login_mode = if resolved_location == "cloud" {
            format!("Cloud model gateway ({})", s.staff.plan.cloud_model_access)
        } else {
            "Engineer local CLI login".into()
        };

        let session = StaffSession {
            id: session_id.clone(),
            title: clean_title.clone(),
            coding_agent: coding_agent.into(),
            agent_login_mode: login_mode,
            location: resolved_location.into(),
            controlling_device_id: controlling_device_id.into(),
            watching_device_ids,
            status: "running".into(),
            status_reason: "Running inside sandbox within standing Pass limits".into(),
            current_step_index: 1,
            last_completed_step: "Initialized Restate durable journal and workspace sandbox".into(),
            journal_steps: vec![
                JournalStep {
                    index: 0,
                    label: "Initialize Restate durable journal and sandbox allowlist".into(),
                    completed: true,
                    completed_at: Some(now.clone()),
                },
                JournalStep {
                    index: 1,
                    label: format!("Execute task with {coding_agent}: {clean_title}"),
                    completed: false,
                    completed_at: None,
                },
            ],
            wip_branch: format!("wip/{session_id}"),
            uncommitted_files: vec!["src/lib.rs".into()],
            conversation_summary: format!("Started {coding_agent} session on {resolved_location}."),
            memory_items: vec!["Secrets fetched locally from store; never serialized in handoff.".into()],
            terminal_history: vec![format!("$ {} --session {}", coding_agent.to_lowercase().replace(' ', "-"), session_id)],
            skills: Vec::new(),
            mcp_servers: Vec::new(),
            secrets_source: secrets_source_for_location(resolved_location).into(),
            secrets_transferred: false,
            encrypted_envelope: seal_client_envelope(&clean_title),
            handoff_count: 0,
            issue_id: None,
            draft_pr: None,
            updated_at: now.clone(),
        };

        if resolved_location == "cloud" {
            s.staff.plan.cloud_hours_used = ((s.staff.plan.cloud_hours_used + 0.2) * 10.0).round() / 10.0;
            s.staff.plan.cloud_hours_remaining =
                (s.staff.plan.cloud_hours_limit - s.staff.plan.cloud_hours_used).max(0.0);
        }

        let receipt = sign_and_append(
            &mut s.receipts,
            &actor_id,
            &actor_name,
            "human",
            "staff.session.started",
            &format!("Started {coding_agent} session '{clean_title}' on {resolved_location}"),
            "STAFF-1",
            &format!("session:{session_id}"),
            json!({
                "sessionId": session_id,
                "codingAgent": coding_agent,
                "location": resolved_location,
                "controllingDevice": controlling_device_id,
                "encryptedPayloadHash": session.encrypted_envelope.payload_sha256,
            }),
            &now,
        )?;

        s.staff.sessions.insert(0, session.clone());
        self.persist_locked(&s).await?;
        Ok(CreateStaffSessionResponse {
            created: true,
            requires_cloud_consent: false,
            prompt_message: None,
            session: Some(session),
            receipt: Some(receipt),
        })
    }

    pub async fn handoff_staff_session(
        &self,
        session_id: &str,
        req: HandoffSessionRequest,
    ) -> Result<(StaffSession, dopa_crypto::SignedReceipt), LedgerError> {
        let mut s = self.state.write().await;
        let (actor_id, actor_name) = ensure_not_guest(req.actor_id.as_deref(), &s.team_members)?;
        let idx = s
            .staff
            .sessions
            .iter()
            .position(|sess| sess.id == session_id)
            .ok_or_else(|| LedgerError::NotFound(format!("session {session_id} not found")))?;

        let prev_location = s.staff.sessions[idx].location.clone();
        let prev_device = s.staff.sessions[idx].controlling_device_id.clone();
        let next_location = req
            .target_location
            .clone()
            .unwrap_or_else(|| match req.target_device_id.as_str() {
                "dev_mac_mini" => "always_on_mac".into(),
                "dev_cloud_sandbox" => "cloud".into(),
                "dev_macbook_pro" => "laptop".into(),
                _ => prev_location.clone(),
            });

        let always_on_connected = s
            .staff
            .devices
            .iter()
            .any(|d| d.id == "dev_mac_mini" && d.connected);
        if next_location == "always_on_mac" && !always_on_connected {
            return Err(LedgerError::Conflict(
                "always-on Mac is currently offline; cannot hand off execution to it".into(),
            ));
        }

        let watching: Vec<String> = s
            .staff
            .devices
            .iter()
            .filter(|d| d.connected && d.id != req.target_device_id && d.kind != "cloud_sandbox")
            .map(|d| d.id.clone())
            .collect();

        let now = Utc::now().to_rfc3339();
        let step_cursor = s.staff.sessions[idx].current_step_index;
        let sess = &mut s.staff.sessions[idx];
        sess.location = next_location.clone();
        sess.controlling_device_id = req.target_device_id.clone();
        sess.watching_device_ids = watching;
        sess.secrets_source = secrets_source_for_location(&next_location).into();
        sess.secrets_transferred = false;
        sess.handoff_count += 1;
        sess.terminal_history.push(format!(
            "[handoff] Moved {prev_location} ({prev_device}) -> {next_location} ({}) at step {step_cursor}; secrets re-bound from {}",
            req.target_device_id, sess.secrets_source
        ));
        sess.updated_at = now.clone();
        let updated = sess.clone();

        let receipt = sign_and_append(
            &mut s.receipts,
            &actor_id,
            &actor_name,
            "human",
            "staff.session.handoff",
            &format!(
                "Handed off session {session_id} from {prev_location} to {next_location} at step {step_cursor}"
            ),
            "STAFF-2",
            &format!("session:{session_id}"),
            json!({
                "sessionId": session_id,
                "fromLocation": prev_location,
                "toLocation": next_location,
                "previousDevice": prev_device,
                "controllingDevice": req.target_device_id,
                "resumedAtStep": step_cursor,
                "wipBranch": updated.wip_branch,
                "secretsTransferred": false,
            }),
            &now,
        )?;

        self.persist_locked(&s).await?;
        Ok((updated, receipt))
    }

    pub async fn send_session_control_input(
        &self,
        session_id: &str,
        req: SessionControlInputRequest,
    ) -> Result<StaffSession, LedgerError> {
        let mut s = self.state.write().await;
        let _ = ensure_not_guest(req.actor_id.as_deref(), &s.team_members)?;
        let sess = s
            .staff
            .sessions
            .iter_mut()
            .find(|sess| sess.id == session_id)
            .ok_or_else(|| LedgerError::NotFound(format!("session {session_id} not found")))?;

        if sess.controlling_device_id != req.device_id {
            return Err(LedgerError::Conflict(format!(
                "device {} is watching only; {} currently controls session {}",
                req.device_id, sess.controlling_device_id, session_id
            )));
        }

        let scrubbed = redact_secrets(req.input.trim());
        sess.terminal_history.push(format!("> {scrubbed}"));
        sess.encrypted_envelope = seal_client_envelope(&scrubbed);
        sess.updated_at = Utc::now().to_rfc3339();
        let updated = sess.clone();
        self.persist_locked(&s).await?;
        Ok(updated)
    }

    pub async fn set_session_connection(
        &self,
        session_id: &str,
        req: SessionConnectionRequest,
    ) -> Result<StaffSession, LedgerError> {
        let mut s = self.state.write().await;
        let (actor_id, actor_name) = ensure_not_guest(req.actor_id.as_deref(), &s.team_members)?;
        let idx = s
            .staff
            .sessions
            .iter()
            .position(|sess| sess.id == session_id)
            .ok_or_else(|| LedgerError::NotFound(format!("session {session_id} not found")))?;

        let now = Utc::now().to_rfc3339();
        let step_cursor = s.staff.sessions[idx].current_step_index;
        if req.online {
            s.staff.sessions[idx].status = "running".into();
            s.staff.sessions[idx].status_reason = format!(
                "Reconnected to Restate journal and resumed cleanly at step {step_cursor}"
            );
        } else {
            s.staff.sessions[idx].status = "paused_offline".into();
            s.staff.sessions[idx].status_reason = format!(
                "Offline: paused safely at step {step_cursor} waiting for Restate connection"
            );
        }
        s.staff.sessions[idx].updated_at = now.clone();
        let updated = s.staff.sessions[idx].clone();

        sign_and_append(
            &mut s.receipts,
            &actor_id,
            &actor_name,
            "system",
            if req.online { "staff.session.resumed" } else { "staff.session.paused_offline" },
            &updated.status_reason,
            "STAFF-1",
            &format!("session:{session_id}"),
            json!({ "sessionId": session_id, "online": req.online, "stepIndex": step_cursor }),
            &now,
        )?;

        self.persist_locked(&s).await?;
        Ok(updated)
    }

    pub async fn check_staff_policy(
        &self,
        req: PolicyCheckRequest,
    ) -> Result<PolicyCheckResponse, LedgerError> {
        let mut s = self.state.write().await;
        let _ = ensure_not_guest(req.actor_id.as_deref(), &s.team_members)?;
        let sess_exists = s.staff.sessions.iter().any(|sess| sess.id == req.session_id);
        if !sess_exists {
            return Err(LedgerError::NotFound(format!("session {} not found", req.session_id)));
        }

        let now = Utc::now().to_rfc3339();
        let clean_target = redact_secrets(&req.target);
        let clean_reason = redact_secrets(req.reason.as_deref().unwrap_or("Requested during session"));
        let active_plugin = s.staff.plugins.active_policy_plugin.clone();

        if !s.staff.plugins.policy_reachable {
            let (decision, allowed, held, msg) = if req.is_write {
                (
                    "held_policy_unreachable",
                    false,
                    true,
                    "Policy plugin unreachable: write action held until policy responds.",
                )
            } else {
                (
                    "allowed_read_while_policy_down",
                    true,
                    false,
                    "Policy plugin unreachable: read-only action permitted to continue.",
                )
            };
            let receipt = sign_and_append(
                &mut s.receipts,
                "policy_runtime",
                &active_plugin,
                "system",
                "staff.policy.checked",
                msg,
                "STAFF-3",
                &format!("session:{}", req.session_id),
                json!({
                    "sessionId": req.session_id,
                    "actionKey": req.action_key,
                    "tool": req.tool_name,
                    "target": clean_target,
                    "isWrite": req.is_write,
                    "decision": decision,
                }),
                &now,
            )?;
            self.persist_locked(&s).await?;
            return Ok(PolicyCheckResponse {
                decision: decision.into(),
                allowed,
                held,
                message: msg.into(),
                warrant: None,
                receipt,
            });
        }

        if !is_workspace_path_allowed(&req.target, &s.staff.pass.allowed_paths) {
            let msg = format!("Blocked out-of-workspace file write: {clean_target}");
            let receipt = sign_and_append(
                &mut s.receipts,
                "policy_runtime",
                &active_plugin,
                "system",
                "staff.isolation.blocked",
                &msg,
                "STAFF-7",
                &format!("session:{}", req.session_id),
                json!({ "sessionId": req.session_id, "target": clean_target, "decision": "blocked_workspace_escape" }),
                &now,
            )?;
            self.persist_locked(&s).await?;
            return Ok(PolicyCheckResponse {
                decision: "blocked_workspace_escape".into(),
                allowed: false,
                held: false,
                message: msg,
                warrant: None,
                receipt,
            });
        }

        let active_warrants: Vec<&WarrantRequest> = s
            .staff
            .warrants
            .iter()
            .filter(|w| {
                w.session_id == req.session_id
                    && w.status == "approved"
                    && matches!(w.scope.as_str(), "session" | "action")
            })
            .collect();

        let within_pass = pass_allows_action(&s.staff.pass, &active_warrants, &req).unwrap_or_default();

        if within_pass {
            let outbound_host = extract_outbound_host(&req.action_key, &clean_target);
            if let Some(single_use) = s.staff.warrants.iter_mut().find(|w| {
                w.session_id == req.session_id
                    && w.status == "approved"
                    && w.scope == "action"
                    && (w.action_key.eq_ignore_ascii_case(&req.action_key)
                        || outbound_host.as_ref().is_some_and(|h| {
                            w.action_key.eq_ignore_ascii_case(&format!("network:{h}"))
                                || w.action_key.eq_ignore_ascii_case(&format!("net:{h}"))
                        }))
            }) {
                single_use.status = "expired".into();
            }
            let msg = format!("Action '{}' allowed by standing Pass via {active_plugin}", req.action_key);
            let receipt = sign_and_append(
                &mut s.receipts,
                "policy_runtime",
                &active_plugin,
                "system",
                "staff.policy.allowed",
                &msg,
                "STAFF-3",
                &format!("session:{}", req.session_id),
                json!({
                    "sessionId": req.session_id,
                    "actionKey": req.action_key,
                    "tool": req.tool_name,
                    "target": clean_target,
                    "policyPlugin": active_plugin,
                }),
                &now,
            )?;
            self.persist_locked(&s).await?;
            return Ok(PolicyCheckResponse {
                decision: "allowed".into(),
                allowed: true,
                held: false,
                message: msg,
                warrant: None,
                receipt,
            });
        }

        let war_num = s.staff.warrants.len() + 1;
        let war_id = format!("war_{war_num:03}");
        let warrant = WarrantRequest {
            id: war_id.clone(),
            session_id: req.session_id.clone(),
            action_key: req.action_key.clone(),
            title: format!("Warrant required: {} on {}", req.tool_name, clean_target),
            tool_name: req.tool_name.clone(),
            target: clean_target.clone(),
            reason: clean_reason,
            is_write: req.is_write,
            status: "pending".into(),
            scope: "action".into(),
            notified_mobile: true,
            notified_desktop: true,
            requested_at: now.clone(),
            expires_at: "2026-11-17T18:00:00Z".into(),
            decided_by: None,
            decided_at: None,
            agent_feedback: None,
            receipt_id: None,
        };

        if let Some(sess) = s.staff.sessions.iter_mut().find(|x| x.id == req.session_id) {
            sess.status = "waiting_warrant".into();
            sess.status_reason = format!("Held outside Pass; Warrant {war_id} notified on desktop & mobile");
        }

        let receipt = sign_and_append(
            &mut s.receipts,
            "policy_runtime",
            &active_plugin,
            "system",
            "staff.warrant.requested",
            &format!("Held '{}' outside Pass and requested Warrant {war_id}", req.action_key),
            "STAFF-3",
            &format!("session:{}", req.session_id),
            json!({
                "sessionId": req.session_id,
                "warrantId": war_id,
                "actionKey": req.action_key,
                "target": clean_target,
                "notifiedDesktop": true,
                "notifiedMobile": true,
            }),
            &now,
        )?;

        s.staff.warrants.insert(0, warrant.clone());
        self.persist_locked(&s).await?;
        Ok(PolicyCheckResponse {
            decision: "held_warrant_required".into(),
            allowed: false,
            held: true,
            message: format!("Held outside Pass; Warrant {war_id} requested."),
            warrant: Some(warrant),
            receipt,
        })
    }

    pub async fn resolve_staff_warrant(
        &self,
        warrant_id: &str,
        req: ResolveWarrantRequest,
    ) -> Result<(WarrantRequest, dopa_crypto::SignedReceipt), LedgerError> {
        let mut s = self.state.write().await;
        let (actor_id, actor_name) = ensure_not_guest(req.actor_id.as_deref(), &s.team_members)?;
        let w_idx = s
            .staff
            .warrants
            .iter()
            .position(|w| w.id == warrant_id)
            .ok_or_else(|| LedgerError::NotFound(format!("warrant {warrant_id} not found")))?;

        if s.staff.warrants[w_idx].status != "pending" {
            return Err(LedgerError::Conflict(format!("warrant {warrant_id} already resolved")));
        }

        let scope = match req.scope.as_deref().unwrap_or("action") {
            "session" => "session",
            "always" => "always",
            _ => "action",
        };
        let now = Utc::now().to_rfc3339();
        let session_id = s.staff.warrants[w_idx].session_id.clone();
        let action_key = s.staff.warrants[w_idx].action_key.clone();
        let target = s.staff.warrants[w_idx].target.clone();

        match req.decision.as_str() {
            "approved" | "approve" => {
                s.staff.warrants[w_idx].status = "approved".into();
                s.staff.warrants[w_idx].scope = scope.into();
                s.staff.warrants[w_idx].decided_by = Some(actor_name.clone());
                s.staff.warrants[w_idx].decided_at = Some(now.clone());
                s.staff.warrants[w_idx].agent_feedback =
                    Some(format!("Approved by {actor_name} with scope '{scope}'."));

                if scope == "always"
                    && !s
                        .staff
                        .pass
                        .always_warrant_grants
                        .iter()
                        .any(|g| g.action_key == action_key)
                {
                    let gid = format!("grant_{}", s.staff.pass.always_warrant_grants.len() + 1);
                    s.staff.pass.always_warrant_grants.push(AlwaysWarrantGrant {
                        id: gid,
                        action_key: action_key.clone(),
                        label: format!("Always allow {action_key} ({target})"),
                        added_by: actor_name.clone(),
                        added_at: now.clone(),
                    });
                }

                let still_pending = s
                    .staff
                    .warrants
                    .iter()
                    .enumerate()
                    .any(|(idx, w)| idx != w_idx && w.session_id == session_id && w.status == "pending");
                if let Some(sess) = s.staff.sessions.iter_mut().find(|x| x.id == session_id) {
                    if !still_pending {
                        sess.status = "running".into();
                    }
                    sess.status_reason = format!("Resumed after Warrant approval ({scope}).");
                    sess.updated_at = now.clone();
                }
            }
            "timeout" | "timed_out" => {
                s.staff.warrants[w_idx].status = "timed_out".into();
                s.staff.warrants[w_idx].decided_by = Some("system_timeout".into());
                s.staff.warrants[w_idx].decided_at = Some(now.clone());
                s.staff.warrants[w_idx].agent_feedback =
                    Some("Action denied: Warrant request timed out without approval.".into());
                for (idx, w) in s.staff.warrants.iter_mut().enumerate() {
                    if idx != w_idx
                        && w.session_id == session_id
                        && (w.status == "pending" || (w.status == "approved" && w.scope == "action"))
                    {
                        w.status = "expired".into();
                    }
                }
                if let Some(sess) = s.staff.sessions.iter_mut().find(|x| x.id == session_id) {
                    sess.status = "blocked".into();
                    sess.status_reason = format!("Blocked: Warrant {warrant_id} timed out for {action_key}");
                    sess.updated_at = now.clone();
                }
            }
            "denied" | "deny" | "rejected" => {
                s.staff.warrants[w_idx].status = "denied".into();
                s.staff.warrants[w_idx].decided_by = Some(actor_name.clone());
                s.staff.warrants[w_idx].decided_at = Some(now.clone());
                s.staff.warrants[w_idx].agent_feedback =
                    Some(format!("Action denied by {actor_name}; choose an alternative inside Pass."));
                let still_pending = s
                    .staff
                    .warrants
                    .iter()
                    .enumerate()
                    .any(|(idx, w)| idx != w_idx && w.session_id == session_id && w.status == "pending");
                if let Some(sess) = s.staff.sessions.iter_mut().find(|x| x.id == session_id) {
                    if sess.status == "waiting_warrant" && !still_pending {
                        sess.status = "running".into();
                    }
                    sess.status_reason =
                        format!("Warrant {warrant_id} denied by {actor_name}; agent notified to continue within Pass.");
                    sess.updated_at = now.clone();
                }
            }
            other => {
                return Err(LedgerError::Validation(format!(
                    "invalid warrant decision '{other}': must be approved, denied, or timeout"
                )));
            }
        }

        let warrant_status = s.staff.warrants[w_idx].status.clone();
        let warrant_decided_by = s.staff.warrants[w_idx].decided_by.clone();
        let summary = format!(
            "Warrant {warrant_id} resolved as '{warrant_status}' (scope: {scope}) by {actor_name}"
        );
        let receipt = sign_and_append(
            &mut s.receipts,
            &actor_id,
            &actor_name,
            "human",
            "staff.warrant.resolved",
            &summary,
            "STAFF-3/STAFF-4",
            &format!("session:{session_id}"),
            json!({
                "warrantId": warrant_id,
                "sessionId": session_id,
                "actionKey": action_key,
                "status": warrant_status,
                "scope": scope,
                "decidedBy": warrant_decided_by,
                "decidedAt": now,
            }),
            &now,
        )?;
        s.staff.warrants[w_idx].receipt_id = Some(receipt.id.clone());
        let resolved = s.staff.warrants[w_idx].clone();
        self.persist_locked(&s).await?;
        Ok((resolved, receipt))
    }

    pub async fn update_staff_pass(
        &self,
        req: UpdatePassRequest,
    ) -> Result<(AgentPass, dopa_crypto::SignedReceipt), LedgerError> {
        let mut s = self.state.write().await;
        let (actor_id, actor_name) = ensure_not_guest(req.actor_id.as_deref(), &s.team_members)?;
        let mut changes = Vec::new();

        if let Some(host) = req.add_network_host.as_ref().map(|h| h.trim()).filter(|h| !h.is_empty())
            && !s.staff.pass.network_allowlist.iter().any(|h| h.eq_ignore_ascii_case(host))
        {
            s.staff.pass.network_allowlist.push(host.to_string());
            changes.push(format!("added network host {host}"));
        }
        if let Some(host) = req.remove_network_host.as_ref().map(|h| h.trim()).filter(|h| !h.is_empty()) {
            let before = s.staff.pass.network_allowlist.len();
            s.staff.pass.network_allowlist.retain(|h| !h.eq_ignore_ascii_case(host));
            if s.staff.pass.network_allowlist.len() != before {
                changes.push(format!("removed network host {host}"));
            }
        }
        if let Some(grant_id) = req.remove_always_grant_id.as_ref().map(|g| g.trim()).filter(|g| !g.is_empty()) {
            let before = s.staff.pass.always_warrant_grants.len();
            s.staff.pass.always_warrant_grants.retain(|g| g.id != grant_id);
            if s.staff.pass.always_warrant_grants.len() != before {
                changes.push(format!("revoked always-warrant grant {grant_id}"));
            }
        }
        if let Some(limit) = req.budget_limit_usd {
            if limit <= 0.0 {
                return Err(LedgerError::Validation("budgetLimitUsd must be positive".into()));
            }
            s.staff.pass.budget_limit_usd = limit;
            changes.push(format!("set budget cap to ${limit:.2}"));
        }
        if changes.is_empty() {
            changes.push("verified Pass configuration".into());
        }

        let now = Utc::now().to_rfc3339();
        let budget_limit_usd = s.staff.pass.budget_limit_usd;
        let summary = format!("Updated Agent Pass ({})", changes.join(", "));
        let receipt = sign_and_append(
            &mut s.receipts,
            &actor_id,
            &actor_name,
            "human",
            "staff.pass.updated",
            &summary,
            "STAFF-3/STAFF-4",
            "pass:default",
            json!({ "changes": changes, "budgetLimitUsd": budget_limit_usd }),
            &now,
        )?;

        let pass = s.staff.pass.clone();
        self.persist_locked(&s).await?;
        Ok((pass, receipt))
    }

    pub async fn update_staff_plugin_config(
        &self,
        req: UpdatePluginConfigRequest,
    ) -> Result<PluginRuntimeStatus, LedgerError> {
        let mut s = self.state.write().await;
        let _ = ensure_not_guest(req.actor_id.as_deref(), &s.team_members)?;
        if let Some(reachable) = req.policy_reachable {
            s.staff.plugins.policy_reachable = reachable;
        }
        if let Some(pol) = req.active_policy_plugin {
            s.staff.plugins.active_policy_plugin = pol;
        }
        if let Some(ver) = req.active_verifiability_plugin {
            s.staff.plugins.active_verifiability_plugin = ver;
        }
        if let Some(access) = req.cloud_model_access {
            if access == "consumer_login" || access == "consumer_subscription" {
                return Err(LedgerError::Validation(
                    "consumer subscription logins are forbidden in cloud sandboxes".into(),
                ));
            }
            s.staff.plan.cloud_model_access = access;
        }
        if let Some(mac_on) = req.always_on_mac_connected {
            if let Some(dev) = s.staff.devices.iter_mut().find(|d| d.id == "dev_mac_mini") {
                dev.connected = mac_on;
            }
            s.staff.built_in_role.preselected_always_on_mac = mac_on;
        }
        let updated = s.staff.plugins.clone();
        self.persist_locked(&s).await?;
        Ok(updated)
    }

    pub async fn configure_staff_role(
        &self,
        req: ConfigureRoleRequest,
    ) -> Result<BuiltInRoleConfig, LedgerError> {
        let mut s = self.state.write().await;
        let _ = ensure_not_guest(req.actor_id.as_deref(), &s.team_members)?;
        if !matches!(req.preferred_location.as_str(), "always_on_mac" | "cloud") {
            return Err(LedgerError::Validation(
                "built-in role location must be 'always_on_mac' or 'cloud'".into(),
            ));
        }
        s.staff.built_in_role.preferred_location = req.preferred_location;
        if let Some(en) = req.enabled {
            s.staff.built_in_role.enabled = en;
        }
        let updated = s.staff.built_in_role.clone();
        self.persist_locked(&s).await?;
        Ok(updated)
    }

    pub async fn assign_staff_issue(
        &self,
        req: AssignIssueRequest,
    ) -> Result<(IssueToPrRun, StaffSession), LedgerError> {
        let mut s = self.state.write().await;
        let (actor_id, actor_name) = ensure_not_guest(req.actor_id.as_deref(), &s.team_members)?;
        if !s.staff.built_in_role.enabled {
            return Err(LedgerError::Conflict(
                "built-in Issue-to-PR role is currently disabled".into(),
            ));
        }
        let clean_issue = redact_secrets(req.issue_id.trim());
        let clean_title = redact_secrets(req.title.trim());
        if clean_issue.is_empty() || clean_title.is_empty() {
            return Err(LedgerError::Validation("issueId and title are required".into()));
        }

        let always_on_connected = s
            .staff
            .devices
            .iter()
            .any(|d| d.id == "dev_mac_mini" && d.connected);
        let location = s.staff.built_in_role.preferred_location.clone();
        if location == "always_on_mac" && !always_on_connected {
            return Err(LedgerError::Conflict(
                "always-on Mac is currently offline; switch built-in role target to cloud or reconnect Mac mini".into(),
            ));
        }

        let slug: String = clean_issue
            .to_lowercase()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
            .collect();
        let branch_name = format!("staff/{slug}");
        let pr_number = 429 + s.staff.built_in_role.runs.len() as u32;
        let device_id = if location == "cloud" { "dev_cloud_sandbox" } else { "dev_mac_mini" };
        let now = Utc::now().to_rfc3339();
        let session_id = format!("sess_{slug}");

        let draft_pr = DraftPullRequestSummary {
            number: pr_number,
            url: format!("https://github.com/harrymove-ctrl/dopa/pull/{pr_number}"),
            branch: branch_name.clone(),
            is_draft: true,
            what_changed: format!("Implemented '{clean_title}' exclusively on dedicated issue branch {branch_name}."),
            tests: vec![
                PrTestResult {
                    suite: "cargo test --workspace".into(),
                    passed: 18,
                    total: 18,
                    status: "passed".into(),
                },
                PrTestResult {
                    suite: "bun --cwd apps/web typecheck && build".into(),
                    passed: 2,
                    total: 2,
                    status: "passed".into(),
                },
            ],
        };

        let session = StaffSession {
            id: session_id.clone(),
            title: format!("{clean_issue}: {clean_title}"),
            coding_agent: "Claude Code".into(),
            agent_login_mode: if location == "cloud" {
                format!("Cloud model gateway ({})", s.staff.plan.cloud_model_access)
            } else {
                "Engineer local CLI login (Always-on Mac)".into()
            },
            location: location.clone(),
            controlling_device_id: device_id.into(),
            watching_device_ids: vec!["dev_macbook_pro".into(), "dev_iphone".into()],
            status: "done".into(),
            status_reason: format!("Opened Draft PR #{pr_number} and posted outcome on Linear issue {clean_issue}."),
            current_step_index: 4,
            last_completed_step: format!("Posted Draft PR #{pr_number} link back to Linear"),
            journal_steps: vec![
                JournalStep { index: 0, label: format!("Mark {clean_issue} In Progress in Linear"), completed: true, completed_at: Some(now.clone()) },
                JournalStep { index: 1, label: format!("Create isolated branch {branch_name} and apply fix"), completed: true, completed_at: Some(now.clone()) },
                JournalStep { index: 2, label: "Run workspace test suites (20/20 passed)".into(), completed: true, completed_at: Some(now.clone()) },
                JournalStep { index: 3, label: format!("Open GitHub Draft PR #{pr_number} and comment on Linear"), completed: true, completed_at: Some(now.clone()) },
            ],
            wip_branch: branch_name.clone(),
            uncommitted_files: Vec::new(),
            conversation_summary: format!("Autonomous built-in role completed {clean_issue} on {location}."),
            memory_items: vec!["Merge, non-issue branch push, CI edits, and new secrets require a Warrant.".into()],
            terminal_history: vec![
                format!("$ git checkout -b {branch_name}"),
                "$ cargo test --workspace (18 passed)".into(),
                format!("$ gh pr create --draft --head {branch_name}"),
            ],
            skills: Vec::new(),
            mcp_servers: Vec::new(),
            secrets_source: secrets_source_for_location(&location).into(),
            secrets_transferred: false,
            encrypted_envelope: seal_client_envelope(&clean_title),
            handoff_count: 0,
            issue_id: Some(clean_issue.clone()),
            draft_pr: Some(draft_pr.clone()),
            updated_at: now.clone(),
        };

        let run = IssueToPrRun {
            issue_id: clean_issue.clone(),
            title: clean_title.clone(),
            session_id: session_id.clone(),
            linear_status: "InProgress -> In Review".into(),
            location: location.clone(),
            branch_name: branch_name.clone(),
            draft_pr,
            linear_outcome_comment: format!(
                "Done: opened Draft PR #{pr_number} (https://github.com/harrymove-ctrl/dopa/pull/{pr_number}) with 20/20 passing tests."
            ),
            outcome: "done".into(),
            created_at: now.clone(),
        };

        sign_and_append(
            &mut s.receipts,
            &actor_id,
            &actor_name,
            "agent",
            "staff.role.issue_to_pr",
            &format!("Completed {clean_issue} on {branch_name} and opened Draft PR #{pr_number}"),
            "STAFF-5",
            &format!("session:{session_id}"),
            json!({
                "issueId": clean_issue,
                "sessionId": session_id,
                "branch": branch_name,
                "draftPrNumber": pr_number,
                "location": location,
            }),
            &now,
        )?;

        s.staff.sessions.insert(0, session.clone());
        s.staff.built_in_role.runs.insert(0, run.clone());
        self.persist_locked(&s).await?;
        Ok((run, session))
    }

    pub async fn add_session_addon(
        &self,
        session_id: &str,
        req: AddSessionAddonRequest,
    ) -> Result<StaffSession, LedgerError> {
        let mut s = self.state.write().await;
        let (actor_id, actor_name) = ensure_not_guest(req.actor_id.as_deref(), &s.team_members)?;
        if !req.approved {
            return Err(LedgerError::Validation(
                "engineer approval is required before attaching a skill or MCP server to a session".into(),
            ));
        }
        let sess = s
            .staff
            .sessions
            .iter_mut()
            .find(|sess| sess.id == session_id)
            .ok_or_else(|| LedgerError::NotFound(format!("session {session_id} not found")))?;

        let addon = SessionAddon {
            name: redact_secrets(req.name.trim()),
            kind: req.kind.clone(),
            approved: true,
        };
        if req.kind == "mcp" {
            sess.mcp_servers.push(addon.clone());
        } else {
            sess.skills.push(addon.clone());
        }
        let updated = sess.clone();
        let now = Utc::now().to_rfc3339();
        sign_and_append(
            &mut s.receipts,
            &actor_id,
            &actor_name,
            "human",
            "staff.addon.approved",
            &format!("Approved {} '{}' for session {session_id}", addon.kind, addon.name),
            "STAFF-7",
            &format!("session:{session_id}"),
            json!({ "sessionId": session_id, "name": addon.name, "kind": addon.kind, "approved": true }),
            &now,
        )?;
        self.persist_locked(&s).await?;
        Ok(updated)
    }

    pub async fn export_task_evidence_pack(
        &self,
        session_id: &str,
    ) -> Result<TaskEvidencePack, LedgerError> {
        let s = self.state.read().await;
        let sess = s
            .staff
            .sessions
            .iter()
            .find(|x| x.id == session_id)
            .ok_or_else(|| LedgerError::NotFound(format!("session {session_id} not found")))?;

        let kms = org_kms_identity();
        let exported_at = Utc::now().to_rfc3339();
        let audit_entries = s.receipts.clone();

        let signable = json!({
            "format": "ai-staff-evidence-pack/v1",
            "orgId": "org_commandoss",
            "sessionId": sess.id,
            "taskOutcome": sess.status,
            "outcomeReason": sess.status_reason,
            "encryptedPayloadSha256": sess.encrypted_envelope.payload_sha256,
            "headReceiptHash": audit_entries.last().map(|r| r.receipt_hash.clone()).unwrap_or_default(),
            "entryCount": audit_entries.len(),
        });
        let canonical = canonical_json(&signable)?;
        let pack_payload_hash = sha256_hex(canonical.as_bytes());
        let org_signature_hex = kms.sign_detached_hex(canonical.as_bytes())?;

        Ok(TaskEvidencePack {
            format: "ai-staff-evidence-pack/v1".into(),
            exported_at,
            org_id: "org_commandoss".into(),
            org_name: "CommandOSS".into(),
            org_public_key_hex: kms.public_key_hex,
            org_key_fingerprint: kms.key_fingerprint,
            signature_algorithm: SIGNATURE_ALGORITHM.into(),
            verifiability_plugin: s.staff.plugins.active_verifiability_plugin.clone(),
            session_id: sess.id.clone(),
            session_title: sess.title.clone(),
            task_outcome: sess.status.clone(),
            outcome_reason: sess.status_reason.clone(),
            secrets_included: false,
            operator_readable_plaintext: false,
            encrypted_envelope: sess.encrypted_envelope.clone(),
            audit_entries,
            pack_payload_hash,
            org_signature_hex,
        })
    }
}

pub fn verify_evidence_pack_offline(pack: &TaskEvidencePack) -> EvidencePackVerifyResponse {
    let chain_report = verify_receipt_chain(&pack.audit_entries, Utc::now().to_rfc3339());
    let entries_non_empty = !pack.audit_entries.is_empty();
    let serialized_pack = serde_json::to_string(pack).unwrap_or_default();
    let secret_leak_detected =
        pack.secrets_included || pack.operator_readable_plaintext || contains_raw_secret(&serialized_pack);
    let key_trusted = if pack.org_id == "org_commandoss" {
        pack.org_public_key_hex == org_kms_identity().public_key_hex
    } else {
        !pack.org_public_key_hex.is_empty()
    };

    let signable = json!({
        "format": pack.format,
        "orgId": pack.org_id,
        "sessionId": pack.session_id,
        "taskOutcome": pack.task_outcome,
        "outcomeReason": pack.outcome_reason,
        "encryptedPayloadSha256": pack.encrypted_envelope.payload_sha256,
        "headReceiptHash": pack.audit_entries.last().map(|r| r.receipt_hash.clone()).unwrap_or_default(),
        "entryCount": pack.audit_entries.len(),
    });

    let (hash_matches, sig_valid, sig_err) = match canonical_json(&signable) {
        Ok(canonical) => {
            let expected_hash = sha256_hex(canonical.as_bytes());
            let hm = expected_hash == pack.pack_payload_hash;
            match verify_detached_hex(&pack.org_public_key_hex, canonical.as_bytes(), &pack.org_signature_hex) {
                Ok(()) => (hm, hm && key_trusted, if key_trusted { String::new() } else { "untrusted org public key".into() }),
                Err(e) => (hm, false, e),
            }
        }
        Err(e) => (false, false, e.to_string()),
    };

    let valid = entries_non_empty && chain_report.valid && hash_matches && sig_valid && !secret_leak_detected;
    let reason = if valid {
        format!(
            "Offline verification passed: {} hash-chained entries and ML-DSA-65 organization signature verified.",
            chain_report.verified_receipts
        )
    } else if !entries_non_empty {
        "Tampered audit log detected: audit entries were stripped from evidence pack.".into()
    } else if !chain_report.valid {
        format!("Tampered audit log detected: {}", chain_report.failures[0].reason)
    } else if secret_leak_detected {
        "Evidence pack rejected: raw secret token or operator-readable plaintext detected.".into()
    } else if !hash_matches {
        "Evidence pack payload hash mismatch (tampered task summary or head hash).".into()
    } else {
        format!("Organization signature invalid: {sig_err}")
    };

    EvidencePackVerifyResponse {
        valid,
        offline_ready: true,
        signature_valid: sig_valid,
        hash_chain_report: chain_report,
        secret_leak_detected,
        reason,
    }
}
