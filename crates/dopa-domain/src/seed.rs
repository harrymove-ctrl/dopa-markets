use crate::models::{
    ActionStepPreview, AgentProfile, ApprovalCheckpoint, BentoNotification, ChannelMessage,
    ChannelRoom, ComputeNodeSummary, DialCategory, PortableSkillEntry, TeamMember, TelemetryDial,
};
use dopa_crypto::{
    canonical_sha256, DeterministicIdentity, ReceiptEnvelope, SignedReceipt, GENESIS_HASH,
    SIGNATURE_ALGORITHM,
};

pub fn seed_agents() -> Vec<AgentProfile> {
    vec![
        AgentProfile {
            id: "agent_ada".into(),
            handle: "@ada".into(),
            name: "Ada".into(),
            role: "Uniswap v4 Execution".into(),
            status: "active".into(),
            model: "Claude 4.5 Sonnet".into(),
            provider: "zroute.ai".into(),
            compute_target: "dopa-node-01".into(),
            accent_hex: "#0063d1".into(),
            seed: 101,
            summary: "Quotes and routes Uniswap v4 swaps inside ada.dopa.eth slippage and notional bounds.".into(),
        },
        AgentProfile {
            id: "agent_theo".into(),
            handle: "@theo".into(),
            name: "Theo".into(),
            role: "Risk & ENS Verifier".into(),
            status: "verifying".into(),
            model: "Gemini 2.5 Pro".into(),
            provider: "zroute.ai".into(),
            compute_target: "dopa-node-01".into(),
            accent_hex: "#4e6b55".into(),
            seed: 202,
            summary: "Verifies *.dopa.eth policy records, oracle sanity, and pre-trade stop-loss bounds.".into(),
        },
        AgentProfile {
            id: "agent_lia".into(),
            handle: "@lia".into(),
            name: "Lia".into(),
            role: "Hedera Treasury".into(),
            status: "waiting_approval".into(),
            model: "Claude 4.5 Sonnet".into(),
            provider: "zroute.ai".into(),
            compute_target: "Hedera Testnet HCS".into(),
            accent_hex: "#b8cdbb".into(),
            seed: 303,
            summary: "Tracks counterparty fee revenue vs inference spend and anchors every receipt to Hedera HCS.".into(),
        },
        AgentProfile {
            id: "agent_astra".into(),
            handle: "@astra".into(),
            name: "Astra".into(),
            role: "Tachi BTC & x402".into(),
            status: "idle".into(),
            model: "GPT-4.1".into(),
            provider: "zroute.ai".into(),
            compute_target: "Tachi SatVM Vault".into(),
            accent_hex: "#5aa8ff".into(),
            seed: 404,
            summary: "Negotiates HTTP 402 signal challenges and settles native BTC micro-payments via Tachi.".into(),
        },
    ]
}

pub fn seed_team() -> Vec<TeamMember> {
    vec![
        TeamMember { id: "usr_daniel".into(), name: "Daniel Lam".into(), title: "Head of Risk & Desk".into(), role: "owner".into(), status: "online".into() },
        TeamMember { id: "usr_tyr".into(), name: "Tyr".into(), title: "Liquidity & Markets".into(), role: "admin".into(), status: "online".into() },
        TeamMember { id: "usr_harry".into(), name: "Harry Phan".into(), title: "Protocol Architect".into(), role: "member".into(), status: "online".into() },
        TeamMember { id: "usr_nikola".into(), name: "Nikola Le".into(), title: "Smart Contracts".into(), role: "member".into(), status: "online".into() },
        TeamMember { id: "usr_uy".into(), name: "Uy Le".into(), title: "Execution Systems".into(), role: "member".into(), status: "away".into() },
        TeamMember { id: "usr_ben".into(), name: "Ben Ha".into(), title: "Quant Engineer".into(), role: "member".into(), status: "online".into() },
        TeamMember { id: "usr_hulk".into(), name: "Hulk Nguyen".into(), title: "Hedera Infra".into(), role: "member".into(), status: "online".into() },
        TeamMember { id: "usr_rowan".into(), name: "Rowan Nguyen".into(), title: "UI & Telemetry".into(), role: "member".into(), status: "online".into() },
        TeamMember { id: "usr_ikaris".into(), name: "Ikaris Dinh".into(), title: "Security & Audit".into(), role: "member".into(), status: "away".into() },
        TeamMember { id: "usr_toan".into(), name: "Toan Nguyen".into(), title: "QA & Verification".into(), role: "member".into(), status: "online".into() },
        TeamMember { id: "usr_henry".into(), name: "Henry Nguyen".into(), title: "Partner Integrations".into(), role: "member".into(), status: "online".into() },
        TeamMember { id: "usr_guest".into(), name: "LP Counterparty".into(), title: "External LP Guest".into(), role: "guest".into(), status: "online".into() },
    ]
}

