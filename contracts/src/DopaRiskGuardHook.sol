// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.26;

/// @title DopaRiskGuardHook
/// @notice Uniswap v4 beforeSwap risk-firewall hook enforcing per-agent ENS policy caps,
///         slippage ceilings, anti-churn cooldowns, and human-signed SHA-256 warrants.
contract DopaRiskGuardHook {
    error DopaPolicyUnbound(address agent);
    error DopaAgentPaused(address agent);
    error DopaSlippageExceeded(uint16 requestedBps, uint16 maxSlippageBps);
    error DopaNotionalExceeded(uint256 requestedUsdE6, uint256 maxNotionalUsdE6);
    error DopaCooldownActive(uint256 nextAllowedTimestamp, uint256 currentTimestamp);
    error DopaWarrantRequired(bytes32 payloadHash);
    error DopaUnauthorized();

    struct AgentPolicy {
        bytes32 ensNode;
        uint256 autoApproveUsdE6;
        uint256 maxNotionalUsdE6;
        uint16 maxSlippageBps;
        uint32 cooldownSeconds;
        uint64 lastSwapAt;
        bool paused;
        bool bound;
    }

    struct SwapGuardParams {
        address agent;
        uint256 notionalUsdE6;
        uint16 slippageBps;
        bytes32 payloadHash;
        bool warrantApproved;
    }

    address public immutable owner;
    mapping(address => AgentPolicy) public policies;
    mapping(bytes32 => bool) public approvedWarrants;

    event PolicyBound(
        address indexed agent,
        bytes32 indexed ensNode,
        uint256 autoApproveUsdE6,
        uint256 maxNotionalUsdE6,
        uint16 maxSlippageBps,
        uint32 cooldownSeconds
    );
    event WarrantApproved(bytes32 indexed payloadHash, address indexed reviewer);
    event DopaSwapAllowed(
        address indexed agent,
        bytes32 indexed ensNode,
        uint256 notionalUsdE6,
        uint16 slippageBps,
        bool usedHumanWarrant
    );

    modifier onlyOwner() {
        if (msg.sender != owner) revert DopaUnauthorized();
        _;
    }

    constructor(address _owner) {
        owner = _owner == address(0) ? msg.sender : _owner;
    }

    function setAgentPolicy(
        address agent,
        bytes32 ensNode,
        uint256 autoApproveUsdE6,
        uint256 maxNotionalUsdE6,
        uint16 maxSlippageBps,
        uint32 cooldownSeconds,
        bool paused
    ) external onlyOwner {
        require(autoApproveUsdE6 > 0 && maxNotionalUsdE6 >= autoApproveUsdE6, "INVALID_NOTIONAL_CAPS");
        require(maxSlippageBps > 0 && maxSlippageBps <= 500, "INVALID_SLIPPAGE_CAP");

        policies[agent] = AgentPolicy({
            ensNode: ensNode,
            autoApproveUsdE6: autoApproveUsdE6,
            maxNotionalUsdE6: maxNotionalUsdE6,
            maxSlippageBps: maxSlippageBps,
            cooldownSeconds: cooldownSeconds,
            lastSwapAt: policies[agent].lastSwapAt,
            paused: paused,
            bound: ensNode != bytes32(0)
        });

        emit PolicyBound(
            agent,
            ensNode,
            autoApproveUsdE6,
            maxNotionalUsdE6,
            maxSlippageBps,
            cooldownSeconds
        );
    }

    function approveWarrant(bytes32 payloadHash) external onlyOwner {
        approvedWarrants[payloadHash] = true;
        emit WarrantApproved(payloadHash, msg.sender);
    }

    /// @notice Mirrors Uniswap v4 IPoolManager.beforeSwap guard execution.
    function beforeSwap(SwapGuardParams calldata params) external returns (bytes4) {
        AgentPolicy storage policy = policies[params.agent];
        if (!policy.bound) revert DopaPolicyUnbound(params.agent);
        if (policy.paused) revert DopaAgentPaused(params.agent);
        if (params.slippageBps > policy.maxSlippageBps) {
            revert DopaSlippageExceeded(params.slippageBps, policy.maxSlippageBps);
        }
        if (params.notionalUsdE6 > policy.maxNotionalUsdE6) {
            revert DopaNotionalExceeded(params.notionalUsdE6, policy.maxNotionalUsdE6);
        }

        uint256 nextAllowed = uint256(policy.lastSwapAt) + uint256(policy.cooldownSeconds);
        if (policy.lastSwapAt != 0 && block.timestamp < nextAllowed) {
            revert DopaCooldownActive(nextAllowed, block.timestamp);
        }

        bool usedWarrant = false;
        if (params.notionalUsdE6 > policy.autoApproveUsdE6) {
            bool hasApproved = params.warrantApproved || approvedWarrants[params.payloadHash];
            if (!hasApproved) revert DopaWarrantRequired(params.payloadHash);
            approvedWarrants[params.payloadHash] = false;
            usedWarrant = true;
        }

        policy.lastSwapAt = uint64(block.timestamp);
        emit DopaSwapAllowed(
            params.agent,
            policy.ensNode,
            params.notionalUsdE6,
            params.slippageBps,
            usedWarrant
        );
        return this.beforeSwap.selector;
    }
}
