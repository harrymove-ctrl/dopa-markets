use crate::{sign_and_append, ErgoLedger, LedgerError};
use chrono::Utc;
use dopa_crypto::sha256_hex;
use dopa_domain::markets::{
    build_ens_text_records, default_hedera_topic_id, hedera_mirror_message_url,
    hedera_mirror_topic_url, seed_ens_records, seed_hcs_anchors, seed_initial_executions,
    EnsAgentRecord, HederaHcsAnchor, HederaSettleRequest, HederaSettleResponse,
    HederaTreasurySnapshot, MarketStateSnapshot, UniswapExecutionRecord, UniswapQuoteRequest,
    UniswapQuoteResponse, UniswapStageSwapRequest, UniswapStageSwapResponse, UpdateEnsPolicyRequest,
    UpdateEnsPolicyResponse, X402Challenge, X402PayRequest, X402PaymentReceipt, X402SignalPayload,
    X402SignalResponse,
};
use dopa_domain::models::{ApprovalCheckpoint, BentoNotification, ChannelMessage};
use dopa_domain::risk_firewall::{evaluate_swap_policy, FirewallDecision};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub const DOPA_HOOK_ADDRESS: &str = "0xD09A440000000000000000000000000000004080";
pub const TAURUS_VAULT_ID: &str = "tb1qtaurus9dopa8agentic4markets0007x2";
pub const SATVM_VERIFIER_ADDR: &str = "0x5A70000000000000000000000000000000000402";
pub const X402_SIGNAL_PRICE_SATS: u64 = 250;
pub const X402_SIGNAL_PRICE_USD: f64 = 0.24;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MarketsPersistedState {
    pub topic_id: String,
    pub ens_records: Vec<EnsAgentRecord>,
    pub hbar_balance: f64,
    pub hts_usdc_balance: f64,
    pub earned_fees_usd: f64,
    pub compute_spend_usd: f64,
    pub hcs_anchors: Vec<HederaHcsAnchor>,
    pub uniswap_executions: Vec<UniswapExecutionRecord>,
    pub active_challenges: Vec<X402Challenge>,
    pub paid_tokens: Vec<(String, String)>, // (x_payment_token, signal_id)
    pub consumed_nonces: HashSet<String>,
    pub tachi_payments_count: usize,
}

pub(crate) fn default_markets_state(receipt_hashes: &[String]) -> MarketsPersistedState {
    let topic_id = default_hedera_topic_id();
    let hcs_anchors = seed_hcs_anchors(&topic_id, receipt_hashes);
    MarketsPersistedState {
        topic_id,
        ens_records: seed_ens_records(),
        hbar_balance: 1420.5,
        hts_usdc_balance: 4820.0,
        earned_fees_usd: 312.40,
        compute_spend_usd: 48.20,
        hcs_anchors,
        uniswap_executions: seed_initial_executions(),
        active_challenges: Vec::new(),
        paid_tokens: Vec::new(),
        consumed_nonces: HashSet::new(),
        tachi_payments_count: 1,
    }
}

pub(crate) fn append_hcs_anchor(
    markets: &mut MarketsPersistedState,
    action_type: &str,
    receipt_hash: &str,
) -> HederaHcsAnchor {
    let seq = (markets.hcs_anchors.len() + 1) as u64;
    let prev_running = markets
        .hcs_anchors
        .last()
        .map(|a| a.running_hash.as_str())
        .unwrap_or("0000000000000000");
    let running_hash = sha256_hex(
        format!(
            "hcs:{}:{seq}:{prev_running}:{receipt_hash}",
            markets.topic_id
        )
        .as_bytes(),
    );
    let now_secs = Utc::now().timestamp();
    let anchor = HederaHcsAnchor {
        topic_id: markets.topic_id.clone(),
        sequence_number: seq,
        consensus_timestamp: format!("{now_secs}.000000000"),
        running_hash,
        receipt_hash: receipt_hash.to_string(),
        action_type: action_type.to_string(),
        mirror_node_url: hedera_mirror_message_url(&markets.topic_id, seq),
    };
    markets.hcs_anchors.push(anchor.clone());
    anchor
}

