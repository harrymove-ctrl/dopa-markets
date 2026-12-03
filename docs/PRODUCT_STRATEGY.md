# Dopa Product Strategy & Komoroske Scorecard

Dopa turns autonomous market execution from an unbounded key-holding script into a multiplayer, policy-bound trading desk across Hedera, Uniswap v4, ENS, and Tachi native Bitcoin x402.

## 1. Seven-Gate Concept Evaluation

| Gate | Assessment | Implementation Proof |
| :--- | :--- | :--- |
| 1. Two-Year Paradigm Test | Two years ago, multi-chain agentic execution over HTTP `402`, ENS policy text records, and Uniswap v4 hooks did not exist together as a coherent runtime. | `DopaRiskGuardHook.sol` + `/api/markets/x402/signal` |
| 2. Token Efficiency & Mechanistic 1000x | LLM reasoning selects intent once; deterministic Rust (`evaluate_swap_policy`) and Solidity enforce every slippage, notional, stop-loss, and cooldown check at zero token cost. | `crates/dopa-domain/src/risk_firewall.rs` |
| 3. Coasian Floor & Multi-Player | Small trading pods and external LPs collaborate in one desk with strict private vault vs shared LP room boundaries (`#hedera-treasury` vs `#lp-shared`). | `crates/dopa-domain/src/seed.rs` |
| 4. Turf & Action-Bound Security | Keys never enter prompts; approvals bind to canonical SHA-256 payload hashes (`Hold 0.6s to Approve`), and all receipts export offline as `.dopa-bundle/v1`. | `crates/dopa-ledger/src/lib.rs` |
| 5. Villain + Black Mirror Test | Agents pay their own compute from counterparty fees (`+$264.20` net margin on Hedera) while preserving human final authority on large swaps. | `crates/dopa-ledger/src/markets.rs` |
| 6. Falsifiability (`Way to Be Wrong`) | Hypothesis: deterministic pre-trade ENS firewalls plus `0.6s` warrants cut unauthorized slippage or size breaches to zero without blocking micro-rebalances (`<= $500`). Disproven if latency exceeds `50ms` or valid micro-swaps fail. | `cargo test --workspace` (`28/28` passing) |
| 7. Multi-Venue Trading Desk Reuse | `evaluate_swap_policy` directly mirrors multi-venue `R01..R13` risk rules (unbound profile fail-closed, max slippage, daily drawdown lock, mandatory stop-loss, anti-churn cooldown, and post-quantum compliance receipts). | `crates/dopa-domain/src/risk_firewall.rs` |

## 2. Track-Stacking Strategy (ETHGlobal Agentic Markets)

1. **Primary Anchor (Hedera Continuity, $15K)**: Self-sustaining treasury metering HTS USDC counterparty fees vs compute spend (`1,480h` runway) with every `ML-DSA-65` receipt anchored onto HCS topic `0.0.5142804`.
2. **Execution Layer (Uniswap Foundation, $5K)**: `DopaRiskGuardHook.sol` `beforeSwap` checks plus live quote, auto-execution under `$500`, and `Hold 0.6s` warrant staging above `$500`.
3. **Identity & Policy Layer (ENS, $5K)**: `ada.dopa.eth`, `theo.dopa.eth`, `lia.dopa.eth`, and `astra.dopa.eth` exposing live editable policy text records.
4. **Native BTC Micro-Payments (Tachi, $1.75K)**: Real HTTP `402 Payment Required` challenge endpoint unlocked via single-use 250-sat Tachi SatVM payments.
