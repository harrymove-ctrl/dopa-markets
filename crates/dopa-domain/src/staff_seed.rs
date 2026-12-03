use crate::staff::{
    AgentPass, AlwaysWarrantGrant, BuiltInRoleConfig, ClientEncryptedEnvelope,
    DraftPullRequestSummary, IssueToPrRun, JournalStep, PlanTierOption, PlanUsageSummary,
    PluginRuntimeStatus, PrTestResult, SessionAddon, StaffDevice, StaffSession, WarrantRequest,
};
use dopa_crypto::sha256_hex;

pub fn redact_secrets(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for token in raw.split_whitespace() {
        if !out.is_empty() {
            out.push(' ');
        }
        let clean = token.trim_matches(|c: char| matches!(c, ',' | ';' | '"' | '\'' | '(' | ')'));
        let lower = clean.to_ascii_lowercase();
        let is_secret = lower.starts_with("sk-")
            || lower.starts_with("ghp_")
            || lower.starts_with("github_pat_")
            || lower.starts_with("lin_api_")
            || lower.starts_with("xoxb-")
            || lower.starts_with("zrk_");
        if is_secret {
            out.push_str("[REDACTED_SECRET]");
        } else {
            out.push_str(token);
        }
    }
    out
}

pub fn contains_raw_secret(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    lower.contains("sk-")
        || lower.contains("ghp_")
        || lower.contains("github_pat_")
        || lower.contains("lin_api_")
        || lower.contains("xoxb-")
        || lower.contains("zrk_")
}

pub fn seal_client_envelope(plaintext_context: &str) -> ClientEncryptedEnvelope {
    let scrubbed = redact_secrets(plaintext_context);
    let payload_sha256 = sha256_hex(scrubbed.as_bytes());
    let mut cipher_input = String::from("org_kms_envelope_v1:");
    cipher_input.push_str(&payload_sha256);
    let stream_digest = sha256_hex(cipher_input.as_bytes());
    ClientEncryptedEnvelope {
        cipher: "AES-256-GCM".into(),
        org_key_id: "kms_org_commandoss_v1".into(),
        ciphertext_b64: format!("enc_v1_{}", &stream_digest[..40]),
        payload_sha256,
        operator_readable: false,
    }
}

pub fn seed_staff_devices() -> Vec<StaffDevice> {
    vec![
        StaffDevice {
            id: "dev_macbook_pro".into(),
            label: "MacBook Pro (Desk)".into(),
            kind: "desktop_macos".into(),
            location_target: "laptop".into(),
            connected: true,
            daemon_without_app: false,
        },
        StaffDevice {
            id: "dev_mac_mini".into(),
            label: "Mac mini (Always-on)".into(),
            kind: "always_on_mac".into(),
            location_target: "always_on_mac".into(),
            connected: true,
            daemon_without_app: true,
        },
        StaffDevice {
            id: "dev_iphone".into(),
            label: "iPhone 16 Pro".into(),
            kind: "mobile_ios".into(),
            location_target: "mobile".into(),
            connected: true,
            daemon_without_app: false,
        },
        StaffDevice {
            id: "dev_android".into(),
            label: "Pixel 9 Pro".into(),
            kind: "mobile_android".into(),
            location_target: "mobile".into(),
            connected: true,
            daemon_without_app: false,
        },
        StaffDevice {
            id: "dev_cloud_sandbox".into(),
            label: "Cloud Sandbox (1 vCPU · 2 GiB)".into(),
            kind: "cloud_sandbox".into(),
            location_target: "cloud".into(),
            connected: true,
            daemon_without_app: true,
        },
    ]
}