pub fn seed_compute_node() -> ComputeNodeSummary {
    ComputeNodeSummary {
        id: "node_dopa_01".into(),
        hostname: "dopa-exec-mac-studio-01".into(),
        mode: "Outbound Encrypted Tunnel + HCS Anchor".into(),
        inbound_ports: 0,
        status: "healthy".into(),
        cpu_summary: "M2 Ultra · 24 cores · 192 GB".into(),
        region: "Dopa Market Node · Local VPC".into(),
    }
}

pub fn seed_telemetry() -> TelemetryDial {
    TelemetryDial {
        total_runs: 142,
        goal_runs: 180,
        verified_share_pct: 100,
        active_days: 28,
        daily_spend_usd: 48.20,
        spend_delta_label: "+$312.40 net earned".into(),
        weekly_run_bars: vec![28, 36, 44, 34],
        heatmap_cells: vec![
            1, 2, 3, 2, 4, 3, 1,
            2, 4, 4, 3, 2, 3, 2,
            1, 3, 4, 4, 4, 2, 3,
            3, 4, 2, 3, 4, 4, 3,
            2, 3, 4, 4, 4, 3, 0,
        ],
        latency_series_ms: vec![42, 38, 35, 31, 28, 24, 19, 14],
        categories: vec![
            DialCategory { id: "engineering".into(), label: "Uniswap v4".into(), short_label: "Swap".into(), current: 64, goal: 80, unit: "runs".into() },
            DialCategory { id: "qa".into(), label: "ENS & Risk".into(), short_label: "Risk".into(), current: 46, goal: 60, unit: "runs".into() },
            DialCategory { id: "releases".into(), label: "Hedera & x402".into(), short_label: "Settle".into(), current: 32, goal: 40, unit: "runs".into() },
        ],
    }
}

pub fn seed_notifications() -> Vec<BentoNotification> {
    vec![
        BentoNotification {
            id: "notif_1".into(),
            agent_handle: "@lia".into(),
            title: "ETH/USDC $1,850 rebalance exceeds $500 ENS auto-cap.".into(),
            subtitle: "Staged for 0.6s Hold-to-Approve with DopaRiskGuardHook pin.".into(),
            relative_time: "now".into(),
            kind: "approval".into(),
        },
        BentoNotification {
            id: "notif_2".into(),
            agent_handle: "@astra".into(),
            title: "Tachi BTC x402 orderflow settled (250 sats).".into(),
            subtitle: "Anchored to Hedera HCS topic 0.0.5142804 with zero errors.".into(),
            relative_time: "3m ago".into(),
            kind: "verified".into(),
        },
    ]
}

