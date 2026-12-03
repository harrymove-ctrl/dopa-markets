use crate::models::{DecisionItem, EpicSpec, QualityBarItem, UpdateEntry};

pub fn baseline_epics() -> Vec<EpicSpec> {
    vec![
        EpicSpec {
            id: "E1".into(),
            title: "Hedera Self-Sustaining Treasury & HCS Audit".into(),
            scope_area: "Hedera ($15K Track)".into(),
            phase: "ETHGlobal Live".into(),
            baseline_status: "Ready".into(),
            goal_links: vec!["G1".into(), "G3".into()],
            capabilities: vec![
                "F1.1 Earn counterparty fees in HTS USDC and pay inference compute autonomously".into(),
                "F1.2 Anchor every ML-DSA-65 receipt onto Hedera Consensus Service topic 0.0.5142804".into(),
            ],
            acceptance_criteria: vec![
                "AC1.1 Net margin and runway hours update atomically on every fee or compute settlement".into(),
                "AC1.2 Every HCS sequence exposes a clickable Testnet Mirror Node URL".into(),
            ],
            summary: "Autonomous agent treasury that pays its own compute bills and publishes immutable HCS proofs.".into(),
        },
        EpicSpec {
            id: "E2".into(),
            title: "ENS Agent Identity & On-Chain Policy".into(),
            scope_area: "ENS ($5K Track)".into(),
            phase: "ETHGlobal Live".into(),
            baseline_status: "Ready".into(),
            goal_links: vec!["G2".into()],
            capabilities: vec![
                "F2.1 Bind every agent to a *.dopa.eth ENS record (ada.dopa.eth, theo.dopa.eth, lia.dopa.eth, astra.dopa.eth)".into(),
                "F2.2 Store autoApproveUsd, maxNotionalUsd, maxSlippageBps, and cooldownSecs in ENS text records".into(),
            ],
            acceptance_criteria: vec![
                "AC2.1 Unbound agents without a verified *.dopa.eth policy fail closed (ENS_POLICY_UNBOUND)".into(),
            ],
            summary: "ENS acts as the universal identity and live risk-policy pointer for every autonomous market agent.".into(),
        },
        EpicSpec {
            id: "E3".into(),
            title: "Uniswap v4 Guarded Execution & Hold-to-Approve".into(),
            scope_area: "Uniswap Foundation ($5K Track)".into(),
            phase: "ETHGlobal Live".into(),
            baseline_status: "Ready".into(),
            goal_links: vec!["G1".into(), "G3".into()],
            capabilities: vec![
                "F3.1 Route swaps through DopaRiskGuardHook (beforeSwap slippage, notional, cooldown, warrant check)".into(),
                "F3.2 Auto-execute micro-swaps inside ENS bounds; stage larger trades behind 0.6s Hold-to-Approve".into(),
            ],
            acceptance_criteria: vec![
                "AC3.1 Slippage breaches, missing stop-loss, and drawdown locks reject before signing".into(),
                "AC3.2 Staged swap approvals verify exact canonical SHA-256 payload hashes (TOCTOU guard)".into(),
            ],
            summary: "Deterministic pre-trade firewall pairing Uniswap v4 hooks with 0.6s human Hold-to-Approve warrants.".into(),
        },
        EpicSpec {
            id: "E4".into(),
            title: "Tachi Native BTC & HTTP 402 Marketplace".into(),
            scope_area: "Tachi ($1.75K Track)".into(),
            phase: "ETHGlobal Live".into(),
            baseline_status: "Ready".into(),
            goal_links: vec!["G1".into()],
            capabilities: vec![
                "F4.1 Serve gated alpha feeds returning real HTTP 402 Payment Required with X-PAYMENT-REQUIRED".into(),
                "F4.2 Settle 250-sat Tachi SatVM challenges autonomously via @astra with replay-safe nonces".into(),
            ],
            acceptance_criteria: vec![
                "AC4.1 Replayed or missing X-PAYMENT tokens return HTTP 402 Payment Required".into(),
                "AC4.2 Valid single-use Tachi settlement unlocks HTTP 200 OK payload and anchors HCS receipt".into(),
            ],
            summary: "Agent-to-agent native Bitcoin micro-payments over HTTP 402 without bridges or wrapped BTC.".into(),
        },
        EpicSpec {
            id: "E5".into(),
            title: "Post-Quantum ML-DSA-65 Audit Chain".into(),
            scope_area: "Core Security".into(),
            phase: "ETHGlobal Live".into(),
            baseline_status: "Ready".into(),
            goal_links: vec!["G3".into()],
            capabilities: vec![
                "F5.1 Sign every agent quote, swap, x402 payment, and human approval with NIST FIPS 204 ML-DSA-65".into(),
                "F5.2 Detect any payload or signature mutation in one click via Simulate Tamper Attack".into(),
            ],
            acceptance_criteria: vec![
                "AC5.1 Export secret-free .dopa-bundle/v1 archives verifiable offline".into(),
            ],
            summary: "Tamper-evident cryptographic receipts chaining human and agent decisions from genesis.".into(),
        },
        EpicSpec {
            id: "E6".into(),
            title: "Multiplayer Market Rooms & LP Isolation".into(),
            scope_area: "Workspace & RBAC".into(),
            phase: "ETHGlobal Live".into(),
            baseline_status: "Ready".into(),
            goal_links: vec!["G2".into(), "G3".into()],
            capabilities: vec![
                "F6.1 Separate shared desk rooms, private treasury vaults (#hedera-treasury), and LP guest rooms (#lp-shared)".into(),
                "F6.2 Prevent external LP guests from accessing private risk caps or staging swaps".into(),
            ],
            acceptance_criteria: vec![
                "AC6.1 External guest actors fail closed with 403 Forbidden outside #lp-shared".into(),
            ],
            summary: "Clean role boundaries so LPs verify proofs while internal alpha and keys stay isolated.".into(),
        },
    ]
}

