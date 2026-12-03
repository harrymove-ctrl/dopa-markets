use crate::risk_firewall::RiskFirewallVerdict;
use dopa_crypto::{sha256_hex, SignedReceipt};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EnsPolicyTextRecords {
    pub auto_approve_usd: f64,
    pub max_notional_usd: f64,
    pub max_slippage_bps: u32,
    pub max_daily_drawdown_pct: f64,
    pub cooldown_secs: u64,
    pub paused: bool,
    pub allowed_venues: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EnsAgentRecord {
    pub ens_name: String,
    pub agent_handle: String,
    pub role: String,
    pub resolver_address: String,
    pub erc8004_agent_id: String,
    pub namehash_hex: String,
    pub policy: EnsPolicyTextRecords,
    pub text_records: BTreeMap<String, String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateEnsPolicyRequest {
    pub auto_approve_usd: Option<f64>,
    pub max_notional_usd: Option<f64>,
    pub max_slippage_bps: Option<u32>,
    pub max_daily_drawdown_pct: Option<f64>,
    pub cooldown_secs: Option<u64>,
    pub paused: Option<bool>,
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateEnsPolicyResponse {
    pub record: EnsAgentRecord,
    pub receipt: SignedReceipt,
    pub hcs_anchor: HederaHcsAnchor,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HederaHcsAnchor {
    pub topic_id: String,
    pub sequence_number: u64,
    pub consensus_timestamp: String,
    pub running_hash: String,
    pub receipt_hash: String,
    pub action_type: String,
    pub mirror_node_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HederaTreasurySnapshot {
    pub account_id: String,
    pub topic_id: String,
    pub network: String,
    pub hbar_balance: f64,
    pub hts_usdc_balance: f64,
    pub earned_fees_usd: f64,
    pub compute_spend_usd: f64,
    pub net_margin_usd: f64,
    pub self_sustaining: bool,
    pub runway_hours: u64,
    pub hcs_anchors_count: usize,
    pub mirror_node_topic_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HederaSettleRequest {
    pub kind: String, // "fee_earned" | "compute_spend"
    pub amount_usd: f64,
    pub memo: String,
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HederaSettleResponse {
    pub treasury: HederaTreasurySnapshot,
    pub anchor: HederaHcsAnchor,
    pub receipt: SignedReceipt,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UniswapQuoteRequest {
    pub pair: String,
    pub amount_usd: f64,
    pub slippage_bps: u32,
    pub agent_handle: Option<String>,
    pub has_stop_loss: Option<bool>,
    pub daily_drawdown_pct: Option<f64>,
    pub seconds_since_last_trade: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UniswapQuoteResponse {
    pub quote_id: String,
    pub pair: String,
    pub pool_version: String,
    pub hook_address: String,
    pub spot_price: f64,
    pub amount_in_usd: f64,
    pub expected_out_amount: f64,
    pub out_symbol: String,
    pub price_impact_bps: u32,
    pub estimated_gas_usd: f64,
    pub fee_tier_bps: u32,
    pub verdict: RiskFirewallVerdict,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UniswapStageSwapRequest {
    pub pair: String,
    pub amount_usd: f64,
    pub slippage_bps: u32,
    pub agent_handle: Option<String>,
    pub actor_id: Option<String>,
    pub has_stop_loss: Option<bool>,
    pub daily_drawdown_pct: Option<f64>,
    pub seconds_since_last_trade: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UniswapExecutionRecord {
    pub id: String,
    pub pair: String,
    pub amount_usd: f64,
    pub expected_out_amount: f64,
    pub out_symbol: String,
    pub status: String,
    pub hook_address: String,
    pub checkpoint_id: Option<String>,
    pub receipt_id: String,
    pub hcs_sequence: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UniswapStageSwapResponse {
    pub status: String, // "executed" | "pending_approval"
    pub quote: UniswapQuoteResponse,
    pub execution: Option<UniswapExecutionRecord>,
    pub checkpoint_id: Option<String>,
    pub receipt: SignedReceipt,
    pub hcs_anchor: HederaHcsAnchor,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct X402Challenge {
    pub protocol: String,
    pub scheme: String,
    pub network: String,
    pub signal_id: String,
    pub resource: String,
    pub amount_sats: u64,
    pub amount_usd: f64,
    pub pay_to_taurus_vault: String,
    pub satvm_verifier: String,
    pub nonce: String,
    pub expires_at: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct X402PayRequest {
    pub nonce: String,
    pub signal_id: Option<String>,
    pub payer_agent: Option<String>,
    pub actor_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct X402PaymentReceipt {
    pub x_payment_token: String,
    pub nonce: String,
    pub signal_id: String,
    pub amount_sats: u64,
    pub amount_usd: f64,
    pub taurus_vault: String,
    pub satvm_tx_hash: String,
    pub payer_ens: String,
    pub settled_at: String,
    pub receipt: SignedReceipt,
    pub hcs_anchor: HederaHcsAnchor,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct X402SignalPayload {
    pub signal_id: String,
    pub pair: String,
    pub bias: String,
    pub confidence_pct: u32,
    pub entry_zone: String,
    pub invalidation_stop: String,
    pub target_2r: String,
    pub tachi_btc_orderflow: String,
    pub uniswap_v4_depth: String,
    pub generated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct X402SignalResponse {
    pub unlocked: bool,
    pub payment_scheme: String,
    pub settled_nonce: String,
    pub signal: X402SignalPayload,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketStateSnapshot {
    pub ens_records: Vec<EnsAgentRecord>,
    pub hedera_treasury: HederaTreasurySnapshot,
    pub hcs_anchors: Vec<HederaHcsAnchor>,
    pub uniswap_executions: Vec<UniswapExecutionRecord>,
    pub tachi_payments_count: usize,
    pub hook_address: String,
    pub active_x402_resource: String,
}

pub fn default_hedera_topic_id() -> String {
    std::env::var("HEDERA_TOPIC_ID")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "0.0.5142804".to_string())
}

pub fn hedera_mirror_topic_url(topic_id: &str) -> String {
    format!("https://testnet.mirrornode.hedera.com/api/v1/topics/{topic_id}/messages")
}

pub fn hedera_mirror_message_url(topic_id: &str, sequence_number: u64) -> String {
    format!("https://testnet.mirrornode.hedera.com/api/v1/topics/{topic_id}/messages/{sequence_number}")
}

pub fn compute_ens_namehash(ens_name: &str) -> String {
    format!("0x{}", sha256_hex(format!("ens-namehash-v2:{ens_name}").as_bytes()))
}

pub fn build_ens_text_records(
    erc8004_id: &str,
    policy: &EnsPolicyTextRecords,
) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    map.insert("com.dopa.erc8004.id".into(), erc8004_id.into());
    map.insert("com.dopa.policy.autoApproveUsd".into(), format!("{:.2}", policy.auto_approve_usd));
    map.insert("com.dopa.policy.maxNotionalUsd".into(), format!("{:.2}", policy.max_notional_usd));
    map.insert("com.dopa.policy.maxSlippageBps".into(), policy.max_slippage_bps.to_string());
    map.insert(
        "com.dopa.policy.maxDailyDrawdownPct".into(),
        format!("{:.2}", policy.max_daily_drawdown_pct),
    );
    map.insert("com.dopa.policy.cooldownSecs".into(), policy.cooldown_secs.to_string());
    map.insert("com.dopa.policy.paused".into(), policy.paused.to_string());
    map.insert("com.dopa.policy.venues".into(), policy.allowed_venues.join(","));
    map
}

pub fn seed_ens_records() -> Vec<EnsAgentRecord> {
    let updated_at = "2026-12-03T03:00:00Z".to_string();
    let specs = vec![
        (
            "ada.dopa.eth",
            "@ada",
            "Uniswap v4 Execution & LP Agent",
            "0x231b0Ee14048e9dCcD1d247744d114a4EB5E8E63",
            "erc8004:8453:0x9f4a...ada1",
            EnsPolicyTextRecords {
                auto_approve_usd: 500.0,
                max_notional_usd: 5000.0,
                max_slippage_bps: 35,
                max_daily_drawdown_pct: 3.0,
                cooldown_secs: 30,
                paused: false,
                allowed_venues: vec!["uniswap-v4".into(), "hedera-hts".into()],
            },
        ),
        (
            "theo.dopa.eth",
            "@theo",
            "Risk Firewall & Oracle Verifier",
            "0x231b0Ee14048e9dCcD1d247744d114a4EB5E8E63",
            "erc8004:8453:0x9f4a...theo2",
            EnsPolicyTextRecords {
                auto_approve_usd: 250.0,
                max_notional_usd: 2500.0,
                max_slippage_bps: 25,
                max_daily_drawdown_pct: 2.0,
                cooldown_secs: 45,
                paused: false,
                allowed_venues: vec!["pyth-hermes".into(), "uniswap-v4".into()],
            },
        ),
        (
            "lia.dopa.eth",
            "@lia",
            "Hedera Treasury & HCS Settlement Agent",
            "0x231b0Ee14048e9dCcD1d247744d114a4EB5E8E63",
            "erc8004:296:0x0051...lia3",
            EnsPolicyTextRecords {
                auto_approve_usd: 300.0,
                max_notional_usd: 4000.0,
                max_slippage_bps: 30,
                max_daily_drawdown_pct: 2.5,
                cooldown_secs: 30,
                paused: false,
                allowed_venues: vec!["hedera-hcs".into(), "hedera-hts".into()],
            },
        ),
        (
            "astra.dopa.eth",
            "@astra",
            "Tachi Native BTC & x402 Counterparty Agent",
            "0x231b0Ee14048e9dCcD1d247744d114a4EB5E8E63",
            "erc8004:bitcoin:0x77b2...astra4",
            EnsPolicyTextRecords {
                auto_approve_usd: 400.0,
                max_notional_usd: 3500.0,
                max_slippage_bps: 40,
                max_daily_drawdown_pct: 3.0,
                cooldown_secs: 20,
                paused: false,
                allowed_venues: vec!["tachi-satvm".into(), "x402".into()],
            },
        ),
    ];

    specs
        .into_iter()
        .map(|(ens, handle, role, resolver, erc_id, policy)| {
            let text_records = build_ens_text_records(erc_id, &policy);
            EnsAgentRecord {
                ens_name: ens.into(),
                agent_handle: handle.into(),
                role: role.into(),
                resolver_address: resolver.into(),
                erc8004_agent_id: erc_id.into(),
                namehash_hex: compute_ens_namehash(ens),
                policy,
                text_records,
                updated_at: updated_at.clone(),
            }
        })
        .collect()
}

pub fn seed_hcs_anchors(topic_id: &str, receipt_hashes: &[String]) -> Vec<HederaHcsAnchor> {
    let mut anchors = Vec::new();
    let mut running_prev = "0000000000000000".to_string();
    for (idx, r_hash) in receipt_hashes.iter().enumerate() {
        let seq = (idx + 1) as u64;
        let running_hash = sha256_hex(format!("hcs:{topic_id}:{seq}:{running_prev}:{r_hash}").as_bytes());
        running_prev = running_hash.clone();
        anchors.push(HederaHcsAnchor {
            topic_id: topic_id.to_string(),
            sequence_number: seq,
            consensus_timestamp: format!("1764730{:03}.000000000", 100 + idx),
            running_hash,
            receipt_hash: r_hash.clone(),
            action_type: if idx == 0 {
                "hedera.topic_initialized"
            } else {
                "dopa.receipt_anchored"
            }
            .to_string(),
            mirror_node_url: hedera_mirror_message_url(topic_id, seq),
        });
    }
    anchors
}

pub fn seed_initial_executions() -> Vec<UniswapExecutionRecord> {
    vec![UniswapExecutionRecord {
        id: "swap_seed_01".into(),
        pair: "ETH/USDC".into(),
        amount_usd: 380.0,
        expected_out_amount: 0.11875,
        out_symbol: "ETH".into(),
        status: "executed_auto".into(),
        hook_address: "0xD09A440000000000000000000000000000004080".into(),
        checkpoint_id: None,
        receipt_id: "rcpt_0003".into(),
        hcs_sequence: 3,
        created_at: "2026-12-03T03:04:18Z".into(),
    }]
}