pub fn seed_approvals() -> Vec<ApprovalCheckpoint> {
    let rel_args = serde_json::json!({
        "protocol": "uniswap-v4",
        "hook": "0xD09A440000000000000000000000000000004080",
        "ensAgent": "ada.dopa.eth",
        "pair": "ETH/USDC",
        "notionalUsd": 1850.0,
        "slippageBps": 25,
        "stopLossPct": 1.25
    });
    let rel_sha256 = canonical_sha256(&rel_args).unwrap_or_else(|_| "0".repeat(64));

    let ops_args = serde_json::json!({
        "protocol": "hedera-hcs",
        "topicId": "0.0.5142804",
        "action": "Settle inference compute invoice from earned HTS USDC fees",
        "amountUsd": 12.40,
        "selfSustaining": true
    });
    let ops_sha256 = canonical_sha256(&ops_args).unwrap_or_else(|_| "0".repeat(64));

    let client_args = serde_json::json!({
        "room": "#lp-shared",
        "ensVerified": true,
        "hederaTopic": "0.0.5142804",
        "includeInternalRiskParams": false
    });
    let client_sha256 = canonical_sha256(&client_args).unwrap_or_else(|_| "0".repeat(64));

    vec![
        ApprovalCheckpoint {
            id: "chk_rel_2_4".into(),
            channel_id: "ch_uniswap_v4".into(),
            agent_handle: "@ada".into(),
            title: "Approve $1,850 ETH/USDC Uniswap v4 swap".into(),
            summary: "Notional exceeds ada.dopa.eth $500 autonomous cap. DopaRiskGuardHook verified 25 bps slippage and 1.25% stop-loss.".into(),
            target_account: "uniswap-v4:ada.dopa.eth".into(),
            tool_name: "execute_guarded_swap".into(),
            diff_preview: vec![
                "-  Requested $1,850 ETH/USDC swap exceeds ada.dopa.eth $500 auto-cap".into(),
                "+  Route via DopaRiskGuardHook with 25 bps max slippage and 1.25% SL".into(),
                "+  Sign ML-DSA-65 warrant and anchor sequence to Hedera HCS 0.0.5142804".into(),
            ],
            payload_args: rel_args,
            payload_sha256: rel_sha256,
            status: "pending".into(),
            reviewer_name: None,
            resolved_at: None,
            receipt_id: None,
        },
        ApprovalCheckpoint {
            id: "chk_ops_renewals".into(),
            channel_id: "ch_hedera_treasury".into(),
            agent_handle: "@lia".into(),
            title: "Settle $12.40 compute bill from earned Hedera fees".into(),
            summary: "Uses counterparty x402 fee balance on Hedera HTS to cover 24h model inference with net surplus intact.".into(),
            target_account: "hedera:0.0.5142804".into(),
            tool_name: "settle_hedera_compute".into(),
            diff_preview: vec![
                "-  Pending 24h inference compute invoice ($12.40) on @lia node".into(),
                "+  Pay from HTS USDC fee pool ($312.40 earned vs $48.20 spend)".into(),
                "+  Log Mirror Node verifiable settlement on HCS topic 0.0.5142804".into(),
            ],
            payload_args: ops_args,
            payload_sha256: ops_sha256,
            status: "approved".into(),
            reviewer_name: Some("Tyr".into()),
            resolved_at: Some("2026-12-03T02:10:00Z".into()),
            receipt_id: None,
        },
        ApprovalCheckpoint {
            id: "chk_client_preview".into(),
            channel_id: "ch_lp_shared".into(),
            agent_handle: "@theo".into(),
            title: "Publish verified LP yield & risk digest".into(),
            summary: "Shares audited Hedera HCS fee metrics and ENS policy limits in #lp-shared while keeping private strategy private.".into(),
            target_account: "ens:dopa.eth".into(),
            tool_name: "share_lp_digest".into(),
            diff_preview: vec![
                "-  LP counterparties waiting for verified 24h fee and slippage digest".into(),
                "+  Publish signed Hedera HCS anchor summary in #lp-shared".into(),
                "+  Exclude internal risk thresholds and private desk notes".into(),
            ],
            payload_args: client_args,
            payload_sha256: client_sha256,
            status: "approved".into(),
            reviewer_name: Some("Harry Phan".into()),
            resolved_at: Some("2026-12-03T03:09:00Z".into()),
            receipt_id: None,
        },
    ]
}