fn treasury_snapshot_from(markets: &MarketsPersistedState) -> HederaTreasurySnapshot {
    let net_margin_usd = markets.earned_fees_usd - markets.compute_spend_usd;
    let self_sustaining = net_margin_usd > 0.0 && markets.hts_usdc_balance > 0.0;
    let hourly_burn = (markets.compute_spend_usd / 24.0).max(0.25);
    let runway_hours = ((markets.hts_usdc_balance / hourly_burn).round().max(0.0)) as u64;

    HederaTreasurySnapshot {
        account_id: "0.0.4892110".into(),
        topic_id: markets.topic_id.clone(),
        network: "hedera-testnet".into(),
        hbar_balance: (markets.hbar_balance * 100.0).round() / 100.0,
        hts_usdc_balance: (markets.hts_usdc_balance * 100.0).round() / 100.0,
        earned_fees_usd: (markets.earned_fees_usd * 100.0).round() / 100.0,
        compute_spend_usd: (markets.compute_spend_usd * 100.0).round() / 100.0,
        net_margin_usd: (net_margin_usd * 100.0).round() / 100.0,
        self_sustaining,
        runway_hours,
        hcs_anchors_count: markets.hcs_anchors.len(),
        mirror_node_topic_url: hedera_mirror_topic_url(&markets.topic_id),
    }
}

fn ensure_non_guest_actor(
    actor_id: Option<&str>,
    members: &[dopa_domain::models::TeamMember],
) -> Result<(String, String), LedgerError> {
    let id = actor_id.unwrap_or("usr_harry");
    let member = members
        .iter()
        .find(|m| m.id == id)
        .ok_or_else(|| LedgerError::NotFound(format!("actor {id} not found")))?;
    if member.role == "guest" {
        return Err(LedgerError::Forbidden(
            "external LP guests cannot execute market mutations or policy changes".into(),
        ));
    }
    Ok((member.id.clone(), member.name.clone()))
}

fn pair_quote_math(pair: &str, amount_usd: f64) -> Result<(String, f64, String, u32), LedgerError> {
    let normalized = pair.trim().to_ascii_uppercase();
    match normalized.as_str() {
        "ETH/USDC" => {
            let spot = 3200.0;
            let out = amount_usd / spot;
            let impact = ((amount_usd / 1000.0) * 4.0).round().max(2.0) as u32;
            Ok((normalized, spot, "ETH".into(), impact.min(180) + (out * 0.0) as u32))
        }
        "WBTC/USDC" => {
            let spot = 96400.0;
            let impact = ((amount_usd / 1000.0) * 3.0).round().max(2.0) as u32;
            Ok((normalized, spot, "WBTC".into(), impact.min(150)))
        }
        "HBAR/USDC" => {
            let spot = 0.285;
            let impact = ((amount_usd / 1000.0) * 6.0).round().max(4.0) as u32;
            Ok((normalized, spot, "HBAR".into(), impact.min(220)))
        }
        _ => Err(LedgerError::Validation(format!(
            "unsupported pair '{pair}': choose ETH/USDC, WBTC/USDC, or HBAR/USDC"
        ))),
    }
}

impl ErgoLedger {
    pub async fn market_snapshot(&self) -> MarketStateSnapshot {
        let s = self.state.read().await;
        MarketStateSnapshot {
            ens_records: s.markets.ens_records.clone(),
            hedera_treasury: treasury_snapshot_from(&s.markets),
            hcs_anchors: s.markets.hcs_anchors.iter().rev().take(12).cloned().collect(),
            uniswap_executions: s.markets.uniswap_executions.iter().rev().take(10).cloned().collect(),
            tachi_payments_count: s.markets.tachi_payments_count,
            hook_address: DOPA_HOOK_ADDRESS.into(),
            active_x402_resource: "/api/markets/x402/signal".into(),
        }
    }

    pub async fn resolve_ens_agent(&self, name: &str) -> Result<EnsAgentRecord, LedgerError> {
        let query = name.trim().to_ascii_lowercase();
        let s = self.state.read().await;
        s.markets
            .ens_records
            .iter()
            .find(|r| {
                r.ens_name.eq_ignore_ascii_case(&query)
                    || r.agent_handle.eq_ignore_ascii_case(&query)
                    || r.ens_name
                        .trim_end_matches(".dopa.eth")
                        .eq_ignore_ascii_case(query.trim_start_matches('@'))
            })
            .cloned()
            .ok_or_else(|| LedgerError::NotFound(format!("ENS record '{name}' not found")))
    }

