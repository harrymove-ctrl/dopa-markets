# Dopa Uniswap v4 Risk Guard Hook

`contracts/src/DopaRiskGuardHook.sol` implements on-chain `beforeSwap` risk enforcement matching the Rust `dopa-domain::risk_firewall` policy model and ENS `*.dopa.eth` text records.

## Enforced Invariants

1. **ENS Binding (`DopaPolicyUnbound`)**: Swaps fail closed unless the agent wallet is bound to a non-zero ENS node (`ada.dopa.eth`).
2. **Slippage Cap (`DopaSlippageExceeded`)**: Reverts when requested swap slippage exceeds `maxSlippageBps` (capped at `500` bps).
3. **Hard Notional Ceiling (`DopaNotionalExceeded`)**: Reverts when `notionalUsdE6` exceeds `maxNotionalUsdE6`.
4. **Anti-Churn Cooldown (`DopaCooldownActive`)**: Reverts when consecutive swaps occur faster than `cooldownSeconds`.
5. **Single-Use Human Warrant (`DopaWarrantRequired`)**: Swaps between `autoApproveUsdE6` and `maxNotionalUsdE6` require an approved `payloadHash` warrant signed via the Dopa `Hold 0.6s to Approve` gate, consumed atomically on swap execution.