pub fn seed_channels_and_receipts() -> (Vec<ChannelRoom>, Vec<SignedReceipt>) {
    let id_harry = DeterministicIdentity::from_label("usr_harry", "Harry Phan");
    let id_ada = DeterministicIdentity::from_label("agent_ada", "@ada");
    let id_theo = DeterministicIdentity::from_label("agent_theo", "@theo");
    let id_lia = DeterministicIdentity::from_label("agent_lia", "@lia");
    let id_daniel = DeterministicIdentity::from_label("usr_daniel", "Daniel Lam");
    let id_node = DeterministicIdentity::from_label("node_dopa_01", "dopa-exec-mac-studio-01");

    let mut receipts = Vec::new();

    let push_receipt = |receipts: &mut Vec<SignedReceipt>,
                        signer: &DeterministicIdentity,
                        actor_kind: &str,
                        action_type: &str,
                        summary: &str,
                        epic_ref: &str,
                        target_ref: &str,
                        payload_json: serde_json::Value,
                        created_at: &str,
                        parent: Option<String>| {
        let seq = (receipts.len() + 1) as u64;
        let prev_hash = receipts
            .last()
            .map(|r| r.receipt_hash.clone())
            .unwrap_or_else(|| GENESIS_HASH.to_string());
        let payload_hash = canonical_sha256(&payload_json).unwrap_or_default();
        let receipt_id = format!("rcpt_{seq:04}");
        let env = ReceiptEnvelope {
            v: 1,
            alg: SIGNATURE_ALGORITHM.into(),
            org_id: "org_dopa_markets".into(),
            actor_id: signer.entity_id.clone(),
            actor_name: signer.display_name.clone(),
            actor_kind: actor_kind.into(),
            action_type: action_type.into(),
            summary: summary.into(),
            epic_ref: epic_ref.into(),
            target_ref: target_ref.into(),
            payload_hash,
            prev_hash,
            created_at: created_at.into(),
        };
        if let Ok(signed) = signer.sign_envelope(receipt_id, seq, env, parent) {
            receipts.push(signed);
        }
    };

    push_receipt(
        &mut receipts,
        &id_node,
        "node",
        "node.enrolled",
        "Paired dopa-exec-mac-studio-01 and initialized Hedera HCS topic 0.0.5142804.",
        "E1/HEDERA",
        "node:dopa-exec-mac-studio-01",
        serde_json::json!({"hostname": "dopa-exec-mac-studio-01", "hederaTopic": "0.0.5142804", "inboundPorts": 0}),
        "2026-12-03T02:10:00Z",
        None,
    );

    let r1_id = receipts.last().map(|r| r.id.clone());
    push_receipt(
        &mut receipts,
        &id_harry,
        "human",
        "ens.policy_bound",
        "Bound ada.dopa.eth, theo.dopa.eth, lia.dopa.eth, and astra.dopa.eth ENS policy caps.",
        "E2/ENS",
        "ens:dopa.eth",
        serde_json::json!({"domain": "dopa.eth", "agents": 4, "autoApproveUsd": 500}),
        "2026-12-03T03:02:00Z",
        r1_id,
    );

    let r2_id = receipts.last().map(|r| r.id.clone());
    push_receipt(
        &mut receipts,
        &id_ada,
        "agent",
        "uniswap.auto_swap_executed",
        "Executed $380 ETH/USDC rebalance through DopaRiskGuardHook within ada.dopa.eth bounds.",
        "E3/UNISWAP",
        "uniswap-v4:ETH/USDC",
        serde_json::json!({"notionalUsd": 380.0, "slippageBps": 18, "hook": "0xD09A44...4080"}),
        "2026-12-03T03:04:18Z",
        r2_id,
    );

    let r3_id = receipts.last().map(|r| r.id.clone());
    push_receipt(
        &mut receipts,
        &id_theo,
        "agent",
        "tachi.x402_settled",
        "Settled 250 sats HTTP 402 orderflow challenge via Tachi SatVM for @astra.",
        "E4/TACHI",
        "tachi:x402:btc-orderflow",
        serde_json::json!({"amountSats": 250, "scheme": "x402-tachi-satvm", "httpStatus": 200}),
        "2026-12-03T03:05:45Z",
        r3_id,
    );

    let r4_id = receipts.last().map(|r| r.id.clone());
    push_receipt(
        &mut receipts,
        &id_daniel,
        "human",
        "risk.private_vault_locked",
        "Locked private drawdown circuit breaker (3.0% daily max) inside #hedera-treasury.",
        "E5/FIREWALL",
        "channel:ch_hedera_treasury",
        serde_json::json!({"visibility": "private", "maxDailyDrawdownPct": 3.0}),
        "2026-12-03T03:18:00Z",
        r4_id,
    );

    let r5_id = receipts.last().map(|r| r.id.clone());
    push_receipt(
        &mut receipts,
        &id_lia,
        "agent",
        "approval.requested",
        "Staged $1,850 ETH/USDC swap warrant (exceeds $500 ENS auto-cap) for 0.6s Hold-to-Approve.",
        "E3/WARRANT",
        "checkpoint:chk_rel_2_4",
        serde_json::json!({"checkpoint": "chk_rel_2_4", "notionalUsd": 1850.0}),
        "2026-12-03T03:20:00Z",
        r5_id,
    );

    let rooms = vec![
        ChannelRoom {
            id: "ch_market_desk".into(),
            name: "#market-desk".into(),
            visibility: "shared".into(),
            summary: "Multi-agent trading desk coordinating Uniswap v4, ENS policies, Hedera fees, and Tachi BTC x402.".into(),
            isolation_note: "Shared with Dopa desk members. Private treasury keys and LP guest rooms stay separate.".into(),
            active_agent: "@astra".into(),
            members: vec!["Daniel Lam".into(), "Tyr".into(), "Harry Phan".into(), "Nikola Le".into(), "Ben Ha".into(), "@ada".into(), "@astra".into()],
            messages: vec![
                ChannelMessage {
                    id: "msg_gen_1".into(),
                    author_name: "Tyr".into(),
                    author_handle: "@tyr".into(),
                    author_kind: "human".into(),
                    body: "@astra Request the latest Tachi BTC orderflow signal over HTTP 402 and verify Hedera fee runway.".into(),
                    created_at: "01:40 UTC".into(),
                    receipt_id: None,
                    steps: Vec::new(),
                },
                ChannelMessage {
                    id: "msg_gen_2".into(),
                    author_name: "Astra".into(),
                    author_handle: "@astra".into(),
                    author_kind: "agent".into(),
                    body: "Handled HTTP 402 challenge from /api/markets/x402/signal, settled 250 sats via Tachi SatVM, and anchored the receipt on Hedera HCS topic 0.0.5142804.".into(),
                    created_at: "01:41 UTC".into(),
                    receipt_id: Some("rcpt_0004".into()),
                    steps: vec![
                        ActionStepPreview { step: "01".into(), owner: "x402".into(), detail: "Received HTTP 402 challenge (250 sats, TAURUS vault)".into(), timing: "12 ms".into() },
                        ActionStepPreview { step: "02".into(), owner: "Tachi".into(), detail: "Settled native BTC micro-payment on SatVM with replay nonce".into(), timing: "190 ms".into() },
                        ActionStepPreview { step: "03".into(), owner: "Hedera HCS".into(), detail: "Anchored settlement receipt #4 to topic 0.0.5142804".into(), timing: "1.4 ms".into() },
                    ],
                },
            ],
        },
        ChannelRoom {
            id: "ch_uniswap_v4".into(),
            name: "#uniswap-v4".into(),
            visibility: "shared".into(),
            summary: "Uniswap v4 liquidity routing, DopaRiskGuardHook validation, and ETH/USDC rebalance warrants.".into(),
            isolation_note: "Visible to desk members. Swaps above ada.dopa.eth $500 auto-cap require 0.6s Hold-to-Approve.".into(),
            active_agent: "@ada".into(),
            members: vec!["Harry Phan".into(), "Tyr".into(), "Rowan Nguyen".into(), "@ada".into(), "@theo".into(), "@lia".into()],
            messages: vec![
                ChannelMessage {
                    id: "msg_1".into(),
                    author_name: "Harry Phan".into(),
                    author_handle: "@harry".into(),
                    author_kind: "human".into(),
                    body: "@ada Check ada.dopa.eth slippage bounds, execute the $380 ETH/USDC micro-rebalance, and stage the $1,850 pool rebalance for Hold-to-Approve.".into(),
                    created_at: "03:02 UTC".into(),
                    receipt_id: Some("rcpt_0002".into()),
                    steps: Vec::new(),
                },
                ChannelMessage {
                    id: "msg_2".into(),
                    author_name: "Ada".into(),
                    author_handle: "@ada".into(),
                    author_kind: "agent".into(),
                    body: "Executed $380 ETH/USDC swap automatically via DopaRiskGuardHook (18 bps slippage). Passing $1,850 warrant check to @theo.".into(),
                    created_at: "03:04 UTC".into(),
                    receipt_id: Some("rcpt_0003".into()),
                    steps: vec![
                        ActionStepPreview { step: "01".into(), owner: "ENS".into(), detail: "Resolved ada.dopa.eth text records (autoCap $500, maxSlip 35 bps)".into(), timing: "24 ms".into() },
                        ActionStepPreview { step: "02".into(), owner: "Uniswap v4".into(), detail: "Simulated beforeSwap on DopaRiskGuardHook (18 bps < 35 bps)".into(), timing: "145 ms".into() },
                        ActionStepPreview { step: "03".into(), owner: "Ledger".into(), detail: "Signed ML-DSA-65 receipt and anchored to Hedera HCS".into(), timing: "1.4 ms".into() },
                    ],
                },
                ChannelMessage {
                    id: "msg_3".into(),
                    author_name: "Theo".into(),
                    author_handle: "@theo".into(),
                    author_kind: "agent".into(),
                    body: "Verified oracle sanity, 1.25% stop-loss bound, and 25 bps slippage on the $1,850 ETH/USDC quote. Flagged REQUIRE_HUMAN_HOLD because $1,850 > $500 cap.".into(),
                    created_at: "03:05 UTC".into(),
                    receipt_id: None,
                    steps: vec![
                        ActionStepPreview { step: "01".into(), owner: "Firewall".into(), detail: "Evaluated evaluate_swap_policy against ada.dopa.eth".into(), timing: "18 ms".into() },
                        ActionStepPreview { step: "02".into(), owner: "Oracle".into(), detail: "Verified ETH/USDC spot deviation within 8 bps threshold".into(), timing: "95 ms".into() },
                        ActionStepPreview { step: "03".into(), owner: "Warrant".into(), detail: "Returned REQUIRE_HUMAN_HOLD for $1,850 notional".into(), timing: "1.1 ms".into() },
                    ],
                },
                ChannelMessage {
                    id: "msg_4".into(),
                    author_name: "Lia".into(),
                    author_handle: "@lia".into(),
                    author_kind: "agent".into(),
                    body: "Staged $1,850 ETH/USDC swap warrant in Approvals with exact SHA-256 payload pin. Hold 0.6s to Approve whenever ready.".into(),
                    created_at: "03:20 UTC".into(),
                    receipt_id: Some("rcpt_0006".into()),
                    steps: vec![
                        ActionStepPreview { step: "01".into(), owner: "Approvals".into(), detail: "Pinned canonical SHA-256 payload for chk_rel_2_4".into(), timing: "1.2 ms".into() },
                        ActionStepPreview { step: "02".into(), owner: "Hedera HCS".into(), detail: "Queued mirror anchor on topic 0.0.5142804".into(), timing: "22 ms".into() },
                    ],
                },
            ],
        },
        ChannelRoom {
            id: "ch_btc_x402".into(),
            name: "#btc-x402".into(),
            visibility: "shared".into(),
            summary: "Tachi native Bitcoin SatVM micro-payments and HTTP 402 counterparty data marketplace.".into(),
            isolation_note: "Visible to desk members. Private signing keys never leave the local hardware enclave.".into(),
            active_agent: "@theo".into(),
            members: vec!["Harry Phan".into(), "Toan Nguyen".into(), "Henry Nguyen".into(), "@theo".into(), "@astra".into()],
            messages: vec![
                ChannelMessage {
                    id: "msg_ops_1".into(),
                    author_name: "Toan Nguyen".into(),
                    author_handle: "@toan".into(),
                    author_kind: "human".into(),
                    body: "@theo Verify HTTP 402 replay protection on Tachi SatVM before opening the BTC signal feed to external agents.".into(),
                    created_at: "02:48 UTC".into(),
                    receipt_id: None,
                    steps: Vec::new(),
                },
                ChannelMessage {
                    id: "msg_ops_2".into(),
                    author_name: "Theo".into(),
                    author_handle: "@theo".into(),
                    author_kind: "agent".into(),
                    body: "Verified HTTP 402 challenge-response flow: unauthenticated requests return 402 Payment Required, single-use Tachi nonces unlock 200 OK, and replays fail closed.".into(),
                    created_at: "02:49 UTC".into(),
                    receipt_id: None,
                    steps: vec![
                        ActionStepPreview { step: "01".into(), owner: "HTTP 402".into(), detail: "Confirmed missing X-PAYMENT returns 402 with X-PAYMENT-REQUIRED".into(), timing: "14 ms".into() },
                        ActionStepPreview { step: "02".into(), owner: "Tachi".into(), detail: "Verified single-use nonce consumption in dopa-ledger".into(), timing: "18 ms".into() },
                        ActionStepPreview { step: "03".into(), owner: "Audit".into(), detail: "Recorded verification proof on Hedera HCS chain".into(), timing: "1.2 ms".into() },
                    ],
                },
            ],
        },
        ChannelRoom {
            id: "ch_hedera_treasury".into(),
            name: "#hedera-treasury".into(),
            visibility: "private".into(),
            summary: "Private leadership vault tracking self-sustaining agent fees, inference compute runway, and risk circuit breakers.".into(),
            isolation_note: "Strict private room: internal drawdown limits and vault parameters never leak to shared or LP rooms.".into(),
            active_agent: "@lia".into(),
            members: vec!["Daniel Lam".into(), "Tyr".into(), "@lia".into()],
            messages: vec![
                ChannelMessage {
                    id: "msg_p1".into(),
                    author_name: "Daniel Lam".into(),
                    author_handle: "@daniel".into(),
                    author_kind: "human".into(),
                    body: "@lia Enforce a hard 3.0% daily drawdown lock across all *.dopa.eth agents and keep net Hedera compute runway above 1,000 hours.".into(),
                    created_at: "03:18 UTC".into(),
                    receipt_id: Some("rcpt_0005".into()),
                    steps: Vec::new(),
                },
                ChannelMessage {
                    id: "msg_p2".into(),
                    author_name: "Lia".into(),
                    author_handle: "@lia".into(),
                    author_kind: "agent".into(),
                    body: "Locked 3.0% daily drawdown circuit breaker in #hedera-treasury. Net fee balance is +$264.20 ($312.40 earned vs $48.20 compute spend, 1,480h runway).".into(),
                    created_at: "03:18 UTC".into(),
                    receipt_id: None,
                    steps: vec![
                        ActionStepPreview { step: "01".into(), owner: "Firewall".into(), detail: "Set maxDailyDrawdownPct = 3.0% across *.dopa.eth".into(), timing: "0.9 ms".into() },
                        ActionStepPreview { step: "02".into(), owner: "Hedera HTS".into(), detail: "Verified $312.40 earned fees vs $48.20 compute spend".into(), timing: "12 ms".into() },
                        ActionStepPreview { step: "03".into(), owner: "Privacy".into(), detail: "Isolated private treasury limits from #lp-shared".into(), timing: "0.8 ms".into() },
                    ],
                },
            ],
        },
        ChannelRoom {
            id: "ch_lp_shared".into(),
            name: "#lp-shared".into(),
            visibility: "guest".into(),
            summary: "External LP counterparty room showing only signed Hedera HCS audit proofs and ENS policy bounds.".into(),
            isolation_note: "External LP guests see only approved yield digests and public Mirror Node HCS anchors.".into(),
            active_agent: "@theo".into(),
            members: vec!["LP Counterparty".into(), "Henry Nguyen".into(), "@theo".into()],
            messages: vec![
                ChannelMessage {
                    id: "msg_g1".into(),
                    author_name: "Henry Nguyen".into(),
                    author_handle: "@henry".into(),
                    author_kind: "human".into(),
                    body: "@theo Post the latest Hedera HCS audit sequence and ada.dopa.eth policy hash for our LP partners.".into(),
                    created_at: "03:10 UTC".into(),
                    receipt_id: None,
                    steps: Vec::new(),
                },
                ChannelMessage {
                    id: "msg_g2".into(),
                    author_name: "LP Counterparty".into(),
                    author_handle: "@guest".into(),
                    author_kind: "human".into(),
                    body: "Verified! We can inspect the Mirror Node HCS topic and ENS slippage limits without seeing private desk notes.".into(),
                    created_at: "03:12 UTC".into(),
                    receipt_id: None,
                    steps: Vec::new(),
                },
            ],
        },
    ];

    (rooms, receipts)
}