    pub async fn update_ens_policy(
        &self,
        name: &str,
        req: UpdateEnsPolicyRequest,
    ) -> Result<UpdateEnsPolicyResponse, LedgerError> {
        let query = name.trim().to_ascii_lowercase();
        let mut s = self.state.write().await;
        let (actor_id, actor_name) = ensure_non_guest_actor(req.actor_id.as_deref(), &s.team_members)?;

        let idx = s
            .markets
            .ens_records
            .iter()
            .position(|r| {
                r.ens_name.eq_ignore_ascii_case(&query)
                    || r.agent_handle.eq_ignore_ascii_case(&query)
                    || r.ens_name
                        .trim_end_matches(".dopa.eth")
                        .eq_ignore_ascii_case(query.trim_start_matches('@'))
            })
            .ok_or_else(|| LedgerError::NotFound(format!("ENS record '{name}' not found")))?;

        let mut next_policy = s.markets.ens_records[idx].policy.clone();
        if let Some(v) = req.auto_approve_usd {
            next_policy.auto_approve_usd = v;
        }
        if let Some(v) = req.max_notional_usd {
            next_policy.max_notional_usd = v;
        }
        if let Some(v) = req.max_slippage_bps {
            next_policy.max_slippage_bps = v;
        }
        if let Some(v) = req.max_daily_drawdown_pct {
            next_policy.max_daily_drawdown_pct = v;
        }
        if let Some(v) = req.cooldown_secs {
            next_policy.cooldown_secs = v;
        }
        if let Some(v) = req.paused {
            next_policy.paused = v;
        }

        if !next_policy.auto_approve_usd.is_finite()
            || !next_policy.max_notional_usd.is_finite()
            || next_policy.auto_approve_usd <= 0.0
            || next_policy.max_notional_usd < next_policy.auto_approve_usd
        {
            return Err(LedgerError::Validation(
                "autoApproveUsd must be > 0 and <= maxNotionalUsd".into(),
            ));
        }
        if next_policy.max_slippage_bps == 0 || next_policy.max_slippage_bps > 500 {
            return Err(LedgerError::Validation(
                "maxSlippageBps must be between 1 and 500 bps".into(),
            ));
        }
        if !next_policy.max_daily_drawdown_pct.is_finite()
            || next_policy.max_daily_drawdown_pct <= 0.0
            || next_policy.max_daily_drawdown_pct > 25.0
        {
            return Err(LedgerError::Validation(
                "maxDailyDrawdownPct must be between 0.01 and 25.0".into(),
            ));
        }

        let now = Utc::now().to_rfc3339();
        let erc_id = s.markets.ens_records[idx].erc8004_agent_id.clone();
        let ens_name = s.markets.ens_records[idx].ens_name.clone();
        s.markets.ens_records[idx].policy = next_policy.clone();
        s.markets.ens_records[idx].text_records = build_ens_text_records(&erc_id, &next_policy);
        s.markets.ens_records[idx].updated_at = now.clone();
        let updated_record = s.markets.ens_records[idx].clone();

        let receipt = sign_and_append(
            &mut s.receipts,
            &actor_id,
            &actor_name,
            "human",
            "ens.policy_updated",
            &format!(
                "Updated ENS policy on {} (autoCap ${:.0}, maxSlip {} bps)",
                ens_name, next_policy.auto_approve_usd, next_policy.max_slippage_bps
            ),
            "E2/ENS",
            &format!("ens:{ens_name}"),
            serde_json::to_value(&next_policy)?,
            &now,
        )?;
        let hcs_anchor = append_hcs_anchor(&mut s.markets, "ens.policy_updated", &receipt.receipt_hash);
        self.persist_locked(&s).await?;

        Ok(UpdateEnsPolicyResponse {
            record: updated_record,
            receipt,
            hcs_anchor,
        })
    }