pub fn baseline_quality_bar() -> Vec<QualityBarItem> {
    vec![
        QualityBarItem {
            id: "Q1".into(),
            dimension: "Firewall Determinism".into(),
            threshold: "100% fail-closed".into(),
            metric_link: "dopa-domain::risk_firewall".into(),
            criterion: "Every swap rejects unbound ENS records, slippage breaches, drawdown locks, and missing stop-losses before execution.".into(),
        },
        QualityBarItem {
            id: "Q2".into(),
            dimension: "HTTP 402 Conformance".into(),
            threshold: "Real 402 -> 200 status".into(),
            metric_link: "/api/markets/x402/signal".into(),
            criterion: "Unpaid or replayed requests receive real HTTP 402 Payment Required; valid Tachi X-PAYMENT unlocks HTTP 200 OK.".into(),
        },
        QualityBarItem {
            id: "Q3".into(),
            dimension: "Cryptographic Chain".into(),
            threshold: "100% ML-DSA-65 valid".into(),
            metric_link: "/api/ledger/verify".into(),
            criterion: "All receipts pass NIST FIPS 204 ML-DSA-65 verification and mirror to Hedera HCS.".into(),
        },
        QualityBarItem {
            id: "Q4".into(),
            dimension: "Visual & Layout Parity".into(),
            threshold: "0 overflow, 4.5:1 contrast".into(),
            metric_link: "tests/browser-qa.mjs".into(),
            criterion: "Landing /, /workspace, /workspace?view=markets, /updates, and /deck pass desktop and 390px mobile QA.".into(),
        },
    ]
}