pub fn seed_agent_pass() -> AgentPass {
    AgentPass {
        allowed_tools: vec![
            "read_file".into(),
            "edit_file".into(),
            "run_tests".into(),
            "git_branch".into(),
            "github_open_draft_pr".into(),
            "linear_update_issue".into(),
        ],
        allowed_commands: vec![
            "cargo test".into(),
            "bun test".into(),
            "git status".into(),
            "git diff".into(),
            "git checkout -b".into(),
        ],
        allowed_paths: vec!["/workspace/dopa/**".into()],
        network_allowlist: vec![
            "api.github.com".into(),
            "testnet.mirrornode.hedera.com".into(),
            "api.zroute.ai".into(),
            "crates.io".into(),
            "registry.npmjs.org".into(),
        ],
        allowed_secrets: vec![
            "GITHUB_APP_TOKEN".into(),
            "LINEAR_BOT_TOKEN".into(),
        ],
        budget_limit_usd: 25.0,
        budget_used_usd: 4.2,
        expires_at: "2026-12-31T23:59:59Z".into(),
        always_warrant_grants: vec![AlwaysWarrantGrant {
            id: "grant_staging_preview".into(),
            action_key: "network:staging.commandoss.com".into(),
            label: "Allow staging health check host (staging.commandoss.com)".into(),
            added_by: "Harry Phan".into(),
            added_at: "2026-11-16T09:15:00Z".into(),
        }],
    }
}

