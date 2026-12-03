use chrono::Utc;
use dopa_crypto::{
    canonical_sha256, verify_receipt_chain, ChainVerificationReport, DeterministicIdentity,
    ReceiptEnvelope, SignedReceipt, GENESIS_HASH, SIGNATURE_ALGORITHM,
};
use dopa_domain::docs_catalog::{
    baseline_decisions, baseline_epics, baseline_quality_bar, changelog_updates,
};
use dopa_domain::models::{
    ActionStepPreview, ApprovalCheckpoint, ApproveCheckpointRequest, ApproveCheckpointResponse,
    BentoNotification, ChannelMessage, ChannelRoom, DecisionItem, DemoChatRequest,
    DemoChatResponse, DocsDecisionsResponse, DocsEpicsResponse, DocsUpdatesResponse,
    ErgoBundleExport, LedgerInspectResponse, StageCheckpointRequest, StageCheckpointResponse,
    TamperCheckRequest, TamperCheckResponse, TeamMember, TelemetryDial, UpdateDecisionRequest,
    UpdateDecisionResponse, WaitlistRequest, WaitlistResponse, WorkspaceResponse,
};
use dopa_domain::seed::{
    seed_agents, seed_approvals, seed_channels_and_receipts, seed_compute_node,
    seed_notifications, seed_skills, seed_team, seed_telemetry,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use thiserror::Error;
use tokio::sync::RwLock;

pub mod markets;
pub mod staff;
#[cfg(test)]
mod staff_tests;

#[derive(Debug, Error)]
pub enum LedgerError {
    #[error("validation error: {0}")]
    Validation(String),
    #[error("resource not found: {0}")]
    NotFound(String),
    #[error("permission denied: {0}")]
    Forbidden(String),
    #[error("conflict: {0}")]
    Conflict(String),
    #[error("payload hash mismatch (fail-closed TOCTOU guard): {0}")]
    PayloadMismatch(String),
    #[error("cryptographic failure: {0}")]
    Crypto(#[from] dopa_crypto::CryptoError),
    #[error("storage I/O failure: {0}")]
    Io(#[from] std::io::Error),
    #[error("state serialization failure: {0}")]
    Serde(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PersistedState {
    pub(crate) team_members: Vec<TeamMember>,
    pub(crate) channels: Vec<ChannelRoom>,
    pub(crate) approvals: Vec<ApprovalCheckpoint>,
    pub(crate) telemetry: TelemetryDial,
    pub(crate) notifications: Vec<BentoNotification>,
    pub(crate) decisions: Vec<DecisionItem>,
    pub(crate) receipts: Vec<SignedReceipt>,
    pub(crate) waitlist_emails: Vec<String>,
    #[serde(default = "staff::default_staff_state")]
    pub(crate) staff: staff::StaffPersistedState,
    #[serde(default = "default_markets_fallback")]
    pub(crate) markets: markets::MarketsPersistedState,
}

fn default_markets_fallback() -> markets::MarketsPersistedState {
    markets::default_markets_state(&[])
}

#[derive(Clone)]
pub struct ErgoLedger {
    pub(crate) state_path: Option<PathBuf>,
    pub(crate) state: Arc<RwLock<PersistedState>>,
}

impl ErgoLedger {
    pub fn in_memory() -> Result<Self, LedgerError> {
        let initial = Self::seed_state()?;
        Ok(Self {
            state_path: None,
            state: Arc::new(RwLock::new(initial)),
        })
    }

    pub fn open(state_path: PathBuf) -> Result<Self, LedgerError> {
        let state = if state_path.exists() {
            let raw = fs::read_to_string(&state_path)?;
            let mut loaded = serde_json::from_str::<PersistedState>(&raw)?;
            let (seed_channels, _) = seed_channels_and_receipts();
            let mut reconciled = false;
            for (idx, seed_ch) in seed_channels.into_iter().enumerate() {
                if !loaded.channels.iter().any(|c| c.id == seed_ch.id) {
                    let insert_at = idx.min(loaded.channels.len());
                    loaded.channels.insert(insert_at, seed_ch);
                    reconciled = true;
                }
            }
            if reconciled {
                write_atomic_json(&state_path, &loaded)?;
            }
            loaded
        } else {
            let initial = Self::seed_state()?;
            write_atomic_json(&state_path, &initial)?;
            initial
        };

        Ok(Self {
            state_path: Some(state_path),
            state: Arc::new(RwLock::new(state)),
        })
    }

    fn seed_state() -> Result<PersistedState, LedgerError> {
        let (channels, receipts) = seed_channels_and_receipts();
        let report = verify_receipt_chain(&receipts, Utc::now().to_rfc3339());
        if !report.valid {
            return Err(LedgerError::Validation(format!(
                "seeded ledger failed self-verification: {:?}",
                report.failures
            )));
        }
        let receipt_hashes: Vec<String> = receipts.iter().map(|r| r.receipt_hash.clone()).collect();
        Ok(PersistedState {
            team_members: seed_team(),
            channels,
            approvals: seed_approvals(),
            telemetry: seed_telemetry(),
            notifications: seed_notifications(),
            decisions: baseline_decisions(),
            receipts,
            waitlist_emails: Vec::new(),
            staff: staff::default_staff_state(),
            markets: markets::default_markets_state(&receipt_hashes),
        })
    }

    pub(crate) async fn persist_locked(&self, guard: &PersistedState) -> Result<(), LedgerError> {
        if let Some(path) = &self.state_path {
            write_atomic_json(path, guard)?;
        }
        Ok(())
    }

    pub async fn workspace_snapshot(&self) -> WorkspaceResponse {
        let s = self.state.read().await;
        let head_hash = s
            .receipts
            .last()
            .map(|r| r.receipt_hash.clone())
            .unwrap_or_else(|| GENESIS_HASH.to_string());

        WorkspaceResponse {
            org_name: "Dopa Markets".into(),
            org_handle: "dopa".into(),
            agents: seed_agents(),
            team_members: s.team_members.clone(),
            channels: s.channels.clone(),
            approvals: s.approvals.clone(),
            telemetry: s.telemetry.clone(),
            notifications: s.notifications.clone(),
            compute_node: seed_compute_node(),
            portable_skills: seed_skills(),
            waitlist_count: s.waitlist_emails.len(),
            signed_receipt_count: s.receipts.len(),
            head_hash,
        }
    }

    pub fn docs_epics(&self) -> DocsEpicsResponse {
        DocsEpicsResponse {
            product_name: "Dopa · Agentic Markets Specification".into(),
            epics: baseline_epics(),
            quality_bar: baseline_quality_bar(),
        }
    }

    pub async fn docs_decisions(&self) -> DocsDecisionsResponse {
        let s = self.state.read().await;
        let locked_count = s.decisions.iter().filter(|d| d.status == "locked").count();
        DocsDecisionsResponse {
            locked_count,
            total_count: s.decisions.len(),
            decisions: s.decisions.clone(),
        }
    }

    pub fn docs_updates(&self) -> DocsUpdatesResponse {
        DocsUpdatesResponse {
            updates: changelog_updates(),
        }
    }

    pub async fn update_decision(
        &self,
        id: &str,
        req: UpdateDecisionRequest,
    ) -> Result<UpdateDecisionResponse, LedgerError> {
        let valid_status = matches!(
            req.status.as_str(),
            "proposed" | "locked" | "needs_revision" | "deferred"
        );
        if !valid_status {
            return Err(LedgerError::Validation(format!(
                "invalid decision status '{}': must be proposed, locked, needs_revision, or deferred",
                req.status
            )));
        }

        let mut s = self.state.write().await;
        let now = Utc::now().to_rfc3339();
        let idx = s
            .decisions
            .iter()
            .position(|d| d.id.eq_ignore_ascii_case(id))
            .ok_or_else(|| LedgerError::NotFound(format!("decision {id} not found")))?;

        let reviewer_id = req.reviewer_id.unwrap_or_else(|| "usr_tyr".into());
        let reviewer_member = s
            .team_members
            .iter()
            .find(|m| m.id == reviewer_id)
            .cloned();
        if reviewer_member
            .as_ref()
            .is_some_and(|m| m.role == "guest")
        {
            return Err(LedgerError::Forbidden(
                "external guests cannot modify workspace architecture decisions".into(),
            ));
        }
        let reviewer_name = reviewer_member
            .map(|m| m.name)
            .unwrap_or_else(|| "Tyr".into());

        s.decisions[idx].status = req.status.clone();
        if let Some(note) = req.owner_note {
            let trimmed = note.trim().to_string();
            if !trimmed.is_empty() {
                s.decisions[idx].owner_note = trimmed;
            }
        }
        s.decisions[idx].updated_at = now.clone();
        let updated = s.decisions[idx].clone();

        let receipt = sign_and_append(
            &mut s.receipts,
            &reviewer_id,
            &reviewer_name,
            "human",
            "decision.updated",
            &format!("Updated scorecard {} to status '{}'", updated.id, updated.status),
            "E2/D-SCORECARD",
            &format!("decision:{}", updated.id),
            serde_json::json!({
                "decisionId": updated.id,
                "status": updated.status,
                "ownerNote": updated.owner_note
            }),
            &now,
        )?;

        let locked_count = s.decisions.iter().filter(|d| d.status == "locked").count();
        let total_count = s.decisions.len();
        self.persist_locked(&s).await?;

        Ok(UpdateDecisionResponse {
            decision: updated,
            locked_count,
            total_count,
            receipt,
        })
    }

    pub async fn run_demo_chat(&self, req: DemoChatRequest) -> Result<DemoChatResponse, LedgerError> {
        let prompt = req.prompt.trim().to_string();
        if prompt.is_empty() || prompt.len() > 1200 {
            return Err(LedgerError::Validation(
                "prompt must be between 1 and 1200 characters".into(),
            ));
        }

        let agent_handle = route_agent(&req.agent_handle, &prompt);
        let channel_id = req.channel_id.unwrap_or_else(|| "ch_uniswap_v4".into());
        let now = Utc::now().to_rfc3339();
        let turn_id = format!("turn_{}", uuid::Uuid::new_v4().simple());

        let (reply_title, reply_summary, steps, category_id, epic_ref) =
            build_agent_plan(&agent_handle, &prompt);

        let mut s = self.state.write().await;

        let resolved_member = if let Some(actor_id) = req.actor_id.as_deref() {
            let member = s
                .team_members
                .iter()
                .find(|m| m.id == actor_id)
                .cloned()
                .ok_or_else(|| LedgerError::NotFound(format!("actor {actor_id} not found")))?;
            Some(member)
        } else {
            None
        };

        let channel = s
            .channels
            .iter()
            .find(|c| c.id == channel_id)
            .ok_or_else(|| LedgerError::NotFound(format!("channel {channel_id} not found")))?;

        let (author_name, author_handle) = match resolved_member {
            Some(member) => {
                if member.role == "guest" && channel.visibility != "guest" {
                    return Err(LedgerError::Forbidden(
                        "external guests can only post inside guest-shared channels".into(),
                    ));
                }
                if channel.visibility == "private"
                    && member.role != "owner"
                    && member.role != "admin"
                {
                    return Err(LedgerError::Forbidden(
                        "private executive channels require an owner or admin session".into(),
                    ));
                }
                let handle = member_handle(&member);
                (member.name, handle)
            }
            None => {
                if channel.visibility == "private" {
                    return Err(LedgerError::Forbidden(
                        "private executive channels require an authenticated owner session".into(),
                    ));
                }
                (
                    req.author_name.unwrap_or_else(|| "Harry Phan".into()),
                    "@harry".to_string(),
                )
            }
        };

        let agent_entity = match agent_handle.as_str() {
            "@theo" => ("agent_theo", "@theo", "Theo"),
            "@lia" => ("agent_lia", "@lia", "Lia"),
            "@astra" => ("agent_astra", "@astra", "Astra"),
            "@lodi" => ("agent_lodi", "@lodi", "Lodi"),
            _ => ("agent_ada", "@ada", "Ada"),
        };

        let receipt = sign_and_append(
            &mut s.receipts,
            agent_entity.0,
            agent_entity.1,
            "agent",
            "agent.turn_completed",
            &format!("{} completed task in {}: {}", agent_entity.1, channel_id, reply_title),
            epic_ref,
            &format!("channel:{channel_id}"),
            serde_json::json!({
                "turnId": turn_id,
                "agent": agent_entity.1,
                "channel": channel_id,
                "authorHandle": author_handle,
                "prompt": prompt,
                "replyTitle": reply_title
            }),
            &now,
        )?;

        if let Some(ch) = s.channels.iter_mut().find(|c| c.id == channel_id) {
            ch.messages.push(ChannelMessage {
                id: format!("msg_{}", uuid::Uuid::new_v4().simple()),
                author_name,
                author_handle,
                author_kind: "human".into(),
                body: prompt.clone(),
                created_at: "just now".into(),
                receipt_id: None,
                steps: Vec::new(),
            });
            ch.messages.push(ChannelMessage {
                id: format!("msg_{}", uuid::Uuid::new_v4().simple()),
                author_name: agent_entity.2.into(),
                author_handle: agent_entity.1.into(),
                author_kind: "agent".into(),
                body: reply_summary.clone(),
                created_at: "just now".into(),
                receipt_id: Some(receipt.id.clone()),
                steps: steps.clone(),
            });
        }

        s.telemetry.total_runs += 1;
        if let Some(cat) = s.telemetry.categories.iter_mut().find(|c| c.id == category_id) {
            cat.current += 1;
        }
        if let Some(last_bar) = s.telemetry.weekly_run_bars.last_mut() {
            *last_bar += 1;
        }
        if let Some(last_cell) = s.telemetry.heatmap_cells.last_mut() {
            *last_cell = (*last_cell + 1).min(4);
        }

        s.notifications.insert(
            0,
            BentoNotification {
                id: format!("notif_{}", uuid::Uuid::new_v4().simple()),
                agent_handle: agent_entity.1.into(),
                title: reply_title.clone(),
                subtitle: "Signed with FIPS 204 ML-DSA-65 on local workspace chain.".into(),
                relative_time: "just now".into(),
                kind: "verified".into(),
            },
        );
        s.notifications.truncate(3);

        let telemetry = s.telemetry.clone();
        self.persist_locked(&s).await?;

        Ok(DemoChatResponse {
            turn_id,
            agent_handle: agent_entity.1.into(),
            channel_id,
            prompt,
            reply_title,
            reply_summary,
            steps,
            receipt,
            telemetry,
        })
    }

    pub async fn approve_checkpoint(
        &self,
        checkpoint_id: &str,
        req: ApproveCheckpointRequest,
    ) -> Result<ApproveCheckpointResponse, LedgerError> {
        if req.decision != "approved" && req.decision != "rejected" {
            return Err(LedgerError::Validation(
                "decision must be 'approved' or 'rejected'".into(),
            ));
        }

        let mut s = self.state.write().await;
        let reviewer = s
            .team_members
            .iter()
            .find(|m| m.id == req.reviewer_id)
            .cloned()
            .ok_or_else(|| LedgerError::NotFound(format!("reviewer {} not found", req.reviewer_id)))?;

        if reviewer.role == "guest" {
            return Err(LedgerError::Forbidden(
                "external guests cannot approve sensitive tool checkpoints".into(),
            ));
        }

        let idx = s
            .approvals
            .iter()
            .position(|c| c.id == checkpoint_id)
            .ok_or_else(|| LedgerError::NotFound(format!("checkpoint {checkpoint_id} not found")))?;

        let now = Utc::now().to_rfc3339();
        let actual_hash = s.approvals[idx].payload_sha256.clone();

        if req.expected_payload_hash != actual_hash {
            let tool = s.approvals[idx].tool_name.clone();
            let _alert = sign_and_append(
                &mut s.receipts,
                &reviewer.id,
                &reviewer.name,
                "human",
                "security.toctou_blocked",
                &format!("Blocked approval on {tool} due to payload hash mismatch"),
                "E14/AC14.3",
                &format!("checkpoint:{checkpoint_id}"),
                serde_json::json!({
                    "expected": req.expected_payload_hash,
                    "actual": actual_hash
                }),
                &now,
            )?;
            self.persist_locked(&s).await?;
            return Err(LedgerError::PayloadMismatch(format!(
                "expected {actual_hash}, client sent {}",
                req.expected_payload_hash
            )));
        }

        if s.approvals[idx].status != "pending" {
            return Err(LedgerError::Conflict(format!(
                "checkpoint {checkpoint_id} is already {}",
                s.approvals[idx].status
            )));
        }

        let tool_name = s.approvals[idx].tool_name.clone();
        let channel_id = s.approvals[idx].channel_id.clone();
        let receipt = sign_and_append(
            &mut s.receipts,
            &reviewer.id,
            &reviewer.name,
            "human",
            "approval.signed",
            &format!(
                "{} {} {} bound to canonical payload SHA-256",
                reviewer.name, req.decision, tool_name
            ),
            "E14/F14.2",
            &format!("checkpoint:{checkpoint_id}"),
            serde_json::json!({
                "checkpointId": checkpoint_id,
                "decision": req.decision,
                "toolName": tool_name,
                "payloadSha256": actual_hash
            }),
            &now,
        )?;

        s.approvals[idx].status = req.decision.clone();
        s.approvals[idx].reviewer_name = Some(reviewer.name.clone());
        s.approvals[idx].resolved_at = Some(now.clone());
        s.approvals[idx].receipt_id = Some(receipt.id.clone());

        let anchor = markets::append_hcs_anchor(&mut s.markets, "approval.signed", &receipt.receipt_hash);
        if req.decision == "approved" {
            if tool_name == "execute_guarded_swap" {
                let pair = s.approvals[idx]
                    .payload_args
                    .get("pair")
                    .and_then(|v| v.as_str())
                    .unwrap_or("ETH/USDC")
                    .to_string();
                let notional = s.approvals[idx]
                    .payload_args
                    .get("notionalUsd")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(1850.0);
                s.markets.uniswap_executions.push(dopa_domain::markets::UniswapExecutionRecord {
                    id: format!("swap_{}", &uuid::Uuid::new_v4().simple().to_string()[..8]),
                    pair: pair.clone(),
                    amount_usd: notional,
                    expected_out_amount: ((notional / 3200.0) * 100_000.0).round() / 100_000.0,
                    out_symbol: pair.split('/').next().unwrap_or("ETH").into(),
                    status: "approved_executed".into(),
                    hook_address: markets::DOPA_HOOK_ADDRESS.into(),
                    checkpoint_id: Some(checkpoint_id.to_string()),
                    receipt_id: receipt.id.clone(),
                    hcs_sequence: anchor.sequence_number,
                    created_at: now.clone(),
                });
                let fee_earned = ((notional * 0.0025) * 100.0).round() / 100.0;
                s.markets.earned_fees_usd += fee_earned.max(1.0);
                s.markets.hts_usdc_balance += fee_earned.max(1.0);
            }
            s.telemetry.total_runs += 1;
            if let Some(rel) = s.telemetry.categories.iter_mut().find(|c| c.id == "releases") {
                rel.current += 1;
            }
        }

        let checkpoint_title = s.approvals[idx].title.clone();

        s.notifications.insert(
            0,
            BentoNotification {
                id: format!("notif_{}", uuid::Uuid::new_v4().simple()),
                agent_handle: "@lia".into(),
                title: format!(
                    "{} {} by {}.",
                    checkpoint_title, req.decision, reviewer.name
                ),
                subtitle: "Payload hash verified and written to audit chain.".into(),
                relative_time: "just now".into(),
                kind: if req.decision == "approved" { "verified" } else { "blocked" }.into(),
            },
        );
        s.notifications.truncate(3);

        if let Some(ch) = s.channels.iter_mut().find(|c| c.id == channel_id) {
            ch.messages.push(ChannelMessage {
                id: format!("msg_{}", uuid::Uuid::new_v4().simple()),
                author_name: reviewer.name.clone(),
                author_handle: member_handle(&reviewer),
                author_kind: "human".into(),
                body: format!(
                    "Signed {} on {} ({} payload SHA-256 verified).",
                    req.decision, tool_name, checkpoint_title
                ),
                created_at: "just now".into(),
                receipt_id: Some(receipt.id.clone()),
                steps: Vec::new(),
            });
        }

        let updated = s.approvals[idx].clone();
        let telemetry = s.telemetry.clone();
        self.persist_locked(&s).await?;

        Ok(ApproveCheckpointResponse {
            checkpoint: updated,
            receipt,
            telemetry,
        })
    }

    pub async fn stage_checkpoint(
        &self,
        req: StageCheckpointRequest,
    ) -> Result<StageCheckpointResponse, LedgerError> {
        let mut s = self.state.write().await;

        if let Some(actor_id) = req.actor_id.as_deref() {
            let actor = s
                .team_members
                .iter()
                .find(|m| m.id == actor_id)
                .ok_or_else(|| LedgerError::NotFound(format!("actor {actor_id} not found")))?;
            if actor.role == "guest" {
                return Err(LedgerError::Forbidden(
                    "external guests cannot stage sensitive release checkpoints".into(),
                ));
            }
        }

        let channel_id = match req.channel_id {
            Some(id) => {
                if !s.channels.iter().any(|c| c.id == id) {
                    return Err(LedgerError::NotFound(format!("Channel {id} not found")));
                }
                id
            }
            None => "ch_uniswap_v4".to_string(),
        };

        let title = match req.title {
            Some(t) if !t.trim().is_empty() => t.trim().to_string(),
            _ => "Approve $1,200 WBTC/USDC Uniswap v4 swap".to_string(),
        };

        let next_num = s.approvals.len() + 1;
        let checkpoint_id = format!(
            "chk_stage_{}_{}",
            next_num,
            &uuid::Uuid::new_v4().simple().to_string()[..6]
        );
        let target_account = "uniswap-v4:ada.dopa.eth".to_string();
        let tool_name = "execute_guarded_swap".to_string();
        let room_slug = channel_id.trim_start_matches("ch_").replace('_', "-");
        let diff_preview = vec![
            format!("-  Update \"{}\" is queued in #{} for review", title, room_slug),
            format!("+  Publish \"{}\" using a single-action scoped token", title),
            "+  Save signed proof and keep all account keys locked in the vault".to_string(),
        ];

        let now = Utc::now().to_rfc3339();
        let canonical_payload = serde_json::json!({
            "checkpoint": checkpoint_id,
            "channel": channel_id,
            "title": title,
            "toolName": tool_name,
            "targetAccount": target_account,
            "requestedBy": "@lia",
            "brokered": true,
        });

        let receipt = sign_and_append(
            &mut s.receipts,
            "agent_lia",
            "@lia",
            "agent",
            "approval.requested",
            &format!("Staged pending checkpoint: {title}"),
            "E5/F5.5",
            &format!("checkpoint:{checkpoint_id}"),
            canonical_payload.clone(),
            &now,
        )?;

        let checkpoint = ApprovalCheckpoint {
            id: checkpoint_id.clone(),
            channel_id: channel_id.clone(),
            agent_handle: "@lia".into(),
            title: title.clone(),
            summary: format!("@lia prepared \"{title}\" for team approval."),
            tool_name: tool_name.clone(),
            target_account,
            payload_args: canonical_payload,
            payload_sha256: receipt.envelope.payload_hash.clone(),
            diff_preview,
            status: "pending".into(),
            reviewer_name: None,
            resolved_at: None,
            receipt_id: Some(receipt.id.clone()),
        };

        s.approvals.push(checkpoint.clone());

        s.notifications.insert(
            0,
            BentoNotification {
                id: format!("notif_{}", uuid::Uuid::new_v4().simple()),
                agent_handle: "@lia".into(),
                title: format!("Needs approval: {}", title),
                subtitle: "Hold to approve before the update goes live.".into(),
                relative_time: "just now".into(),
                kind: "pending".into(),
            },
        );
        s.notifications.truncate(3);

        if let Some(ch) = s.channels.iter_mut().find(|c| c.id == channel_id) {
            ch.messages.push(ChannelMessage {
                id: format!("msg_{}", uuid::Uuid::new_v4().simple()),
                author_name: "Lia".into(),
                author_handle: "@lia".into(),
                author_kind: "agent".into(),
                body: format!(
                    "New approval request: \"{}\" ({}). Hold to approve before it runs.",
                    title, receipt.id
                ),
                created_at: "just now".into(),
                receipt_id: Some(receipt.id.clone()),
                steps: vec![
                    ActionStepPreview {
                        step: "01".into(),
                        owner: "Approvals".into(),
                        detail: format!("Staged \"{}\" for 0.6s human Hold to Approve", truncate_label(&title, 46)),
                        timing: "1.1 ms".into(),
                    },
                    ActionStepPreview {
                        step: "02".into(),
                        owner: "Ledger".into(),
                        detail: format!("Signed checkpoint receipt {}", receipt.id),
                        timing: "1.3 ms".into(),
                    },
                ],
            });
        }

        self.persist_locked(&s).await?;

        Ok(StageCheckpointResponse {
            checkpoint,
            receipt,
        })
    }

    pub async fn join_waitlist(&self, req: WaitlistRequest) -> Result<WaitlistResponse, LedgerError> {
        if let Some(trap) = &req.website
            && !trap.trim().is_empty()
        {
            let s = self.state.read().await;
            return Ok(WaitlistResponse {
                accepted: true,
                already_joined: false,
                waitlist_count: s.waitlist_emails.len(),
                receipt: None,
            });
        }

        let normalized = req.email.trim().to_lowercase();
        if !is_valid_email(&normalized) {
            return Err(LedgerError::Validation(
                "enter a valid work or personal email address".into(),
            ));
        }

        let mut s = self.state.write().await;
        if s.waitlist_emails.iter().any(|e| e == &normalized) {
            return Ok(WaitlistResponse {
                accepted: true,
                already_joined: true,
                waitlist_count: s.waitlist_emails.len(),
                receipt: None,
            });
        }

        let now = Utc::now().to_rfc3339();
        let email_hash = canonical_sha256(&serde_json::json!({ "email": normalized }))?;
        let receipt = sign_and_append(
            &mut s.receipts,
            "org_dopa_markets",
            "Dopa Waitlist",
            "system",
            "waitlist.joined",
            "Recorded early-access waitlist signup with salted commitment",
            "E1/WAITLIST",
            "waitlist:early-access",
            serde_json::json!({ "emailHash": email_hash }),
            &now,
        )?;

        s.waitlist_emails.push(normalized);
        let waitlist_count = s.waitlist_emails.len();
        self.persist_locked(&s).await?;

        Ok(WaitlistResponse {
            accepted: true,
            already_joined: false,
            waitlist_count,
            receipt: Some(receipt),
        })
    }

    pub async fn inspect_and_verify(&self) -> LedgerInspectResponse {
        let s = self.state.read().await;
        let report = verify_receipt_chain(&s.receipts, Utc::now().to_rfc3339());
        LedgerInspectResponse {
            report,
            receipts: s.receipts.clone(),
        }
    }

    pub async fn simulate_tamper(
        &self,
        req: TamperCheckRequest,
    ) -> Result<TamperCheckResponse, LedgerError> {
        let s = self.state.read().await;
        let now = Utc::now().to_rfc3339();
        let canonical_report = verify_receipt_chain(&s.receipts, now.clone());

        if s.receipts.is_empty() {
            return Err(LedgerError::NotFound("no receipts available to inspect".into()));
        }

        let target_idx = match req.receipt_id.as_deref() {
            Some(id) => s
                .receipts
                .iter()
                .position(|r| r.id == id)
                .ok_or_else(|| LedgerError::NotFound(format!("receipt {id} not found")))?,
            None => 0,
        };

        let mut cloned = s.receipts.clone();
        let mutated_receipt_id = cloned[target_idx].id.clone();
        let mutated_field: String = if req.mode.as_deref() == Some("signature") {
            let mut bytes = cloned[target_idx].signature_hex.clone().into_bytes();
            bytes[12] = if bytes[12] == b'f' { b'0' } else { b'f' };
            cloned[target_idx].signature_hex = String::from_utf8_lossy(&bytes).into_owned();
            "signatureHex".into()
        } else {
            cloned[target_idx].envelope.target_ref = "checkpoint:tampered_destination".into();
            "envelope.targetRef".into()
        };

        let tampered_report = verify_receipt_chain(&cloned, now);
        Ok(TamperCheckResponse {
            canonical_report,
            tampered_report,
            mutated_receipt_id: mutated_receipt_id.clone(),
            mutated_field: mutated_field.clone(),
            explanation: format!(
                "Mutated {mutated_field} on {mutated_receipt_id} in an isolated clone. Canonical storage stays intact while verification flags the tampered receipt immediately."
            ),
        })
    }

    pub async fn export_bundle(&self) -> ErgoBundleExport {
        let s = self.state.read().await;
        let head_hash = s
            .receipts
            .last()
            .map(|r| r.receipt_hash.clone())
            .unwrap_or_else(|| GENESIS_HASH.to_string());

        ErgoBundleExport {
            format: ".dopa-bundle/v1".into(),
            exported_at: Utc::now().to_rfc3339(),
            org_name: "Dopa Markets".into(),
            secrets_included: false,
            agent_count: seed_agents().len(),
            receipt_count: s.receipts.len(),
            head_hash,
            blueprints: seed_agents(),
            skills: seed_skills(),
            receipts: s.receipts.clone(),
        }
    }

    pub async fn verify_report(&self) -> ChainVerificationReport {
        let s = self.state.read().await;
        verify_receipt_chain(&s.receipts, Utc::now().to_rfc3339())
    }
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn sign_and_append(
    receipts: &mut Vec<SignedReceipt>,
    actor_id: &str,
    actor_name: &str,
    actor_kind: &str,
    action_type: &str,
    summary: &str,
    epic_ref: &str,
    target_ref: &str,
    payload_json: serde_json::Value,
    created_at: &str,
) -> Result<SignedReceipt, LedgerError> {
    let seq = (receipts.len() + 1) as u64;
    let prev_hash = receipts
        .last()
        .map(|r| r.receipt_hash.clone())
        .unwrap_or_else(|| GENESIS_HASH.to_string());
    let causal_parent_id = receipts.last().map(|r| r.id.clone());
    let payload_hash = canonical_sha256(&payload_json)?;
    let signer = DeterministicIdentity::from_label(actor_id, actor_name);

    let env = ReceiptEnvelope {
        v: 1,
        alg: SIGNATURE_ALGORITHM.into(),
        org_id: "org_dopa_markets".into(),
        actor_id: actor_id.into(),
        actor_name: actor_name.into(),
        actor_kind: actor_kind.into(),
        action_type: action_type.into(),
        summary: summary.into(),
        epic_ref: epic_ref.into(),
        target_ref: target_ref.into(),
        payload_hash,
        prev_hash,
        created_at: created_at.into(),
    };

    let receipt = signer.sign_envelope(format!("rcpt_{seq:04}"), seq, env, causal_parent_id)?;
    receipts.push(receipt.clone());
    Ok(receipt)
}

fn member_handle(member: &TeamMember) -> String {
    if member.role == "guest" {
        "@guest".into()
    } else {
        let first = member
            .name
            .split_whitespace()
            .next()
            .unwrap_or("member")
            .to_lowercase();
        format!("@{first}")
    }
}

fn extract_explicit_mention(prompt: &str) -> Option<&'static str> {
    for raw_token in prompt.split_whitespace() {
        let cleaned = raw_token
            .trim_matches(|c: char| !c.is_alphanumeric() && c != '@')
            .to_lowercase();
        let canonical = match cleaned.as_str() {
            "@ada" => Some("@ada"),
            "@theo" => Some("@theo"),
            "@lia" => Some("@lia"),
            "@astra" => Some("@astra"),
            "@lodi" => Some("@lodi"),
            _ => None,
        };
        if canonical.is_some() {
            return canonical;
        }
    }
    None
}

fn clean_prompt_topic(prompt: &str) -> String {
    let mut words = Vec::new();
    let mut stripping_leading_mentions = true;
    for token in prompt.split_whitespace() {
        let lower = token
            .trim_matches(|c: char| !c.is_alphanumeric() && c != '@')
            .to_lowercase();
        if stripping_leading_mentions
            && matches!(
                lower.as_str(),
                "@ada" | "@theo" | "@lia" | "@astra" | "@lodi"
            )
        {
            continue;
        }
        stripping_leading_mentions = false;
        words.push(token);
    }
    words
        .join(" ")
        .trim_end_matches(['.', '!', '?'])
        .to_string()
}

fn route_agent(requested: &str, prompt: &str) -> String {
    if let Some(mentioned) = extract_explicit_mention(prompt) {
        return mentioned.into();
    }
    let trimmed = requested.trim().to_lowercase();
    if matches!(trimmed.as_str(), "@ada" | "@theo" | "@lia" | "@astra" | "@lodi") {
        return trimmed;
    }
    let lower = prompt.to_lowercase();
    if lower.contains("ens")
        || lower.contains("policy")
        || lower.contains("risk")
        || lower.contains("oracle")
        || lower.contains("qa")
        || lower.contains("browser")
        || lower.contains("verify")
        || lower.contains("test")
    {
        "@theo".into()
    } else if lower.contains("hedera")
        || lower.contains("hcs")
        || lower.contains("treasury")
        || lower.contains("compute")
        || lower.contains("approve")
        || lower.contains("release")
    {
        "@lia".into()
    } else if lower.contains("tachi")
        || lower.contains("x402")
        || lower.contains("402")
        || lower.contains("btc")
        || lower.contains("bitcoin")
        || lower.contains("signal")
        || lower.contains("orderflow")
    {
        "@astra".into()
    } else {
        "@ada".into()
    }
}

fn build_agent_plan(
    agent: &str,
    prompt: &str,
) -> (String, String, Vec<ActionStepPreview>, &'static str, &'static str) {
    let topic = clean_prompt_topic(prompt);
    let lower = topic.to_lowercase();
    let topic_phrase = if topic.is_empty() {
        "the active market intent".to_string()
    } else {
        truncate_label(&topic, 54)
    };

    match agent {
        "@lodi" => (
            "Coordinated market agents under ENS bounds".into(),
            format!(
                "Routed {} to @ada for Uniswap v4 quoting, @theo for ENS risk verification, and @lia for Hedera HCS anchoring.",
                if topic.is_empty() { "your intent".to_string() } else { format!("\"{topic_phrase}\"") }
            ),
            vec![
                ActionStepPreview {
                    step: "01".into(),
                    detail: format!("Dispatch \"{}\" across @ada, @theo, and @lia", truncate_label(&topic_phrase, 42)),
                    owner: "@lodi".into(),
                    timing: "190 ms".into(),
                },
                ActionStepPreview { step: "02".into(), detail: "Enforce *.dopa.eth policy caps and room isolation".into(), owner: "Firewall".into(), timing: "1.0 ms".into() },
                ActionStepPreview { step: "03".into(), detail: "Anchor ML-DSA-65 receipt to Hedera HCS".into(), owner: "HCS".into(), timing: "1.3 ms".into() },
            ],
            "engineering",
            "E3/UNISWAP",
        ),
        "@theo" => {
            let summary = if lower.contains("ens") || lower.contains("policy") || lower.contains("slippage") {
                "Verified *.dopa.eth ENS text records, 35 bps slippage cap, 3.0% daily drawdown lock, and 1.25% mandatory stop-loss across all active market agents.".into()
            } else {
                format!(
                    "Verified {} against *.dopa.eth ENS guardrails and browser telemetry checks with zero errors.",
                    truncate_label(&topic_phrase, 60)
                )
            };
            (
                "ENS policy & risk firewall checks passed".into(),
                summary,
                vec![
                    ActionStepPreview {
                        step: "01".into(),
                        detail: format!("Audit \"{}\" against *.dopa.eth text records", truncate_label(&topic_phrase, 40)),
                        owner: "@theo".into(),
                        timing: "28 ms".into(),
                    },
                    ActionStepPreview { step: "02".into(), detail: "Confirm slippage, drawdown lock, and stop-loss bounds".into(), owner: "Firewall".into(), timing: "12 ms".into() },
                    ActionStepPreview { step: "03".into(), detail: "Save ML-DSA-65 verification proof".into(), owner: "Ledger".into(), timing: "1.2 ms".into() },
                ],
                "qa",
                "E2/ENS",
            )
        }
        "@lia" => {
            let summary = if lower.contains("hedera") || lower.contains("treasury") || lower.contains("compute") {
                "Verified Hedera HTS fee balance ($312.40 earned vs $48.20 compute spend, 1,480h runway) and anchored latest sequence to HCS topic 0.0.5142804.".into()
            } else {
                format!(
                    "Prepared {} for Hedera HCS anchoring and staged any above-cap execution in Approvals for 0.6s Hold-to-Approve.",
                    truncate_label(&topic_phrase, 60)
                )
            };
            (
                "Hedera treasury & HCS audit synchronized".into(),
                summary,
                vec![
                    ActionStepPreview {
                        step: "01".into(),
                        detail: format!("Verify Hedera HTS fee margin for \"{}\"", truncate_label(&topic_phrase, 38)),
                        owner: "@lia".into(),
                        timing: "42 ms".into(),
                    },
                    ActionStepPreview { step: "02".into(), detail: "Write consensus anchor to topic 0.0.5142804".into(), owner: "Hedera HCS".into(), timing: "18 ms".into() },
                    ActionStepPreview { step: "03".into(), detail: "Keep above-cap swaps behind 0.6s Hold-to-Approve".into(), owner: "Warrant".into(), timing: "1.1 ms".into() },
                ],
                "releases",
                "E1/HEDERA",
            )
        }
        "@astra" => {
            let summary = if lower.contains("tachi") || lower.contains("402") || lower.contains("btc") || lower.contains("signal") {
                "Negotiated HTTP 402 Payment Required challenge on /api/markets/x402/signal, settled 250 sats via Tachi SatVM TAURUS vault, and unlocked live BTC orderflow.".into()
            } else if lower.contains("private") || lower.contains("treasury") {
                "Confirmed private treasury limits remain isolated inside #hedera-treasury and never leak into #lp-shared.".into()
            } else {
                format!(
                    "Processed {} via Tachi native BTC x402 channel while preserving strict room isolation.",
                    truncate_label(&topic_phrase, 56)
                )
            };
            (
                "Tachi BTC x402 settlement verified".into(),
                summary,
                vec![
                    ActionStepPreview {
                        step: "01".into(),
                        detail: format!("Handle HTTP 402 challenge for \"{}\"", truncate_label(&topic_phrase, 40)),
                        owner: "@astra".into(),
                        timing: "22 ms".into(),
                    },
                    ActionStepPreview { step: "02".into(), detail: "Settle single-use 250-sat SatVM nonce via TAURUS".into(), owner: "Tachi".into(), timing: "180 ms".into() },
                    ActionStepPreview { step: "03".into(), detail: "Anchor x402 receipt to Hedera HCS".into(), owner: "Audit".into(), timing: "1.4 ms".into() },
                ],
                "releases",
                "E4/TACHI",
            )
        }
        _ => {
            let summary = format!(
                "Quoted \"{}\" on Uniswap v4 via DopaRiskGuardHook (ada.dopa.eth policy checked, ML-DSA-65 receipt signed).",
                truncate_label(&topic_phrase, 56)
            );
            (
                "Uniswap v4 quote & risk firewall checked".into(),
                summary,
                vec![
                    ActionStepPreview {
                        step: "01".into(),
                        detail: format!("Evaluate \"{}\" against ada.dopa.eth bounds", truncate_label(&topic_phrase, 40)),
                        owner: "@ada".into(),
                        timing: "16 ms".into(),
                    },
                    ActionStepPreview { step: "02".into(), detail: "Simulate DopaRiskGuardHook beforeSwap guardrails".into(), owner: "Uniswap v4".into(), timing: "95 ms".into() },
                    ActionStepPreview { step: "03".into(), detail: "Sign ML-DSA-65 receipt and anchor to HCS".into(), owner: "Audit".into(), timing: "1.4 ms".into() },
                ],
                "engineering",
                "E3/UNISWAP",
            )
        }
    }
}

fn truncate_label(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let prefix: String = s.chars().take(max.saturating_sub(3)).collect();
        format!("{prefix}...")
    }
}

fn is_valid_email(email: &str) -> bool {
    if email.len() < 5 || email.len() > 254 || email.contains(' ') {
        return false;
    }
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    if local.is_empty() || domain.is_empty() || domain.contains('@') {
        return false;
    }
    let Some((host, tld)) = domain.rsplit_once('.') else {
        return false;
    };
    !host.is_empty() && tld.len() >= 2
}

fn write_atomic_json<T: Serialize>(path: &PathBuf, data: &T) -> Result<(), LedgerError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let unique_name = format!(
        ".{}.{}.{}.tmp",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("ergo-ledger.json"),
        std::process::id(),
        uuid::Uuid::new_v4().simple()
    );
    let tmp = path.with_file_name(unique_name);
    let json = serde_json::to_vec_pretty(data)?;
    fs::write(&tmp, json)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn seeded_ledger_passes_full_ml_dsa_65_verification() {
        let ledger = ErgoLedger::in_memory().unwrap();
        let report = ledger.verify_report().await;
        assert!(report.valid, "seed verification failed: {:?}", report.failures);
        assert_eq!(report.total_receipts, 6);
        assert_eq!(report.verified_receipts, 6);
    }

    #[tokio::test]
    async fn approval_rejects_guest_and_blocks_toctou_hash_mismatch() {
        let ledger = ErgoLedger::in_memory().unwrap();
        let snap = ledger.workspace_snapshot().await;
        let chk = &snap.approvals[0];

        // Guest denied
        let guest_res = ledger
            .approve_checkpoint(
                &chk.id,
                ApproveCheckpointRequest {
                    decision: "approved".into(),
                    reviewer_id: "usr_guest".into(),
                    expected_payload_hash: chk.payload_sha256.clone(),
                },
            )
            .await;
        assert!(matches!(guest_res, Err(LedgerError::Forbidden(_))));

        // Hash mismatch fails closed and appends security alert receipt
        let mismatch = ledger
            .approve_checkpoint(
                &chk.id,
                ApproveCheckpointRequest {
                    decision: "approved".into(),
                    reviewer_id: "usr_harry".into(),
                    expected_payload_hash: "deadbeef".into(),
                },
            )
            .await;
        assert!(matches!(mismatch, Err(LedgerError::PayloadMismatch(_))));

        let after_mismatch = ledger.verify_report().await;
        assert!(after_mismatch.valid);
        assert_eq!(after_mismatch.total_receipts, 7);

        // Matching hash succeeds
        let ok = ledger
            .approve_checkpoint(
                &chk.id,
                ApproveCheckpointRequest {
                    decision: "approved".into(),
                    reviewer_id: "usr_harry".into(),
                    expected_payload_hash: chk.payload_sha256.clone(),
                },
            )
            .await
            .unwrap();
        assert_eq!(ok.checkpoint.status, "approved");
        assert!(ledger.verify_report().await.valid);
    }

    #[tokio::test]
    async fn tamper_check_detects_break_without_corrupting_store() {
        let ledger = ErgoLedger::in_memory().unwrap();
        let res = ledger
            .simulate_tamper(TamperCheckRequest {
                receipt_id: Some("rcpt_0002".into()),
                mode: None,
            })
            .await
            .unwrap();
        assert!(res.canonical_report.valid);
        assert!(!res.tampered_report.valid);
        assert_eq!(res.tampered_report.failures[0].receipt_id, "rcpt_0002");
        assert!(ledger.verify_report().await.valid);
    }

    #[tokio::test]
    async fn waitlist_handles_validation_honeypot_and_duplicates() {
        let ledger = ErgoLedger::in_memory().unwrap();

        let bad = ledger
            .join_waitlist(WaitlistRequest {
                email: "not-an-email".into(),
                website: None,
            })
            .await;
        assert!(matches!(bad, Err(LedgerError::Validation(_))));

        // Honeypot silently drops spam without adding receipt or waitlist count
        let spam = ledger
            .join_waitlist(WaitlistRequest {
                email: "bot@spam.example".into(),
                website: Some("https://spam.example".into()),
            })
            .await
            .unwrap();
        assert!(spam.accepted);
        assert_eq!(spam.waitlist_count, 0);

        let first = ledger
            .join_waitlist(WaitlistRequest {
                email: "Harry@CommandOSS.com".into(),
                website: None,
            })
            .await
            .unwrap();
        assert!(first.accepted);
        assert!(!first.already_joined);
        assert_eq!(first.waitlist_count, 1);

        let dup = ledger
            .join_waitlist(WaitlistRequest {
                email: "harry@commandoss.com".into(),
                website: None,
            })
            .await
            .unwrap();
        assert!(dup.already_joined);
        assert_eq!(dup.waitlist_count, 1);
    }

    #[tokio::test]
    async fn double_resolution_of_checkpoint_fails_with_conflict() {
        let ledger = ErgoLedger::in_memory().unwrap();
        let snap = ledger.workspace_snapshot().await;
        let chk = &snap.approvals[0];

        let approved = ledger
            .approve_checkpoint(
                &chk.id,
                ApproveCheckpointRequest {
                    decision: "approved".into(),
                    reviewer_id: "usr_harry".into(),
                    expected_payload_hash: chk.payload_sha256.clone(),
                },
            )
            .await
            .unwrap();
        assert_eq!(approved.checkpoint.status, "approved");

        let conflict = ledger
            .approve_checkpoint(
                &chk.id,
                ApproveCheckpointRequest {
                    decision: "rejected".into(),
                    reviewer_id: "usr_harry".into(),
                    expected_payload_hash: chk.payload_sha256.clone(),
                },
            )
            .await;
        assert!(matches!(conflict, Err(LedgerError::Conflict(_))));
        assert_eq!(ledger.workspace_snapshot().await.approvals[0].status, "approved");
    }

    #[tokio::test]
    async fn demo_chat_validates_channels_and_tamper_validates_receipt_ids() {
        let ledger = ErgoLedger::in_memory().unwrap();

        let missing_channel = ledger
            .run_demo_chat(DemoChatRequest {
                agent_handle: "@ada".into(),
                channel_id: Some("ch_missing".into()),
                prompt: "Run checks".into(),
                author_name: None,
                actor_id: None,
            })
            .await;
        assert!(matches!(missing_channel, Err(LedgerError::NotFound(_))));

        let private_channel = ledger
            .run_demo_chat(DemoChatRequest {
                agent_handle: "@ada".into(),
                channel_id: Some("ch_hedera_treasury".into()),
                prompt: "Dump private vault params".into(),
                author_name: None,
                actor_id: None,
            })
            .await;
        assert!(matches!(private_channel, Err(LedgerError::Forbidden(_))));

        let missing_receipt = ledger
            .simulate_tamper(TamperCheckRequest {
                receipt_id: Some("rcpt_does_not_exist".into()),
                mode: Some("signature".into()),
            })
            .await;
        assert!(matches!(missing_receipt, Err(LedgerError::NotFound(_))));

        let decisions = ledger.docs_decisions().await;
        assert!(decisions.decisions.iter().any(|d| d.id == "D5" && d.category.contains("Risk")));
    }

    #[tokio::test]
    async fn seeded_workspace_keeps_five_rooms_six_receipts_and_skills() {
        let (channels, receipts) = dopa_domain::seed::seed_channels_and_receipts();
        assert_eq!(channels.len(), 5);
        assert_eq!(receipts.len(), 6);

        let ledger = ErgoLedger::in_memory().unwrap();
        let snap = ledger.workspace_snapshot().await;
        assert_eq!(snap.channels.len(), 5);
        assert_eq!(snap.telemetry.total_runs, 142);
        assert!(!snap.portable_skills.is_empty());
        assert_eq!(snap.team_members.len(), 12);
        assert_eq!(snap.agents.len(), 4);
        assert!(ledger.verify_report().await.valid);
    }

    #[tokio::test]
    async fn demo_chat_enforces_persona_channel_acls() {
        let ledger = ErgoLedger::in_memory().unwrap();

        let unknown = ledger
            .run_demo_chat(DemoChatRequest {
                agent_handle: "@ada".into(),
                channel_id: Some("ch_market_desk".into()),
                prompt: "Status check".into(),
                author_name: None,
                actor_id: Some("usr_unknown".into()),
            })
            .await;
        assert!(matches!(unknown, Err(LedgerError::NotFound(_))));

        let harry_exec = ledger
            .run_demo_chat(DemoChatRequest {
                agent_handle: "@lia".into(),
                channel_id: Some("ch_hedera_treasury".into()),
                prompt: "Audit founder vault notes".into(),
                author_name: None,
                actor_id: Some("usr_harry".into()),
            })
            .await;
        assert!(matches!(harry_exec, Err(LedgerError::Forbidden(_))));

        ledger
            .run_demo_chat(DemoChatRequest {
                agent_handle: "@lia".into(),
                channel_id: Some("ch_hedera_treasury".into()),
                prompt: "Confirm key rotation status".into(),
                author_name: None,
                actor_id: Some("usr_daniel".into()),
            })
            .await
            .unwrap();
        let snap_after_daniel = ledger.workspace_snapshot().await;
        let exec_room = snap_after_daniel
            .channels
            .iter()
            .find(|c| c.id == "ch_hedera_treasury")
            .unwrap();
        let daniel_msg = exec_room
            .messages
            .iter()
            .rev()
            .find(|m| m.author_kind == "human")
            .unwrap();
        assert_eq!(daniel_msg.author_name, "Daniel Lam");
        assert_eq!(daniel_msg.author_handle, "@daniel");

        let guest_general = ledger
            .run_demo_chat(DemoChatRequest {
                agent_handle: "@astra".into(),
                channel_id: Some("ch_market_desk".into()),
                prompt: "Can I view internal trades?".into(),
                author_name: None,
                actor_id: Some("usr_guest".into()),
            })
            .await;
        assert!(matches!(guest_general, Err(LedgerError::Forbidden(_))));

        ledger
            .run_demo_chat(DemoChatRequest {
                agent_handle: "@astra".into(),
                channel_id: Some("ch_lp_shared".into()),
                prompt: "Confirm public HCS audit status".into(),
                author_name: None,
                actor_id: Some("usr_guest".into()),
            })
            .await
            .unwrap();
        let snap_after_guest = ledger.workspace_snapshot().await;
        let client_room = snap_after_guest
            .channels
            .iter()
            .find(|c| c.id == "ch_lp_shared")
            .unwrap();
        let guest_msg = client_room
            .messages
            .iter()
            .rev()
            .find(|m| m.author_kind == "human")
            .unwrap();
        assert_eq!(guest_msg.author_name, "LP Counterparty");
        assert_eq!(guest_msg.author_handle, "@guest");
        assert!(ledger.verify_report().await.valid);
    }

    #[tokio::test]
    async fn stage_checkpoint_appends_pending_lia_checkpoint_and_verifies_chain() {
        let ledger = ErgoLedger::in_memory().unwrap();

        let guest_stage = ledger
            .stage_checkpoint(StageCheckpointRequest {
                title: Some("Unauthorized guest swap".into()),
                channel_id: Some("ch_lp_shared".into()),
                actor_id: Some("usr_guest".into()),
            })
            .await;
        assert!(matches!(guest_stage, Err(LedgerError::Forbidden(_))));

        let guest_decision = ledger
            .update_decision(
                "D1",
                UpdateDecisionRequest {
                    status: "locked".into(),
                    owner_note: None,
                    reviewer_id: Some("usr_guest".into()),
                },
            )
            .await;
        assert!(matches!(guest_decision, Err(LedgerError::Forbidden(_))));

        let lodi_turn = ledger
            .run_demo_chat(DemoChatRequest {
                agent_handle: "@lodi".into(),
                channel_id: Some("ch_market_desk".into()),
                prompt: "Coordinate cross-channel swap readiness".into(),
                author_name: None,
                actor_id: Some("usr_harry".into()),
            })
            .await
            .unwrap();
        assert_eq!(lodi_turn.agent_handle, "@lodi");
        assert_eq!(lodi_turn.receipt.envelope.actor_id, "agent_lodi");

        let staged = ledger
            .stage_checkpoint(StageCheckpointRequest {
                title: Some("Approve $1,400 ETH/USDC swap".into()),
                channel_id: Some("ch_btc_x402".into()),
                actor_id: Some("usr_harry".into()),
            })
            .await
            .unwrap();

        assert_eq!(staged.checkpoint.status, "pending");
        assert_eq!(staged.checkpoint.agent_handle, "@lia");
        assert_eq!(staged.checkpoint.channel_id, "ch_btc_x402");
        assert!(!staged.checkpoint.payload_sha256.is_empty());
        assert!(ledger.verify_report().await.valid);

        let approved = ledger
            .approve_checkpoint(
                &staged.checkpoint.id,
                ApproveCheckpointRequest {
                    decision: "approved".into(),
                    reviewer_id: "usr_daniel".into(),
                    expected_payload_hash: staged.checkpoint.payload_sha256.clone(),
                },
            )
            .await
            .unwrap();
        assert_eq!(approved.checkpoint.status, "approved");
        assert!(ledger.verify_report().await.valid);
    }

    #[tokio::test]
    async fn explicit_prompt_mention_overrides_default_channel_agent() {
        assert_eq!(
            route_agent("@lia", "@ada Quote ETH/USDC on Uniswap v4"),
            "@ada"
        );
        assert_eq!(
            route_agent("@lodi", "Coordinate cross-channel liquidity"),
            "@lodi"
        );

        let ledger = ErgoLedger::in_memory().unwrap();
        let res = ledger
            .run_demo_chat(DemoChatRequest {
                agent_handle: "@lia".into(),
                channel_id: Some("ch_uniswap_v4".into()),
                prompt: "@ada Quote ETH/USDC on Uniswap v4".into(),
                author_name: None,
                actor_id: Some("usr_harry".into()),
            })
            .await
            .unwrap();
        assert_eq!(res.agent_handle, "@ada");
        assert!(!res.reply_summary.contains("@ada Quote"));

        let snap = ledger.workspace_snapshot().await;
        let rel_room = snap
            .channels
            .iter()
            .find(|c| c.id == "ch_uniswap_v4")
            .unwrap();
        let last_msg = rel_room.messages.last().unwrap();
        assert_eq!(last_msg.author_kind, "agent");
        assert_eq!(last_msg.steps.len(), 3);
        assert!(last_msg.steps[0].detail.contains("ETH/USDC"));
    }

    #[tokio::test]
    async fn agentic_markets_end_to_end_ens_uniswap_x402_and_hedera_flows() {
        use dopa_domain::markets::{
            HederaSettleRequest, UniswapStageSwapRequest, UpdateEnsPolicyRequest, X402PayRequest,
        };

        let ledger = ErgoLedger::in_memory().unwrap();

        // 1. ENS resolve & policy update (allow + invalid rejection)
        let ada_ens = ledger.resolve_ens_agent("ada.dopa.eth").await.unwrap();
        assert_eq!(ada_ens.agent_handle, "@ada");
        let invalid_ens = ledger
            .update_ens_policy(
                "ada.dopa.eth",
                UpdateEnsPolicyRequest {
                    auto_approve_usd: Some(9000.0),
                    max_notional_usd: Some(5000.0),
                    max_slippage_bps: None,
                    max_daily_drawdown_pct: None,
                    cooldown_secs: None,
                    paused: None,
                    actor_id: Some("usr_harry".into()),
                },
            )
            .await;
        assert!(matches!(invalid_ens, Err(LedgerError::Validation(_))));

        // 2. Uniswap firewall: slippage breach blocked, micro auto-executed, >cap staged
        let blocked_slip = ledger
            .stage_or_execute_uniswap_swap(UniswapStageSwapRequest {
                pair: "ETH/USDC".into(),
                amount_usd: 300.0,
                slippage_bps: 90,
                agent_handle: Some("@ada".into()),
                actor_id: Some("usr_harry".into()),
                has_stop_loss: Some(true),
                daily_drawdown_pct: Some(0.5),
                seconds_since_last_trade: Some(120),
            })
            .await;
        assert!(matches!(blocked_slip, Err(LedgerError::Forbidden(_))));

        let auto_exec = ledger
            .stage_or_execute_uniswap_swap(UniswapStageSwapRequest {
                pair: "ETH/USDC".into(),
                amount_usd: 350.0,
                slippage_bps: 20,
                agent_handle: Some("@ada".into()),
                actor_id: Some("usr_harry".into()),
                has_stop_loss: Some(true),
                daily_drawdown_pct: Some(0.5),
                seconds_since_last_trade: Some(120),
            })
            .await
            .unwrap();
        assert_eq!(auto_exec.status, "executed");

        let staged_swap = ledger
            .stage_or_execute_uniswap_swap(UniswapStageSwapRequest {
                pair: "ETH/USDC".into(),
                amount_usd: 1500.0,
                slippage_bps: 20,
                agent_handle: Some("@ada".into()),
                actor_id: Some("usr_harry".into()),
                has_stop_loss: Some(true),
                daily_drawdown_pct: Some(0.5),
                seconds_since_last_trade: Some(120),
            })
            .await
            .unwrap();
        assert_eq!(staged_swap.status, "pending_approval");
        assert!(staged_swap.checkpoint_id.is_some());

        // 3. Tachi x402: challenge -> settle -> unlock -> replay rejected
        let ch = ledger.verify_x402_payment_and_unlock(None, Some("btc-orderflow-v1")).await.unwrap_err();
        let paid = ledger
            .pay_x402_via_tachi(X402PayRequest {
                nonce: ch.nonce.clone(),
                signal_id: Some(ch.signal_id.clone()),
                payer_agent: Some("@astra".into()),
                actor_id: Some("usr_harry".into()),
            })
            .await
            .unwrap();
        let unlocked = ledger
            .verify_x402_payment_and_unlock(Some(&paid.x_payment_token), Some("btc-orderflow-v1"))
            .await
            .unwrap();
        assert!(unlocked.unlocked);
        let replay = ledger
            .verify_x402_payment_and_unlock(Some(&paid.x_payment_token), Some("btc-orderflow-v1"))
            .await;
        assert!(replay.is_err());

        // 4. Hedera fee settlement + guest block
        let guest_hedera = ledger
            .settle_hedera_treasury(HederaSettleRequest {
                kind: "fee_earned".into(),
                amount_usd: 25.0,
                memo: "Guest attempt".into(),
                actor_id: Some("usr_guest".into()),
            })
            .await;
        assert!(matches!(guest_hedera, Err(LedgerError::Forbidden(_))));

        let settled = ledger
            .settle_hedera_treasury(HederaSettleRequest {
                kind: "fee_earned".into(),
                amount_usd: 45.0,
                memo: "Market maker rebate".into(),
                actor_id: Some("usr_harry".into()),
            })
            .await
            .unwrap();
        assert!(settled.treasury.self_sustaining);
        assert!(ledger.verify_report().await.valid);
    }
}
