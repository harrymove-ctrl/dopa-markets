import {
  Alert,
  Button,
  CardFooter,
  CheckboxPill,
  Chip,
  CountChip,
  FactStrip,
  Icon,
  Input,
  List,
  ListRow,
  OptionCard,
  Segmented,
  Select,
} from "@agenteschat/ui";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";

export const ENS_EAC_ROLES = [
  "ROLE_REGISTRAR",
  "ROLE_SET_RESOLVER",
  "ROLE_SET_TEXT",
  "ROLE_EXECUTE_SWAP",
  "ROLE_PAY_X402",
  "ROLE_TREASURY_SPEND",
] as const;

export type EnsEacRole = (typeof ENS_EAC_ROLES)[number];

export interface EnsPolicyView {
  ensName: string;
  handle: string;
  role: string;
  agentId: string;
  status: "active" | "pruned";
  network: "sepolia" | "mainnet";
  namehash: string;
  walletAddress: string;
  autoApproveUsd: number;
  maxNotionalUsd: number;
  maxSlippageBps: number;
  maxDailyDrawdownPct: number;
  eac: {
    roles: EnsEacRole[];
    adminRoles: EnsEacRole[];
    roleBitmapHex: string;
    delegatedBy: string | null;
    lastCalldata: string;
    updatedAt: string;
  };
  ensip25: {
    registryAddress: string;
    chainId: number;
    numericId: number;
    erc7930Registry: string;
    textKey: string;
    value: string;
  };
  ensip26: {
    agentContext: string;
    mcpEndpoint: string;
    a2aEndpoint: string;
  };
  ensip28: {
    ownedAccounts: Array<{
      address: string;
      chainId: number;
      consentMessage: string;
      signature: string;
      verified: boolean;
      signedAt: string;
    }>;
  };
  ensip31: {
    preferences: Array<{
      chainId: number;
      chainName: string;
      assetSymbol: string;
      tokenAddress?: string;
    }>;
    encodedHex: string;
    textKey: string;
  };
  fitness: {
    score: number;
    swapsExecuted: number;
    reverts: number;
    pnlUsd: number;
  };
  onchainSync?: {
    network: "sepolia" | "mainnet";
    syncedName: string;
    resolvedAddress: string | null;
    resolverAddress: string | null;
    blockNumber: string | null;
    syncedAt: string;
  };
  updatedAt: string;
}

export interface EnsNamespaceView {
  parentDomain: string;
  network: "sepolia" | "mainnet";
  universalResolver: string;
  verifiableFactory: string;
  userRegistryImpl: string;
  subregistryNamehash: string;
  ownerAddress: string;
  updatedAt: string;
}

interface LiveResolution {
  ensName: string;
  normalized: string;
  network: "sepolia" | "mainnet";
  rpcUrl: string;
  namehash: string;
  universalResolver: string;
  blockNumber: string | null;
  resolvedAddress: string | null;
  resolverAddress: string | null;
  records: Record<string, string | null>;
  resolved: boolean;
  error?: string;
  checkedAt: string;
}

interface EnsEvolutionTrace {
  actorEns: string;
  executedSwap: { id: string; status: string; notionalUsd: number };
  stagedWarrant: { id: string; status: string; warrantStatus: string; notionalUsd: number };
  hederaNetDeltaUsd: number;
  hederaRunwayHours: number;
  prunedEns: string | null;
  regrownEns: string;
}

type EnsTab = "fleet" | "eac" | "ensip" | "resolver";