pub fn seed_staff_sessions() -> Vec<StaffSession> {
    let pr = DraftPullRequestSummary {
        number: 12,
        url: "https://github.com/harrymove-ctrl/dopa/pull/12".into(),
        branch: "staff/dopa-risk-firewall-v4".into(),
        is_draft: true,
        what_changed: "Wired ENS policy text records into DopaRiskGuardHook pre-swap checks and Hedera HCS anchoring.".into(),
        tests: vec![
            PrTestResult {
                suite: "cargo test -p dopa-ledger".into(),
                passed: 18,
                total: 18,
                status: "passed".into(),
            },
            PrTestResult {
                suite: "bun --cwd apps/web build".into(),
                passed: 1,
                total: 1,
                status: "passed".into(),
            },
        ],
    };

    vec![
        StaffSession {
            id: "sess_handoff_live".into(),
            title: "Refactor session handoff WIP branch sync".into(),
            coding_agent: "Claude Code".into(),
            agent_login_mode: "Engineer local CLI login".into(),
            location: "laptop".into(),
            controlling_device_id: "dev_macbook_pro".into(),
            watching_device_ids: vec![
                "dev_mac_mini".into(),
                "dev_iphone".into(),
                "dev_android".into(),
            ],
            status: "waiting_warrant".into(),
            status_reason: "Waiting for Warrant approval to call staging billing webhook".into(),
            current_step_index: 2,
            last_completed_step: "Committed WIP changes on wip/sess-handoff-live and ran 14 unit tests".into(),
            journal_steps: vec![
                JournalStep {
                    index: 0,
                    label: "Inspect workspace repository inside macOS Seatbelt sandbox".into(),
                    completed: true,
                    completed_at: Some("2026-11-17T03:40:00Z".into()),
                },
                JournalStep {
                    index: 1,
                    label: "Commit uncommitted edits to wip/sess-handoff-live and run unit tests".into(),
                    completed: true,
                    completed_at: Some("2026-11-17T03:44:00Z".into()),
                },
                JournalStep {
                    index: 2,
                    label: "Call webhooks.stripe.com to verify sandbox billing webhook".into(),
                    completed: false,
                    completed_at: None,
                },
                JournalStep {
                    index: 3,
                    label: "Open draft pull request with test summary".into(),
                    completed: false,
                    completed_at: None,
                },
            ],
            wip_branch: "wip/sess-handoff-live".into(),
            uncommitted_files: vec![
                "crates/dopa-ledger/src/markets.rs".into(),
                "apps/web/src/components/workspace/MarketsSection.tsx".into(),
            ],
            conversation_summary: "2 completed journal turns; paused cleanly before external webhook call.".into(),
            memory_items: vec![
                "Keep secrets in OS Keychain locally and Infisical in cloud".into(),
                "Never repeat completed journal steps after crash or handoff".into(),
            ],
            terminal_history: vec![
                "$ git checkout -b wip/sess-handoff-live".into(),
                "$ cargo test -p dopa-ledger -- --nocapture (18 passed)".into(),
            ],
            skills: vec![SessionAddon {
                name: "delivery-review".into(),
                kind: "skill".into(),
                approved: true,
            }],
            mcp_servers: vec![SessionAddon {
                name: "linear-tracker".into(),
                kind: "mcp".into(),
                approved: true,
            }],
            secrets_source: "macOS Keychain".into(),
            secrets_transferred: false,
            encrypted_envelope: seal_client_envelope("sess_handoff_live journal context"),
            handoff_count: 1,
            issue_id: None,
            draft_pr: None,
            updated_at: "2026-11-17T03:45:00Z".into(),
        },
        StaffSession {
            id: "sess_linear_412".into(),
            title: "Linear issue: OAuth callback state nonce check".into(),
            coding_agent: "Codex".into(),
            agent_login_mode: "Engineer local CLI login (Always-on Mac)".into(),
            location: "always_on_mac".into(),
            controlling_device_id: "dev_mac_mini".into(),
            watching_device_ids: vec!["dev_macbook_pro".into(), "dev_iphone".into()],
            status: "done".into(),
            status_reason: "Opened Draft PR #428 on GitHub and posted verification results to Linear.".into(),
            current_step_index: 4,
            last_completed_step: "Posted Draft PR #428 link and test results on Linear issue".into(),
            journal_steps: vec![
                JournalStep {
                    index: 0,
                    label: "Mark Linear issue In Progress and create branch staff/eng-412-oauth-callback-guard".into(),
                    completed: true,
                    completed_at: Some("2026-11-17T01:10:00Z".into()),
                },
                JournalStep {
                    index: 1,
                    label: "Implement callback state nonce guard inside workspace sandbox".into(),
                    completed: true,
                    completed_at: Some("2026-11-17T01:16:00Z".into()),
                },
                JournalStep {
                    index: 2,
                    label: "Run cargo test and web build checks".into(),
                    completed: true,
                    completed_at: Some("2026-11-17T01:21:00Z".into()),
                },
                JournalStep {
                    index: 3,
                    label: "Open Draft PR #428 and post outcome back to Linear".into(),
                    completed: true,
                    completed_at: Some("2026-11-17T01:23:00Z".into()),
                },
            ],
            wip_branch: "staff/eng-412-oauth-callback-guard".into(),
            uncommitted_files: Vec::new(),
            conversation_summary: "Completed overnight on Always-on Mac mini with desktop app closed.".into(),
            memory_items: vec!["Default role Pass allows draft PR creation only; merge requires Warrant.".into()],
            terminal_history: vec![
                "$ git checkout -b staff/eng-412-oauth-callback-guard".into(),
                "$ cargo test -p dopa-ledger (18 passed)".into(),
                "$ gh pr create --draft --title 'Tighten OAuth callback nonce check'".into(),
            ],
            skills: vec![SessionAddon {
                name: "rust-testing".into(),
                kind: "skill".into(),
                approved: true,
            }],
            mcp_servers: vec![SessionAddon {
                name: "github-host".into(),
                kind: "mcp".into(),
                approved: true,
            }],
            secrets_source: "macOS Keychain (Mac mini)".into(),
            secrets_transferred: false,
            encrypted_envelope: seal_client_envelope("sess_linear_412 overnight run"),
            handoff_count: 0,
            issue_id: Some("ISS-412".into()),
            draft_pr: Some(pr),
            updated_at: "2026-11-17T01:23:00Z".into(),
        },
    ]
}