    pub async fn quote_uniswap_swap(
        &self,
        req: UniswapQuoteRequest,
    ) -> Result<UniswapQuoteResponse, LedgerError> {
        if !req.amount_usd.is_finite() || req.amount_usd <= 0.0 {
            return Err(LedgerError::Validation(
                "amountUsd must be a positive finite number".into(),
            ));
        }
        let (pair, spot_price, out_symbol, price_impact_bps) =
            pair_quote_math(&req.pair, req.amount_usd)?;
        let handle = req.agent_handle.unwrap_or_else(|| "@ada".into());

        let s = self.state.read().await;
        let ens_record = s
            .markets
            .ens_records
            .iter()
            .find(|r| r.agent_handle.eq_ignore_ascii_case(&handle) || r.ens_name.eq_ignore_ascii_case(&handle));

        let verdict = evaluate_swap_policy(
            ens_record,
            req.amount_usd,
            req.slippage_bps,
            req.daily_drawdown_pct.unwrap_or(0.45),
            req.seconds_since_last_trade.unwrap_or(120),
            req.has_stop_loss.unwrap_or(true),
        );

        let fee_tier_bps = 30;
        let effective_usd = req.amount_usd * (1.0 - (f64::from(fee_tier_bps) / 10000.0));
        let expected_out_amount = ((effective_usd / spot_price) * 100_000.0).round() / 100_000.0;

        Ok(UniswapQuoteResponse {
            quote_id: format!("qt_{}", &uuid::Uuid::new_v4().simple().to_string()[..8]),
            pair,
            pool_version: "Uniswap v4".into(),
            hook_address: DOPA_HOOK_ADDRESS.into(),
            spot_price,
            amount_in_usd: req.amount_usd,
            expected_out_amount,
            out_symbol,
            price_impact_bps,
            estimated_gas_usd: 0.42,
            fee_tier_bps,
            verdict,
        })
    }