export function DopaEnsPanel({
  orgId,
  namespace,
  policies,
  selectedEns,
  onSelectEns,
  agentByHandle,
  theoAvatar,
  onInvalidate,
}: {
  orgId: string;
  namespace: EnsNamespaceView;
  policies: Record<string, EnsPolicyView>;
  selectedEns: string;
  onSelectEns: (ensName: string) => void;
  agentByHandle: Map<string, { id: string; name: string }>;
  theoAvatar?: { id: string; name: string };
  onInvalidate: () => void;
}) {
  const list = Object.values(policies);
  const activePolicy = policies[selectedEns] ?? list[0]!;
  const [subTab, setSubTab] = useState<EnsTab>("fleet");
  const [notice, setNotice] = useState<{ tone: "neutral" | "danger"; text: string } | null>(null);

  const [parentDomain, setParentDomain] = useState(namespace.parentDomain);
  const [network, setNetwork] = useState<"sepolia" | "mainnet">(namespace.network);
  const [autoApproveInput, setAutoApproveInput] = useState(String(activePolicy.autoApproveUsd));
  const [maxSlippageInput, setMaxSlippageInput] = useState(String(activePolicy.maxSlippageBps));
  const [maxNotionalInput, setMaxNotionalInput] = useState(String(activePolicy.maxNotionalUsd));
  const [maxDrawdownInput, setMaxDrawdownInput] = useState(String(activePolicy.maxDailyDrawdownPct));

  const [spawnLabel, setSpawnLabel] = useState("arb");
  const [spawnRole, setSpawnRole] = useState("Arbitrage & Range Guard");
  const [rolesDraft, setRolesDraft] = useState<EnsEacRole[]>(activePolicy.eac.roles);
  const [delegateFrom, setDelegateFrom] = useState(
    list.find((p) => p.eac.adminRoles.length > 0)?.ensName ?? activePolicy.ensName,
  );
  const [delegateRole, setDelegateRole] = useState<EnsEacRole>("ROLE_PAY_X402");

  const [contextDraft, setContextDraft] = useState(activePolicy.ensip26.agentContext);
  const [mcpDraft, setMcpDraft] = useState(activePolicy.ensip26.mcpEndpoint);
  const [a2aDraft, setA2aDraft] = useState(activePolicy.ensip26.a2aEndpoint);

  const [resolveName, setResolveName] = useState("ens.eth");
  const [resolveNetwork, setResolveNetwork] = useState<"sepolia" | "mainnet">("mainnet");
  const [resolution, setResolution] = useState<LiveResolution | null>(null);
  const [lastLoopTrace, setLastLoopTrace] = useState<EnsEvolutionTrace | null>(null);
  const [walletTxUrl, setWalletTxUrl] = useState<string | null>(null);

  useEffect(() => {
    setParentDomain(namespace.parentDomain);
    setNetwork(namespace.network);
  }, [namespace.parentDomain, namespace.network]);

  useEffect(() => {
    setAutoApproveInput(String(activePolicy.autoApproveUsd));
    setMaxSlippageInput(String(activePolicy.maxSlippageBps));
    setMaxNotionalInput(String(activePolicy.maxNotionalUsd));
    setMaxDrawdownInput(String(activePolicy.maxDailyDrawdownPct));
    setRolesDraft(activePolicy.eac.roles);
    setContextDraft(activePolicy.ensip26.agentContext);
    setMcpDraft(activePolicy.ensip26.mcpEndpoint);
    setA2aDraft(activePolicy.ensip26.a2aEndpoint);
  }, [activePolicy]);

  async function postEns(path: string, body: unknown) {
    const res = await fetch(`/api/app/organizations/${orgId}/zen/markets/ens/${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(String(payload.message ?? `ENS request failed (${res.status})`));
    }
    return payload;
  }

  const namespaceMutation = useMutation({
    mutationFn: () => postEns("namespace", { parentDomain, network }),
    onSuccess: () => {
      setNotice({ tone: "neutral", text: `Subtree updated to *.${parentDomain} (${network}).` });
      onInvalidate();
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });

  const policyMutation = useMutation({
    mutationFn: () =>
      postEns("policy", {
        ensName: activePolicy.ensName,
        autoApproveUsd: Number(autoApproveInput) || 500,
        maxNotionalUsd: Number(maxNotionalInput) || 5000,
        maxSlippageBps: Number(maxSlippageInput) || 35,
        maxDailyDrawdownPct: Number(maxDrawdownInput) || 3,
      }),
    onSuccess: (p) => {
      setNotice({ tone: "neutral", text: `Saved ${activePolicy.ensName} ERC-8004 policy (${String(p.receiptId ?? "signed")}).` });
      onInvalidate();
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });

  const spawnMutation = useMutation({
    mutationFn: () =>
      postEns("fleet/spawn", {
        label: spawnLabel,
        role: spawnRole,
        autoApproveUsd: 400,
        maxNotionalUsd: 4000,
        maxSlippageBps: 30,
        maxDailyDrawdownPct: 3,
        roles: ["ROLE_EXECUTE_SWAP", "ROLE_SET_TEXT"],
      }),
    onSuccess: (p) => {
      const created = (p.policy as { ensName?: string } | undefined)?.ensName;
      if (created) onSelectEns(created);
      setNotice({ tone: "neutral", text: `Spawned ${created ?? spawnLabel} into *.${namespace.parentDomain} subtree.` });
      onInvalidate();
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });

  const pruneMutation = useMutation({
    mutationFn: (mode: "specific" | "weakest") =>
      postEns("fleet/prune", mode === "weakest" ? { mode: "weakest" } : { mode: "specific", ensName: activePolicy.ensName }),
    onSuccess: (p) => {
      const pruned = (p.pruned as { ensName?: string } | undefined)?.ensName;
      setNotice({ tone: "neutral", text: `Pruned ${pruned ?? "agent"} and revoked all ENSv2 EAC roles.` });
      onInvalidate();
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });

  const eacSaveMutation = useMutation({
    mutationFn: () => postEns("eac", { action: "set", ensName: activePolicy.ensName, roles: rolesDraft }),
    onSuccess: () => {
      setNotice({ tone: "neutral", text: `Updated ENSv2 EAC roles for ${activePolicy.ensName}.` });
      onInvalidate();
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });

  const eacDelegateMutation = useMutation({
    mutationFn: () =>
      postEns("eac", { action: "delegate", fromEns: delegateFrom, toEns: activePolicy.ensName, role: delegateRole }),
    onSuccess: () => {
      setNotice({ tone: "neutral", text: `${delegateFrom} delegated ${delegateRole} to ${activePolicy.ensName}.` });
      onInvalidate();
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });

  const recordsMutation = useMutation({
    mutationFn: () =>
      postEns("records", {
        ensName: activePolicy.ensName,
        agentContext: contextDraft,
        mcpEndpoint: mcpDraft,
        a2aEndpoint: a2aDraft,
      }),
    onSuccess: () => {
      setNotice({ tone: "neutral", text: `Saved ENSIP-26/31 metadata for ${activePolicy.ensName}.` });
      onInvalidate();
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });

  const resolveMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(
        `/api/app/organizations/${orgId}/zen/markets/ens/resolve?name=${encodeURIComponent(resolveName)}&network=${resolveNetwork}`,
        { credentials: "include" },
      );
      const payload = (await res.json()) as { resolution: LiveResolution };
      setResolution(payload.resolution);
      return payload.resolution;
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });

  const syncMutation = useMutation({
    mutationFn: () => postEns("sync", { targetEns: activePolicy.ensName, resolveName, network: resolveNetwork }),
    onSuccess: (p) => {
      const res = p.resolution as LiveResolution | undefined;
      if (res) setResolution(res);
      setNotice({ tone: "neutral", text: `Synced onchain resolution from ${resolveName} (${resolveNetwork}) into ${activePolicy.ensName}.` });
      onInvalidate();
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });

  const evolveMutation = useMutation({
    mutationFn: () => postEns("evolve", { regrowPrefix: "evo" }),
    onSuccess: (p) => {
      const trace = p.trace as EnsEvolutionTrace | undefined;
      if (trace) {
        setLastLoopTrace(trace);
        onSelectEns(trace.regrownEns);
      }
      setNotice({
        tone: "neutral",
        text: trace
          ? `Closed loop verified: ${trace.actorEns} EAC -> Hook (1 executed, 1 staged) -> Hedera +$${trace.hederaNetDeltaUsd.toFixed(2)} -> pruned ${trace.prunedEns ?? "none"} -> regrew ${trace.regrownEns}.`
          : "Closed-loop evolution completed.",
      });
      onInvalidate();
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });

  const walletBroadcastMutation = useMutation({
    mutationFn: async () => {
      const eth = (window as unknown as {
        ethereum?: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };
      }).ethereum;
      if (!eth) {
        throw new Error(
          `No browser wallet detected. Connect MetaMask or run: ENS_PRIVATE_KEY=0x... node scripts/ensv2-register-fleet.mjs --parent ${namespace.parentDomain} --network ${resolveNetwork} --broadcast`,
        );
      }
      const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      const from = accounts?.[0];
      if (!from) throw new Error("Wallet returned no active account.");
      const targetChainHex = resolveNetwork === "mainnet" ? "0x1" : "0xaa36a7";
      await eth.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: targetChainHex }],
      });
      const to = resolution?.resolverAddress ?? namespace.userRegistryImpl;
      const txHash = (await eth.request({
        method: "eth_sendTransaction",
        params: [{ from, to, data: activePolicy.eac.lastCalldata }],
      })) as string;
      return { txHash, network: resolveNetwork };
    },
    onSuccess: ({ txHash, network: net }) => {
      const base = net === "mainnet" ? "https://etherscan.io/tx/" : "https://sepolia.etherscan.io/tx/";
      setWalletTxUrl(`${base}${txHash}`);
      setNotice({ tone: "neutral", text: `Broadcasted ${activePolicy.ensName} EAC calldata on ${net}: ${txHash}` });
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });

  return (
    <>
      <div className="dm-hero">
        <div className="dm-hero__lead">
          {theoAvatar && <AgentAvatar agentId={theoAvatar.id} name={theoAvatar.name} size="md" />}
          <div className="dm-hero__copy">
            <h2 className="dm-hero__title">ENSv2 · Fleet Subtree, EAC Permissions & ENSIP 25/26/28/31</h2>
            <p className="dm-hero__sub">
              Subtree *.{namespace.parentDomain} ({namespace.network}) · UniversalResolver {namespace.universalResolver.slice(0, 10)}...
            </p>
          </div>
        </div>
        <Chip icon="key" tone={activePolicy.status === "pruned" ? "waiting" : "done"}>
          {activePolicy.ensName} ({activePolicy.eac.roles.length} roles)
        </Chip>
      </div>

      <Segmented<EnsTab>
        label="ENSv2 views"
        size="sm"
        value={subTab}
        onValueChange={(v) => {
          setSubTab(v);
          setNotice(null);
        }}
        options={[
          { value: "fleet", label: "Fleet & Policy", count: list.length },
          { value: "eac", label: "EAC Permissions", count: activePolicy.eac.roles.length },
          { value: "ensip", label: "ENSIP 25/26/28/31" },
          { value: "resolver", label: "Live Resolver" },
        ]}
      />

      <div className="dm-ens-grid" data-testid="ens-fleet-grid">
        {list.map((pol) => {
          const ag = agentByHandle.get(pol.handle);
          return (
            <OptionCard
              key={pol.ensName}
              pressed={activePolicy.ensName === pol.ensName}
              onClick={() => onSelectEns(pol.ensName)}
              className="dm-ens-option"
            >
              <span className="dm-ens-option__head">
                {ag && <AgentAvatar agentId={ag.id} name={ag.name} size="xs" />}
                <span>{pol.ensName}</span>
                <CountChip>{pol.status === "pruned" ? "pruned" : `${pol.fitness.score}pts`}</CountChip>
              </span>
              <span className="dm-ens-option__sub">
                {pol.role} · {pol.eac.roles.length} EAC roles
              </span>
            </OptionCard>
          );
        })}
      </div>

      {subTab === "fleet" && (
        <>
          <div className="dm-controls-row dm-ens-row">
            <div className="dm-field">
              <span className="dm-field__label">Namespace Root (.eth)</span>
              <Input aria-label="Namespace root" value={parentDomain} onChange={(e) => setParentDomain(e.target.value)} />
            </div>
            <div className="dm-field">
              <span className="dm-field__label">Network</span>
              <Select
                aria-label="ENS network"
                value={network}
                onValueChange={(v) => setNetwork(v as "sepolia" | "mainnet")}
                options={[
                  { value: "sepolia", label: "Sepolia (Testnet)" },
                  { value: "mainnet", label: "Ethereum Mainnet" },
                ]}
              />
            </div>
            <div className="dm-field">
              <span className="dm-field__label">VerifiableFactory</span>
              <Input aria-label="VerifiableFactory" value={namespace.verifiableFactory.slice(0, 18) + "..."} readOnly />
            </div>
            <Button size="sm" variant="default" loading={namespaceMutation.isPending} onClick={() => namespaceMutation.mutate()}>
              Save Namespace
            </Button>
          </div>

          <div className="dm-form-two">
            <div className="dm-field">
              <span className="dm-field__label">Auto-Approve Cap ($)</span>
              <Input value={autoApproveInput} onChange={(e) => setAutoApproveInput(e.target.value)} data-testid="ens-auto-approve-input" />
            </div>
            <div className="dm-field">
              <span className="dm-field__label">Hard Max Notional ($)</span>
              <Input value={maxNotionalInput} onChange={(e) => setMaxNotionalInput(e.target.value)} />
            </div>
            <div className="dm-field">
              <span className="dm-field__label">Max Slippage (bps)</span>
              <Input value={maxSlippageInput} onChange={(e) => setMaxSlippageInput(e.target.value)} data-testid="ens-max-slippage-input" />
            </div>
            <div className="dm-field">
              <span className="dm-field__label">Max Daily Drawdown (%)</span>
              <Input value={maxDrawdownInput} onChange={(e) => setMaxDrawdownInput(e.target.value)} />
            </div>
          </div>

          <div className="dm-controls-row dm-ens-row">
            <div className="dm-field">
              <span className="dm-field__label">Spawn Bot Subname</span>
              <Input aria-label="Spawn label" value={spawnLabel} onChange={(e) => setSpawnLabel(e.target.value)} data-testid="ens-spawn-label" />
            </div>
            <div className="dm-field">
              <span className="dm-field__label">Agent Role</span>
              <Input aria-label="Spawn role" value={spawnRole} onChange={(e) => setSpawnRole(e.target.value)} />
            </div>
            <Button size="sm" variant="default" loading={spawnMutation.isPending} data-testid="ens-spawn-btn" onClick={() => spawnMutation.mutate()}>
              Spawn Subname
            </Button>
            <Button size="sm" variant="ghost" loading={pruneMutation.isPending} data-testid="ens-prune-btn" onClick={() => pruneMutation.mutate("weakest")}>
              Prune Weakest
            </Button>
          </div>

          <div className="dm-actions">
            <Button size="sm" variant="primary" loading={policyMutation.isPending} data-testid="ens-save-btn" onClick={() => policyMutation.mutate()}>
              Save ENS Policy
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon="bolt"
              loading={evolveMutation.isPending}
              data-testid="ens-evolve-btn"
              onClick={() => evolveMutation.mutate()}
            >
              Run Closed Loop
            </Button>
            <Button size="sm" variant="default" loading={pruneMutation.isPending} onClick={() => pruneMutation.mutate("weakest")}>
              Prune Weakest
            </Button>
            <Button size="sm" variant="ghost" loading={pruneMutation.isPending} onClick={() => pruneMutation.mutate("specific")}>
              Prune {activePolicy.ensName}
            </Button>
          </div>

          {lastLoopTrace && (
            <div data-testid="ens-evolve-trace">
              <FactStrip
                facts={[
                  { key: "ens", icon: "key", label: "ENSv2 EAC", value: `${lastLoopTrace.actorEns} verified` },
                  { key: "hook", icon: "bolt", label: "Uniswap v4 Hook", value: "1 executed · 1 staged" },
                  {
                    key: "hedera",
                    icon: "coin",
                    label: "Hedera Treasury",
                    value: `+$${lastLoopTrace.hederaNetDeltaUsd.toFixed(2)} (${lastLoopTrace.hederaRunwayHours}h)`,
                  },
                  {
                    key: "evolved",
                    icon: "agent",
                    label: "Fleet Evolved",
                    value: `pruned ${lastLoopTrace.prunedEns ?? "none"} -> ${lastLoopTrace.regrownEns}`,
                  },
                ]}
              />
            </div>
          )}
        </>
      )}

      {subTab === "eac" && (
        <>
          <FactStrip
            facts={[
              { key: "bot", icon: "agent", label: "Subname", value: activePolicy.ensName },
              { key: "bmp", icon: "key", label: "EAC Bitmap", value: activePolicy.eac.roleBitmapHex },
              { key: "adm", icon: "shield", label: "Admin Roles", value: `${activePolicy.eac.adminRoles.length}` },
              { key: "del", icon: "check", label: "Delegated By", value: activePolicy.eac.delegatedBy ?? "Owner" },
            ]}
          />

          <div className="dm-actions" data-testid="ens-eac-pills">
            {ENS_EAC_ROLES.map((role) => (
              <CheckboxPill
                key={role}
                id={`eac-${role}`}
                checked={rolesDraft.includes(role)}
                onCheckedChange={(on) =>
                  setRolesDraft((prev) => (on ? [...new Set([...prev, role])] : prev.filter((x) => x !== role)))
                }
              >
                {role}
              </CheckboxPill>
            ))}
          </div>

          <div className="dm-controls-row dm-ens-row">
            <div className="dm-field">
              <span className="dm-field__label">Delegate From (Admin Bot)</span>
              <Select
                aria-label="Delegate from agent"
                value={delegateFrom}
                onValueChange={setDelegateFrom}
                options={list.map((p) => ({ value: p.ensName, label: `${p.ensName} (${p.eac.adminRoles.length} admin)` }))}
              />
            </div>
            <div className="dm-field">
              <span className="dm-field__label">Role To Grant {activePolicy.ensName}</span>
              <Select
                aria-label="Role to delegate"
                value={delegateRole}
                onValueChange={(v) => setDelegateRole(v as EnsEacRole)}
                options={ENS_EAC_ROLES.map((r) => ({ value: r, label: r }))}
              />
            </div>
            <Button size="sm" variant="default" loading={eacDelegateMutation.isPending} data-testid="ens-delegate-btn" onClick={() => eacDelegateMutation.mutate()}>
              Delegate Role
            </Button>
            <Button size="sm" variant="primary" loading={eacSaveMutation.isPending} data-testid="ens-eac-save-btn" onClick={() => eacSaveMutation.mutate()}>
              Save EAC Roles
            </Button>
          </div>

          <pre className="dm-mono-box" data-testid="ens-eac-calldata">
            {[
              `namehash: ${activePolicy.namehash}`,
              `wallet:   ${activePolicy.walletAddress}`,
              `bitmap:   ${activePolicy.eac.roleBitmapHex}`,
              `calldata: ${activePolicy.eac.lastCalldata}`,
            ].join("\n")}
          </pre>
        </>
      )}

      {subTab === "ensip" && (
        <>
          <pre className="dm-mono-box" data-testid="ens-records-preview">
            {[
              `# ENSIP-25 · Registry Verification`,
              `${activePolicy.ensip25.textKey} = "${activePolicy.ensip25.value}"`,
              `ERC-8004 ID: ${activePolicy.agentId}`,
              ``,
              `# ENSIP-31 · Payment Preferences (ERC-7930)`,
              `payment-preference = ${activePolicy.ensip31.encodedHex}`,
              `Order: ${activePolicy.ensip31.preferences.map((p) => `${p.assetSymbol} (${p.chainName})`).join(" -> ")}`,
            ].join("\n")}
          </pre>

          <div className="dm-form-two">
            <div className="dm-field">
              <span className="dm-field__label">ENSIP-26 agent-context</span>
              <Input value={contextDraft} onChange={(e) => setContextDraft(e.target.value)} />
            </div>
            <div className="dm-field">
              <span className="dm-field__label">ENSIP-26 agent-endpoint[mcp]</span>
              <Input value={mcpDraft} onChange={(e) => setMcpDraft(e.target.value)} />
            </div>
            <div className="dm-field">
              <span className="dm-field__label">ENSIP-26 agent-endpoint[a2a]</span>
              <Input value={a2aDraft} onChange={(e) => setA2aDraft(e.target.value)} />
            </div>
            <div className="dm-actions" style={{ alignSelf: "end" }}>
              <a className="ac-link" href={activePolicy.ensip26.a2aEndpoint} target="_blank" rel="noreferrer">
                Open A2A Card
              </a>
              <a className="ac-link" href={activePolicy.ensip26.mcpEndpoint} target="_blank" rel="noreferrer">
                Open MCP Manifest
              </a>
              <Button size="sm" variant="primary" loading={recordsMutation.isPending} onClick={() => recordsMutation.mutate()}>
                Save ENSIP Records
              </Button>
            </div>
          </div>

          <List>
            {activePolicy.ensip28.ownedAccounts.map((acc) => (
              <ListRow
                key={`${acc.address}-${acc.chainId}`}
                lead={<Icon name="check" size={16} />}
                title={`ENSIP-28 Owned Account · ${acc.address}`}
                meta={`eip155:${acc.chainId} · Sig ${acc.signature.slice(0, 22)}...`}
                trailing={<CountChip>{acc.verified ? "EIP-191 verified" : "unverified"}</CountChip>}
              />
            ))}
          </List>
        </>
      )}

      {subTab === "resolver" && (
        <>
          <div className="dm-controls-row dm-ens-row">
            <div className="dm-field">
              <span className="dm-field__label">Live ENS Name</span>
              <Input aria-label="Live ENS name" value={resolveName} onChange={(e) => setResolveName(e.target.value)} data-testid="ens-resolve-input" />
            </div>
            <div className="dm-field">
              <span className="dm-field__label">RPC Chain</span>
              <Select
                aria-label="Resolver chain"
                value={resolveNetwork}
                onValueChange={(v) => setResolveNetwork(v as "sepolia" | "mainnet")}
                options={[
                  { value: "mainnet", label: "Ethereum Mainnet" },
                  { value: "sepolia", label: "Ethereum Sepolia" },
                ]}
              />
            </div>
            <Button size="sm" variant="primary" loading={resolveMutation.isPending} data-testid="ens-resolve-btn" onClick={() => resolveMutation.mutate()}>
              Resolve Onchain
            </Button>
            <Button size="sm" variant="default" loading={syncMutation.isPending} onClick={() => syncMutation.mutate()}>
              Sync Into {activePolicy.handle}
            </Button>
            <Button
              size="sm"
              variant="default"
              icon="key"
              loading={walletBroadcastMutation.isPending}
              data-testid="ens-wallet-broadcast-btn"
              onClick={() => walletBroadcastMutation.mutate()}
            >
              Broadcast via Wallet
            </Button>
          </div>

          {walletTxUrl && (
            <div className="dm-actions">
              <a className="ac-link" href={walletTxUrl} target="_blank" rel="noreferrer">
                View Onchain Transaction on Etherscan
              </a>
            </div>
          )}

          <pre className="dm-mono-box" data-testid="ens-live-resolution">
            {resolution
              ? JSON.stringify(resolution, null, 2)
              : "Query any real Sepolia or Mainnet .eth name via ENS UniversalResolver (0xeeeEEB...EeEe) and import its text records."}
          </pre>
        </>
      )}

      {notice && (
        <div data-testid="ens-panel-alert">
          <Alert tone={notice.tone}>{notice.text}</Alert>
        </div>
      )}

      <CardFooter>
        Subregistry <code>{namespace.userRegistryImpl}</code> · Active EAC & ENSIP updates take effect immediately on swaps & x402.
      </CardFooter>
    </>
  );
}