pub fn seed_warrants() -> Vec<WarrantRequest> {
    vec![WarrantRequest {
        id: "war_stripe_webhook".into(),
        session_id: "sess_handoff_live".into(),
        action_key: "network:webhooks.stripe.com".into(),
        title: "Call webhooks.stripe.com outside standing Pass allowlist".into(),
        tool_name: "http_post".into(),
        target: "webhooks.stripe.com".into(),
        reason: "Verify sandbox webhook signature retry behavior on current WIP branch.".into(),
        is_write: true,
        status: "pending".into(),
        scope: "action".into(),
        notified_mobile: true,
        notified_desktop: true,
        requested_at: "2026-11-17T03:45:00Z".into(),
        expires_at: "2026-11-17T12:45:00Z".into(),
        decided_by: None,
        decided_at: None,
        agent_feedback: None,
        receipt_id: None,
    }]
}

pub fn seed_plugin_runtime() -> PluginRuntimeStatus {
    PluginRuntimeStatus {
        active_policy_plugin: "dopa-ens-firewall/v1".into(),
        available_policy_plugins: vec![
            "dopa-ens-firewall/v1".into(),
            "uniswap-v4-risk-hook".into(),
        ],
        policy_reachable: true,
        active_verifiability_plugin: "dopa-hedera-hcs/v1".into(),
        available_verifiability_plugins: vec![
            "dopa-hedera-hcs/v1".into(),
            "ml-dsa-65-offline".into(),
        ],
        active_tracker_plugin: "linear".into(),
        active_git_host_plugin: "github".into(),
    }
}

pub fn seed_built_in_role(sessions: &[StaffSession]) -> BuiltInRoleConfig {
    let seeded_pr = sessions
        .iter()
        .find(|s| s.id == "sess_linear_412")
        .and_then(|s| s.draft_pr.clone())
        .unwrap_or(DraftPullRequestSummary {
            number: 12,
            url: "https://github.com/harrymove-ctrl/dopa/pull/12".into(),
            branch: "staff/dopa-risk-firewall-v4".into(),
            is_draft: true,
            what_changed: "Wired ENS policy text records into DopaRiskGuardHook.".into(),
            tests: Vec::new(),
        });

    BuiltInRoleConfig {
        role_id: "issue-to-draft-pr".into(),
        name: "Issue to Draft Pull Request".into(),
        enabled: true,
        preferred_location: "always_on_mac".into(),
        preselected_always_on_mac: true,
        runs: vec![IssueToPrRun {
            issue_id: "ISS-412".into(),
            title: "Tighten custom-domain OAuth callback state nonce check".into(),
            session_id: "sess_linear_412".into(),
            linear_status: "In Review".into(),
            location: "always_on_mac".into(),
            branch_name: "staff/eng-412-oauth-callback-guard".into(),
            draft_pr: seeded_pr,
            linear_outcome_comment: "Done: opened Draft PR #428 with 15/15 passing checks.".into(),
            outcome: "done".into(),
            created_at: "2026-11-17T01:23:00Z".into(),
        }],
    }
}

pub fn seed_plan_usage() -> PlanUsageSummary {
    PlanUsageSummary {
        active_plan: "Free".into(),
        own_machine_sessions: "Unlimited (Laptop & Always-on Mac)".into(),
        cloud_hours_limit: 10.0,
        cloud_hours_used: 2.4,
        cloud_hours_remaining: 7.6,
        overage_rate_label: "$0.15 / hour beyond plan".into(),
        cloud_model_access: "zroute".into(),
        consumer_login_cloud_blocked: true,
        tiers: vec![
            PlanTierOption {
                id: "free".into(),
                name: "Free".into(),
                price_label: "$0 / month".into(),
                included_summary: "Unlimited runs on own machines + 10 cloud sandbox hours".into(),
                cloud_hours: 10.0,
            },
            PlanTierOption {
                id: "pro".into(),
                name: "Pro".into(),
                price_label: "$20 / month".into(),
                included_summary: "Unlimited own-machine runs + 100 cloud sandbox hours (1 vCPU, 2 GiB)".into(),
                cloud_hours: 100.0,
            },
            PlanTierOption {
                id: "team".into(),
                name: "Team".into(),
                price_label: "$40 / seat / month".into(),
                included_summary: "250 cloud sandbox hours per seat, pooled across organization".into(),
                cloud_hours: 250.0,
            },
        ],
    }
}