pub fn seed_skills() -> Vec<PortableSkillEntry> {
    vec![
        PortableSkillEntry {
            slug: "uniswap-v4-risk-firewall/SKILL.md".into(),
            sha256: "e7f42a9d18b4c9310b5169e2f004d23c1b8a7d6f0a5c12b9e4d12a78f90c3312".into(),
            summary: "Enforces ENS slippage, stop-loss, cooldown, and Hold-0.6s notional warrants before Uniswap v4 swaps.".into(),
        },
        PortableSkillEntry {
            slug: "hedera-hcs-self-sustaining/SKILL.md".into(),
            sha256: "9b120e3c47f15a8d2c664180b1f09a3c7d8812e4f5c690a3b7d128e49c1a0021".into(),
            summary: "Settles inference compute from earned counterparty fees and anchors ML-DSA-65 receipts to Hedera HCS.".into(),
        },
        PortableSkillEntry {
            slug: "tachi-btc-x402-client/SKILL.md".into(),
            sha256: "4a891d2b6f30e771c5a4d8920b3e7f12a8c96d4b5e0f12a34c5d6e7f8a9b0c1d".into(),
            summary: "Negotiates HTTP 402 Payment Required challenges with Tachi SatVM and verifies single-use settlement nonces.".into(),
        },
    ]
}