    pub async fn stage_or_execute_uniswap_swap(
        &self,
        req: UniswapStageSwapRequest,
    ) -> Result<UniswapStageSwapResponse, LedgerError> {
        let quote = self
            .quote_uniswap_swap(UniswapQuoteRequest {
                pair: req.pair.clone(),
                amount_usd: req.amount_usd,
                slippage_bps: req.slippage_bps,
                agent_handle: req.agent_handle.clone(),
                has_stop_loss: req.has_stop_loss,
                daily_drawdown_pct: req.daily_drawdown_pct,
                seconds_since_last_trade: req.seconds_since_last_trade,
            })
            .await?;

        let mut s = self.state.write().await;
        let (actor_id, _actor_name) = ensure_non_guest_actor(req.actor_id.as_deref(), &s.team_members)?;
        let now = Utc::now().to_rfc3339();

        match quote.verdict.decision {
            FirewallDecision::Blocked => {
                let _blocked_rcpt = sign_and_append(
                    &mut s.receipts,
                    "agent_theo",
                    "@theo",
                    "agent",
                    "firewall.swap_blocked",
                    &format!("Blocked {} swap: {}", quote.pair, quote.verdict.reason),
                    "E3/FIREWALL",
                    &format!("uniswap-v4:{}", quote.pair),
                    serde_json::to_value(&quote)?,
                    &now,
                )?;
                let _ = append_hcs_anchor(
                    &mut s.markets,
                    "firewall.swap_blocked",
                    &_blocked_rcpt.receipt_hash,
                );
                self.persist_locked(&s).await?;
                Err(LedgerError::Forbidden(format!(
                    "[{}] {}",
                    quote.verdict.rule_code, quote.verdict.reason
                )))
            }
            FirewallDecision::AutoAllow => {
                let receipt = sign_and_append(
                    &mut s.receipts,
                    "agent_ada",
                    "@ada",
                    "agent",
                    "uniswap.auto_swap_executed",
                    &format!(
                        "Auto-executed ${:.2} {} swap via DopaRiskGuardHook ({} {} out)",
                        quote.amount_in_usd, quote.pair, quote.expected_out_amount, quote.out_symbol
                    ),
                    "E3/UNISWAP",
                    &format!("uniswap-v4:{}", quote.pair),
                    serde_json::to_value(&quote)?,
                    &now,
                )?;
                let hcs_anchor = append_hcs_anchor(
                    &mut s.markets,
                    "uniswap.auto_swap_executed",
                    &receipt.receipt_hash,
                );
                let exec = UniswapExecutionRecord {
                    id: format!("swap_{}", &uuid::Uuid::new_v4().simple().to_string()[..8]),
                    pair: quote.pair.clone(),
                    amount_usd: quote.amount_in_usd,
                    expected_out_amount: quote.expected_out_amount,
                    out_symbol: quote.out_symbol.clone(),
                    status: "executed_auto".into(),
                    hook_address: quote.hook_address.clone(),
                    checkpoint_id: None,
                    receipt_id: receipt.id.clone(),
                    hcs_sequence: hcs_anchor.sequence_number,
                    created_at: now,
                };
                s.markets.uniswap_executions.push(exec.clone());
                let fee_earned = ((quote.amount_in_usd * 0.0025) * 100.0).round() / 100.0;
                s.markets.earned_fees_usd += fee_earned.max(0.5);
                s.markets.hts_usdc_balance += fee_earned.max(0.5);
                s.telemetry.total_runs += 1;
                if let Some(cat) = s.telemetry.categories.iter_mut().find(|c| c.id == "engineering") {
                    cat.current += 1;
                }
                self.persist_locked(&s).await?;
                Ok(UniswapStageSwapResponse {
                    status: "executed".into(),
                    quote,
                    execution: Some(exec),
                    checkpoint_id: None,
                    receipt,
                    hcs_anchor,
                })
            }
            FirewallDecision::RequireHumanHold => {
                let checkpoint_id = format!(
                    "chk_swap_{}",
                    &uuid::Uuid::new_v4().simple().to_string()[..6]
                );
                let payload_args = serde_json::json!({
                    "protocol": "uniswap-v4",
                    "hook": quote.hook_address,
                    "ensAgent": quote.verdict.ens_name,
                    "pair": quote.pair,
                    "notionalUsd": quote.amount_in_usd,
                    "slippageBps": quote.verdict.slippage_bps,
                    "requestedByActor": actor_id,
                    "quoteId": quote.quote_id,
                });
                let receipt = sign_and_append(
                    &mut s.receipts,
                    "agent_ada",
                    "@ada",
                    "agent",
                    "uniswap.warrant_staged",
                    &format!(
                        "Staged ${:.2} {} Uniswap v4 warrant for 0.6s Hold-to-Approve",
                        quote.amount_in_usd, quote.pair
                    ),
                    "E3/WARRANT",
                    &format!("checkpoint:{checkpoint_id}"),
                    payload_args.clone(),
                    &now,
                )?;
                let hcs_anchor = append_hcs_anchor(
                    &mut s.markets,
                    "uniswap.warrant_staged",
                    &receipt.receipt_hash,
                );
                let checkpoint = ApprovalCheckpoint {
                    id: checkpoint_id.clone(),
                    channel_id: "ch_uniswap_v4".into(),
                    agent_handle: "@ada".into(),
                    title: format!("Approve ${:.0} {} Uniswap v4 swap", quote.amount_in_usd, quote.pair),
                    summary: format!(
                        "Exceeds {:.0} USD autonomous ENS cap. Expected {:.5} {} via DopaRiskGuardHook ({} bps impact).",
                        quote.verdict.auto_approve_usd,
                        quote.expected_out_amount,
                        quote.out_symbol,
                        quote.price_impact_bps
                    ),
                    target_account: format!(
                        "uniswap-v4:{}",
                        quote.verdict.ens_name.as_deref().unwrap_or("ada.dopa.eth")
                    ),
                    tool_name: "execute_guarded_swap".into(),
                    diff_preview: vec![
                        format!(
                            "-  ${:.2} {} swap exceeds ${:.0} ENS autonomous cap",
                            quote.amount_in_usd, quote.pair, quote.verdict.auto_approve_usd
                        ),
                        format!(
                            "+  Execute {:.5} {} out via DopaRiskGuardHook ({} bps max slippage)",
                            quote.expected_out_amount, quote.out_symbol, quote.verdict.slippage_bps
                        ),
                        format!("+  Anchor receipt {} to Hedera HCS topic {}", receipt.id, s.markets.topic_id),
                    ],
                    payload_args,
                    payload_sha256: receipt.envelope.payload_hash.clone(),
                    status: "pending".into(),
                    reviewer_name: None,
                    resolved_at: None,
                    receipt_id: Some(receipt.id.clone()),
                };
                s.approvals.insert(0, checkpoint);
                s.notifications.insert(
                    0,
                    BentoNotification {
                        id: format!("notif_{}", uuid::Uuid::new_v4().simple()),
                        agent_handle: "@ada".into(),
                        title: format!(
                            "Swap warrant staged: ${:.0} {} ({}).",
                            quote.amount_in_usd, quote.pair, checkpoint_id
                        ),
                        subtitle: "Hold 0.6s to Approve in Approvals or Verify section.".into(),
                        relative_time: "just now".into(),
                        kind: "pending".into(),
                    },
                );
                s.notifications.truncate(3);

                if let Some(ch) = s.channels.iter_mut().find(|c| c.id == "ch_uniswap_v4") {
                    ch.messages.push(ChannelMessage {
                        id: format!("msg_{}", uuid::Uuid::new_v4().simple()),
                        author_name: "Ada".into(),
                        author_handle: "@ada".into(),
                        author_kind: "agent".into(),
                        body: format!(
                            "Staged ${:.2} {} swap ({}) for 0.6s Hold-to-Approve because notional exceeds ${:.0} ENS auto-cap.",
                            quote.amount_in_usd, quote.pair, checkpoint_id, quote.verdict.auto_approve_usd
                        ),
                        created_at: "just now".into(),
                        receipt_id: Some(receipt.id.clone()),
                        steps: Vec::new(),
                    });
                }

                self.persist_locked(&s).await?;
                Ok(UniswapStageSwapResponse {
                    status: "pending_approval".into(),
                    quote,
                    execution: None,
                    checkpoint_id: Some(checkpoint_id),
                    receipt,
                    hcs_anchor,
                })
            }
        }
    }