pub fn baseline_decisions() -> Vec<DecisionItem> {
    vec![
        DecisionItem {
            id: "D1".into(),
            title: "Fail Closed on Unbound ENS Policies".into(),
            category: "ENS Identity".into(),
            proposal: "Reject any autonomous swap if the executing agent lacks a verified *.dopa.eth policy record.".into(),
            status: "locked".into(),
            owner_note: "Enforced in risk_firewall.rs".into(),
            updated_at: "2026-12-03T02:00:00Z".into(),
        },
        DecisionItem {
            id: "D2".into(),
            title: "Hold 0.6s to Approve Above Auto-Cap".into(),
            category: "Human Warrant".into(),
            proposal: "Require a 0.6s Hold-to-Approve gesture bound to the canonical SHA-256 quote hash when notional exceeds autoApproveUsd.".into(),
            status: "locked".into(),
            owner_note: "TOCTOU guard verified".into(),
            updated_at: "2026-12-03T02:05:00Z".into(),
        },
        DecisionItem {
            id: "D3".into(),
            title: "Anchor Every Receipt to Hedera HCS".into(),
            category: "Hedera Audit".into(),
            proposal: "Pair every ML-DSA-65 receipt with an immutable Hedera Consensus Service topic sequence.".into(),
            status: "locked".into(),
            owner_note: "Topic 0.0.5142804 active".into(),
            updated_at: "2026-12-03T02:10:00Z".into(),
        },
        DecisionItem {
            id: "D4".into(),
            title: "Single-Use Tachi x402 Payment Nonces".into(),
            category: "Tachi BTC".into(),
            proposal: "Consume each Tachi SatVM payment nonce on first unlock so replayed X-PAYMENT headers return HTTP 402.".into(),
            status: "locked".into(),
            owner_note: "Replay guard tested".into(),
            updated_at: "2026-12-03T02:15:00Z".into(),
        },
        DecisionItem {
            id: "D5".into(),
            title: "Mandatory Stop-Loss & Drawdown Breaker".into(),
            category: "Risk Firewall".into(),
            proposal: "Block directional execution when stop-loss is missing or daily drawdown meets the ENS circuit breaker.".into(),
            status: "locked".into(),
            owner_note: "Shared with Trading Gamblers desk".into(),
            updated_at: "2026-12-03T02:20:00Z".into(),
        },
        DecisionItem {
            id: "D6".into(),
            title: "Strict Guest LP Isolation".into(),
            category: "Room Privacy".into(),
            proposal: "Keep private treasury vaults and strategy parameters strictly inside #hedera-treasury.".into(),
            status: "locked".into(),
            owner_note: "RBAC tested".into(),
            updated_at: "2026-12-03T02:25:00Z".into(),
        },
    ]
}

pub fn changelog_updates() -> Vec<UpdateEntry> {
    vec![
        UpdateEntry {
            version: "0.1.0".into(),
            date: "2026-12-03".into(),
            title: "Dopa Launch: Autonomous Agentic Markets on Ergo Continuity Base".into(),
            highlight: "Built Dopa on the ErgoBot monochrome UI and ML-DSA-65 Rust ledger, adding live Hedera HCS self-sustaining treasury, Uniswap v4 risk-guard hook, ENS policy records, and Tachi native BTC HTTP 402 settlement.".into(),
            architecture: "Rust Axum + ML-DSA-65 + Hedera HCS + Uniswap v4 Hook + ENS + Tachi x402".into(),
            items: vec![
                "Implemented deterministic risk_firewall.rs enforcing ENS bounds, slippage caps, daily drawdown locks, cooldowns, and Hold-0.6s warrants".into(),
                "Built real HTTP 402 Payment Required signal gating at /api/markets/x402/signal with autonomous Tachi SatVM settlement".into(),
                "Added self-sustaining Hedera treasury tracking counterparty fees vs inference compute spend with live HCS Mirror Node anchors".into(),
                "Shipped DopaRiskGuardHook.sol for Uniswap v4 beforeSwap enforcement plus interactive /workspace?view=markets and /deck views".into(),
            ],
        },
    ]
}
