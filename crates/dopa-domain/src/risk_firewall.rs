use crate::markets::EnsAgentRecord;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FirewallDecision {
    AutoAllow,
    RequireHumanHold,
    Blocked,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RiskFirewallVerdict {
    pub decision: FirewallDecision,
    pub rule_code: String,
    pub reason: String,
    pub ens_name: Option<String>,
    pub notional_usd: f64,
    pub auto_approve_usd: f64,
    pub max_notional_usd: f64,
    pub slippage_bps: u32,
    pub max_slippage_bps: u32,
}

/// Deterministic, fail-closed policy firewall shared between Dopa Agentic Markets
/// and external trading desks. Enforces ENS-bound identity, slippage cap, daily drawdown
/// circuit breaker, mandatory stop-loss, cooldown window, and Hold-0.6s human warrant gates.
pub fn evaluate_swap_policy(
    agent_ens: Option<&EnsAgentRecord>,
    notional_usd: f64,
    slippage_bps: u32,
    daily_drawdown_pct: f64,
    seconds_since_last_trade: u64,
    has_stop_loss: bool,
) -> RiskFirewallVerdict {
    let Some(record) = agent_ens else {
        return RiskFirewallVerdict {
            decision: FirewallDecision::Blocked,
            rule_code: "ENS_POLICY_UNBOUND".into(),
            reason: "Agent has no verified *.dopa.eth ENS policy record; fail closed.".into(),
            ens_name: None,
            notional_usd,
            auto_approve_usd: 0.0,
            max_notional_usd: 0.0,
            slippage_bps,
            max_slippage_bps: 0,
        };
    };

    let policy = &record.policy;
    let ens = Some(record.ens_name.clone());

    if !notional_usd.is_finite() || notional_usd <= 0.0 {
        return RiskFirewallVerdict {
            decision: FirewallDecision::Blocked,
            rule_code: "INVALID_NOTIONAL".into(),
            reason: "Order notional USD must be positive and finite.".into(),
            ens_name: ens,
            notional_usd,
            auto_approve_usd: policy.auto_approve_usd,
            max_notional_usd: policy.max_notional_usd,
            slippage_bps,
            max_slippage_bps: policy.max_slippage_bps,
        };
    }

    if policy.paused {
        return RiskFirewallVerdict {
            decision: FirewallDecision::Blocked,
            rule_code: "AGENT_PAUSED".into(),
            reason: format!("{} policy is paused in ENS text records.", record.ens_name),
            ens_name: ens,
            notional_usd,
            auto_approve_usd: policy.auto_approve_usd,
            max_notional_usd: policy.max_notional_usd,
            slippage_bps,
            max_slippage_bps: policy.max_slippage_bps,
        };
    }

    if !has_stop_loss {
        return RiskFirewallVerdict {
            decision: FirewallDecision::Blocked,
            rule_code: "MISSING_STOP_LOSS".into(),
            reason: "Mandatory stop-loss / max-loss bound is required on directional execution.".into(),
            ens_name: ens,
            notional_usd,
            auto_approve_usd: policy.auto_approve_usd,
            max_notional_usd: policy.max_notional_usd,
            slippage_bps,
            max_slippage_bps: policy.max_slippage_bps,
        };
    }

    if slippage_bps > policy.max_slippage_bps {
        return RiskFirewallVerdict {
            decision: FirewallDecision::Blocked,
            rule_code: "SLIPPAGE_BREACH".into(),
            reason: format!(
                "Requested slippage {} bps exceeds {} ENS cap ({} bps).",
                slippage_bps, record.ens_name, policy.max_slippage_bps
            ),
            ens_name: ens,
            notional_usd,
            auto_approve_usd: policy.auto_approve_usd,
            max_notional_usd: policy.max_notional_usd,
            slippage_bps,
            max_slippage_bps: policy.max_slippage_bps,
        };
    }

    if daily_drawdown_pct >= policy.max_daily_drawdown_pct {
        return RiskFirewallVerdict {
            decision: FirewallDecision::Blocked,
            rule_code: "DRAWDOWN_LOCK".into(),
            reason: format!(
                "Daily drawdown {:.2}% hit or exceeded {:.2}% circuit breaker.",
                daily_drawdown_pct, policy.max_daily_drawdown_pct
            ),
            ens_name: ens,
            notional_usd,
            auto_approve_usd: policy.auto_approve_usd,
            max_notional_usd: policy.max_notional_usd,
            slippage_bps,
            max_slippage_bps: policy.max_slippage_bps,
        };
    }

    if seconds_since_last_trade < policy.cooldown_secs {
        return RiskFirewallVerdict {
            decision: FirewallDecision::Blocked,
            rule_code: "COOLDOWN_ACTIVE".into(),
            reason: format!(
                "Anti-churn cooldown active ({}s elapsed < {}s minimum).",
                seconds_since_last_trade, policy.cooldown_secs
            ),
            ens_name: ens,
            notional_usd,
            auto_approve_usd: policy.auto_approve_usd,
            max_notional_usd: policy.max_notional_usd,
            slippage_bps,
            max_slippage_bps: policy.max_slippage_bps,
        };
    }

    if notional_usd > policy.max_notional_usd {
        return RiskFirewallVerdict {
            decision: FirewallDecision::Blocked,
            rule_code: "MAX_NOTIONAL_EXCEEDED".into(),
            reason: format!(
                "Notional ${:.2} exceeds hard ENS limit ${:.2} for {}.",
                notional_usd, policy.max_notional_usd, record.ens_name
            ),
            ens_name: ens,
            notional_usd,
            auto_approve_usd: policy.auto_approve_usd,
            max_notional_usd: policy.max_notional_usd,
            slippage_bps,
            max_slippage_bps: policy.max_slippage_bps,
        };
    }

    if notional_usd > policy.auto_approve_usd {
        return RiskFirewallVerdict {
            decision: FirewallDecision::RequireHumanHold,
            rule_code: "REQUIRE_HUMAN_HOLD".into(),
            reason: format!(
                "Notional ${:.2} exceeds autonomous cap ${:.2}; staged for 0.6s Hold-to-Approve.",
                notional_usd, policy.auto_approve_usd
            ),
            ens_name: ens,
            notional_usd,
            auto_approve_usd: policy.auto_approve_usd,
            max_notional_usd: policy.max_notional_usd,
            slippage_bps,
            max_slippage_bps: policy.max_slippage_bps,
        };
    }

    RiskFirewallVerdict {
        decision: FirewallDecision::AutoAllow,
        rule_code: "AUTO_ALLOW".into(),
        reason: format!(
            "Within {} ENS autonomous bounds (notional <= ${:.2}, slippage <= {} bps).",
            record.ens_name, policy.auto_approve_usd, policy.max_slippage_bps
        ),
        ens_name: ens,
        notional_usd,
        auto_approve_usd: policy.auto_approve_usd,
        max_notional_usd: policy.max_notional_usd,
        slippage_bps,
        max_slippage_bps: policy.max_slippage_bps,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markets::seed_ens_records;

    #[test]
    fn firewall_blocks_unbound_slippage_drawdown_stop_cooldown_and_max_notional() {
        let records = seed_ens_records();
        let ada = &records[0];

        let unbound = evaluate_swap_policy(None, 250.0, 20, 0.4, 120, true);
        assert_eq!(unbound.decision, FirewallDecision::Blocked);
        assert_eq!(unbound.rule_code, "ENS_POLICY_UNBOUND");

        let slippage = evaluate_swap_policy(Some(ada), 250.0, 80, 0.4, 120, true);
        assert_eq!(slippage.decision, FirewallDecision::Blocked);
        assert_eq!(slippage.rule_code, "SLIPPAGE_BREACH");

        let drawdown = evaluate_swap_policy(Some(ada), 250.0, 20, 3.2, 120, true);
        assert_eq!(drawdown.decision, FirewallDecision::Blocked);
        assert_eq!(drawdown.rule_code, "DRAWDOWN_LOCK");

        let no_sl = evaluate_swap_policy(Some(ada), 250.0, 20, 0.4, 120, false);
        assert_eq!(no_sl.decision, FirewallDecision::Blocked);
        assert_eq!(no_sl.rule_code, "MISSING_STOP_LOSS");

        let cooldown = evaluate_swap_policy(Some(ada), 250.0, 20, 0.4, 10, true);
        assert_eq!(cooldown.decision, FirewallDecision::Blocked);
        assert_eq!(cooldown.rule_code, "COOLDOWN_ACTIVE");

        let max_cap = evaluate_swap_policy(Some(ada), 9500.0, 20, 0.4, 120, true);
        assert_eq!(max_cap.decision, FirewallDecision::Blocked);
        assert_eq!(max_cap.rule_code, "MAX_NOTIONAL_EXCEEDED");
    }

    #[test]
    fn firewall_distinguishes_auto_allow_from_human_hold_threshold() {
        let records = seed_ens_records();
        let ada = &records[0];

        let auto = evaluate_swap_policy(Some(ada), 420.0, 25, 0.5, 120, true);
        assert_eq!(auto.decision, FirewallDecision::AutoAllow);
        assert_eq!(auto.rule_code, "AUTO_ALLOW");

        let hold = evaluate_swap_policy(Some(ada), 1850.0, 25, 0.5, 120, true);
        assert_eq!(hold.decision, FirewallDecision::RequireHumanHold);
        assert_eq!(hold.rule_code, "REQUIRE_HUMAN_HOLD");
    }
}