    pub async fn issue_x402_challenge(&self, signal_id: Option<&str>) -> Result<X402Challenge, LedgerError> {
        let sig_id = signal_id.unwrap_or("btc-orderflow-v1").trim().to_string();
        let nonce = format!("n_{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
        let expires_at = (Utc::now() + chrono::Duration::minutes(15)).to_rfc3339();
        let challenge = X402Challenge {
            protocol: "x402/v1".into(),
            scheme: "tachi-satvm-btc".into(),
            network: "bitcoin-tachi-testnet".into(),
            signal_id: sig_id,
            resource: "/api/markets/x402/signal".into(),
            amount_sats: X402_SIGNAL_PRICE_SATS,
            amount_usd: X402_SIGNAL_PRICE_USD,
            pay_to_taurus_vault: TAURUS_VAULT_ID.into(),
            satvm_verifier: SATVM_VERIFIER_ADDR.into(),
            nonce,
            expires_at,
            description: "Pay 250 native sats via Tachi SatVM / TAURUS to unlock live BTC & ETH agentic orderflow signal.".into(),
        };

        let mut s = self.state.write().await;
        s.markets.active_challenges.push(challenge.clone());
        if s.markets.active_challenges.len() > 32 {
            let drain = s.markets.active_challenges.len() - 32;
            s.markets.active_challenges.drain(0..drain);
        }
        self.persist_locked(&s).await?;
        Ok(challenge)
    }

    pub async fn pay_x402_via_tachi(&self, req: X402PayRequest) -> Result<X402PaymentReceipt, LedgerError> {
        let mut s = self.state.write().await;
        let (_actor_id, _actor_name) = ensure_non_guest_actor(req.actor_id.as_deref(), &s.team_members)?;

        let challenge_idx = s
            .markets
            .active_challenges
            .iter()
            .position(|c| c.nonce == req.nonce)
            .ok_or_else(|| {
                LedgerError::NotFound(format!("x402 challenge nonce '{}' not found or expired", req.nonce))
            })?;
        let challenge = s.markets.active_challenges.remove(challenge_idx);

        if s.markets.consumed_nonces.contains(&challenge.nonce) {
            return Err(LedgerError::Conflict("x402 nonce already settled".into()));
        }

        let payer_agent = req.payer_agent.unwrap_or_else(|| "@astra".into());
        let payer_ens = s
            .markets
            .ens_records
            .iter()
            .find(|r| r.agent_handle.eq_ignore_ascii_case(&payer_agent))
            .map(|r| r.ens_name.clone())
            .unwrap_or_else(|| "astra.dopa.eth".into());

        let now = Utc::now().to_rfc3339();
        let satvm_tx_hash = format!(
            "0x{}",
            sha256_hex(format!("tachi-satvm:{}:{}:{}", challenge.nonce, payer_ens, now).as_bytes())
        );
        let x_payment_token = format!(
            "tachi_x402_{}_{}",
            challenge.nonce,
            &sha256_hex(satvm_tx_hash.as_bytes())[..16]
        );

        let receipt = sign_and_append(
            &mut s.receipts,
            "agent_astra",
            "@astra",
            "agent",
            "tachi.x402_settled",
            &format!(
                "Settled {} sats x402 challenge ({}) via Tachi SatVM for {}",
                challenge.amount_sats, challenge.signal_id, payer_ens
            ),
            "E4/TACHI",
            &format!("tachi:nonce:{}", challenge.nonce),
            serde_json::json!({
                "nonce": challenge.nonce,
                "signalId": challenge.signal_id,
                "amountSats": challenge.amount_sats,
                "taurusVault": challenge.pay_to_taurus_vault,
                "satvmTxHash": satvm_tx_hash,
                "payerEns": payer_ens,
            }),
            &now,
        )?;
        let hcs_anchor = append_hcs_anchor(&mut s.markets, "tachi.x402_settled", &receipt.receipt_hash);

        s.markets.paid_tokens.push((x_payment_token.clone(), challenge.signal_id.clone()));
        s.markets.tachi_payments_count += 1;
        s.markets.earned_fees_usd += challenge.amount_usd;
        s.markets.hts_usdc_balance += challenge.amount_usd;
        s.telemetry.total_runs += 1;
        if let Some(cat) = s.telemetry.categories.iter_mut().find(|c| c.id == "releases") {
            cat.current += 1;
        }
        s.notifications.insert(
            0,
            BentoNotification {
                id: format!("notif_{}", uuid::Uuid::new_v4().simple()),
                agent_handle: "@astra".into(),
                title: format!("Tachi settled {} sats HTTP 402 signal.", challenge.amount_sats),
                subtitle: format!("HCS seq #{} anchored for {}.", hcs_anchor.sequence_number, payer_ens),
                relative_time: "just now".into(),
                kind: "verified".into(),
            },
        );
        s.notifications.truncate(3);

        self.persist_locked(&s).await?;

        Ok(X402PaymentReceipt {
            x_payment_token,
            nonce: challenge.nonce,
            signal_id: challenge.signal_id,
            amount_sats: challenge.amount_sats,
            amount_usd: challenge.amount_usd,
            taurus_vault: challenge.pay_to_taurus_vault,
            satvm_tx_hash,
            payer_ens,
            settled_at: now,
            receipt,
            hcs_anchor,
        })
    }

    pub async fn verify_x402_payment_and_unlock(
        &self,
        payment_header: Option<&str>,
        signal_id: Option<&str>,
    ) -> Result<X402SignalResponse, Box<X402Challenge>> {
        let trimmed = payment_header.map(str::trim).filter(|s| !s.is_empty());
        if let Some(token) = trimmed {
            let mut s = self.state.write().await;
            if let Some(pos) = s.markets.paid_tokens.iter().position(|(t, _)| t == token) {
                let (_tok, sig_id) = s.markets.paid_tokens.remove(pos);
                let nonce = token
                    .strip_prefix("tachi_x402_")
                    .and_then(|rest| rest.rsplit_once('_').map(|(n, _)| n.to_string()))
                    .unwrap_or_else(|| "settled".into());
                s.markets.consumed_nonces.insert(nonce.clone());
                let _ = self.persist_locked(&s).await;

                return Ok(X402SignalResponse {
                    unlocked: true,
                    payment_scheme: "tachi-satvm-btc / x402".into(),
                    settled_nonce: nonce,
                    signal: X402SignalPayload {
                        signal_id: sig_id,
                        pair: "BTC/USDC + ETH/USDC".into(),
                        bias: "LONG_ON_PULLBACK".into(),
                        confidence_pct: 84,
                        entry_zone: "$95,850 - $96,120 (VWAP + London sweep)".into(),
                        invalidation_stop: "$95,180 (strict 1R stop)".into(),
                        target_2r: "$97,460 (2.0R liquidity pocket)".into(),
                        tachi_btc_orderflow: "+14.2 BTC net taker delta on TAURUS SatVM pools".into(),
                        uniswap_v4_depth: "$4.8M within 25 bps on ETH/USDC v4 hook pool".into(),
                        generated_at: Utc::now().to_rfc3339(),
                    },
                });
            }
        }

        let challenge = match self.issue_x402_challenge(signal_id).await {
            Ok(c) => c,
            Err(_) => X402Challenge {
                protocol: "x402/v1".into(),
                scheme: "tachi-satvm-btc".into(),
                network: "bitcoin-tachi-testnet".into(),
                signal_id: signal_id.unwrap_or("btc-orderflow-v1").into(),
                resource: "/api/markets/x402/signal".into(),
                amount_sats: X402_SIGNAL_PRICE_SATS,
                amount_usd: X402_SIGNAL_PRICE_USD,
                pay_to_taurus_vault: TAURUS_VAULT_ID.into(),
                satvm_verifier: SATVM_VERIFIER_ADDR.into(),
                nonce: "fallback_nonce".into(),
                expires_at: Utc::now().to_rfc3339(),
                description: "Payment required via Tachi SatVM x402.".into(),
            },
        };
        Err(Box::new(challenge))
    }

    pub async fn hedera_treasury_snapshot(&self) -> HederaTreasurySnapshot {
        let s = self.state.read().await;
        treasury_snapshot_from(&s.markets)
    }

    pub async fn settle_hedera_treasury(
        &self,
        req: HederaSettleRequest,
    ) -> Result<HederaSettleResponse, LedgerError> {
        if !req.amount_usd.is_finite() || req.amount_usd <= 0.0 || req.amount_usd > 100_000.0 {
            return Err(LedgerError::Validation(
                "amountUsd must be between 0.01 and 100000".into(),
            ));
        }
        let kind = req.kind.trim().to_ascii_lowercase();
        if kind != "fee_earned" && kind != "compute_spend" {
            return Err(LedgerError::Validation(
                "kind must be 'fee_earned' or 'compute_spend'".into(),
            ));
        }

        let mut s = self.state.write().await;
        let (_actor_id, _actor_name) = ensure_non_guest_actor(req.actor_id.as_deref(), &s.team_members)?;

        if kind == "compute_spend" && s.markets.hts_usdc_balance < req.amount_usd {
            return Err(LedgerError::Forbidden(
                "insufficient HTS USDC treasury balance for compute settlement".into(),
            ));
        }

        let memo = if req.memo.trim().is_empty() {
            if kind == "fee_earned" {
                "Counterparty agentic fee settlement".into()
            } else {
                "Autonomous inference compute payment".into()
            }
        } else {
            req.memo.trim().to_string()
        };

        if kind == "fee_earned" {
            s.markets.earned_fees_usd += req.amount_usd;
            s.markets.hts_usdc_balance += req.amount_usd;
        } else {
            s.markets.compute_spend_usd += req.amount_usd;
            s.markets.hts_usdc_balance -= req.amount_usd;
            s.telemetry.daily_spend_usd =
                ((s.telemetry.daily_spend_usd + req.amount_usd) * 100.0).round() / 100.0;
        }

        let net_margin = s.markets.earned_fees_usd - s.markets.compute_spend_usd;
        s.telemetry.spend_delta_label = if net_margin >= 0.0 {
            format!("+${:.2} net earned", net_margin)
        } else {
            format!("-${:.2} net burn", net_margin.abs())
        };

        let now = Utc::now().to_rfc3339();
        let action_type = if kind == "fee_earned" {
            "hedera.fee_earned"
        } else {
            "hedera.compute_paid"
        };

        let topic_id = s.markets.topic_id.clone();
        let receipt = sign_and_append(
            &mut s.receipts,
            "agent_lia",
            "@lia",
            "agent",
            action_type,
            &format!("{memo} (${:.2} USD)", req.amount_usd),
            "E1/HEDERA",
            &format!("hedera:{topic_id}"),
            serde_json::json!({
                "kind": kind,
                "amountUsd": req.amount_usd,
                "memo": memo,
                "topicId": topic_id,
            }),
            &now,
        )?;
        let anchor = append_hcs_anchor(&mut s.markets, action_type, &receipt.receipt_hash);
        let treasury = treasury_snapshot_from(&s.markets);
        self.persist_locked(&s).await?;

        Ok(HederaSettleResponse {
            treasury,
            anchor,
            receipt,
        })
    }
}
