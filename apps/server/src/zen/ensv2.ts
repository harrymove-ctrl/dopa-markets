import {
  type Address,
  createPublicClient,
  encodeFunctionData,
  type Hex,
  http,
  namehash,
  parseAbi,
  verifyMessage,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainnet, sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { sha256Hex } from "./crypto";

export const ENS_UNIVERSAL_RESOLVER = "0xeeeEEBeE14D718C2B47D9923Deab1335E144EeEe" as const;
export const ENSV2_SEPOLIA_VERIFIABLE_FACTORY = "0xda70306c98e97ece36f997a21368e53298572991" as const;
export const ENSV2_SEPOLIA_USER_REGISTRY_IMPL = "0x9bd8a88719068d09ecee662f36c0e3856708366a" as const;
export const ERC8004_REGISTRY_SEPOLIA = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" as const;

export const ENS_EAC_ROLES = [
  "ROLE_REGISTRAR",
  "ROLE_SET_RESOLVER",
  "ROLE_SET_TEXT",
  "ROLE_EXECUTE_SWAP",
  "ROLE_PAY_X402",
  "ROLE_TREASURY_SPEND",
] as const;

export type EnsEacRole = (typeof ENS_EAC_ROLES)[number];

const EAC_ROLE_BITS: Record<EnsEacRole, number> = {
  ROLE_REGISTRAR: 0,
  ROLE_SET_RESOLVER: 1,
  ROLE_SET_TEXT: 2,
  ROLE_EXECUTE_SWAP: 3,
  ROLE_PAY_X402: 4,
  ROLE_TREASURY_SPEND: 5,
};

const EAC_ABI = parseAbi([
  "function grantRoles(uint256 resource, address account, uint256 roleBitmap)",
  "function revokeRoles(uint256 resource, address account, uint256 roleBitmap)",
]);

export function computeNamehash(ensName: string): Hex {
  try {
    return namehash(normalize(ensName));
  } catch {
    return namehash(ensName);
  }
}

export function encodeEacBitmap(roles: readonly EnsEacRole[], adminRoles: readonly EnsEacRole[] = []): Hex {
  let mask = 0n;
  for (const r of roles) {
    mask |= 1n << BigInt(EAC_ROLE_BITS[r]);
  }
  for (const r of adminRoles) {
    mask |= 1n << BigInt(EAC_ROLE_BITS[r] + 32);
  }
  return `0x${mask.toString(16).padStart(16, "0")}`;
}

export function decodeEacBitmap(bitmapHex: string): { roles: EnsEacRole[]; adminRoles: EnsEacRole[] } {
  let mask = 0n;
  try {
    mask = BigInt(bitmapHex);
  } catch {
    return { roles: [], adminRoles: [] };
  }
  const roles: EnsEacRole[] = [];
  const adminRoles: EnsEacRole[] = [];
  for (const r of ENS_EAC_ROLES) {
    const bit = BigInt(EAC_ROLE_BITS[r]);
    if ((mask & (1n << bit)) !== 0n) roles.push(r);
    if ((mask & (1n << (bit + 32n))) !== 0n) adminRoles.push(r);
  }
  return { roles, adminRoles };
}

export function hasEacRole(bitmapHex: string, role: EnsEacRole): boolean {
  try {
    const mask = BigInt(bitmapHex);
    return (mask & (1n << BigInt(EAC_ROLE_BITS[role]))) !== 0n;
  } catch {
    return false;
  }
}

export function canDelegateEacRole(bitmapHex: string, role: EnsEacRole): boolean {
  try {
    const mask = BigInt(bitmapHex);
    return (mask & (1n << BigInt(EAC_ROLE_BITS[role] + 32))) !== 0n;
  } catch {
    return false;
  }
}

export function buildGrantRolesCalldata(resourceHex: string, account: Address, bitmapHex: string): Hex {
  return encodeFunctionData({
    abi: EAC_ABI,
    functionName: "grantRoles",
    args: [BigInt(resourceHex), account, BigInt(bitmapHex)],
  });
}

export function buildRevokeRolesCalldata(resourceHex: string, account: Address, bitmapHex: string): Hex {
  return encodeFunctionData({
    abi: EAC_ABI,
    functionName: "revokeRoles",
    args: [BigInt(resourceHex), account, BigInt(bitmapHex)],
  });
}

/** Encodes a minimal ERC-7930 interoperable address (v1, EVM CAIP-2 eip155:<chainId>, 20-byte address). */
export function encodeErc7930Address(chainId: number, evmAddress?: string): Hex {
  let ref = chainId.toString(16);
  if (ref.length % 2 !== 0) ref = `0${ref}`;
  const chainRefLen = (ref.length / 2).toString(16).padStart(2, "0");
  const cleanAddr = evmAddress ? evmAddress.toLowerCase().replace(/^0x/, "") : "";
  const addrLen = (cleanAddr.length / 2).toString(16).padStart(2, "0");
  return `0x00010000${chainRefLen}${ref}${addrLen}${cleanAddr}`;
}

export interface Ensip25Record {
  registryAddress: Address;
  chainId: number;
  numericId: number;
  erc7930Registry: Hex;
  textKey: string;
  value: "1";
}

export function buildEnsip25Record(chainId: number, registryAddress: Address, agentNumericId: number): Ensip25Record {
  const erc7930Registry = encodeErc7930Address(chainId, registryAddress);
  return {
    registryAddress,
    chainId,
    numericId: agentNumericId,
    erc7930Registry,
    textKey: `agent-registration[${erc7930Registry}][${agentNumericId}]`,
    value: "1",
  };
}

export interface Ensip26Records {
  agentContext: string;
  mcpEndpoint: string;
  a2aEndpoint: string;
}

export function buildEnsip26Records(input: {
  ensName: string;
  role: string;
  autoApproveUsd: number;
  maxNotionalUsd: number;
  publicBaseUrl?: string;
}): Ensip26Records {
  const base = (input.publicBaseUrl || process.env.PUBLIC_URL || "http://127.0.0.1:8790").replace(/\/+$/, "");
  const encoded = encodeURIComponent(input.ensName);
  return {
    agentContext: `${input.ensName} · ${input.role}. Autonomous cap $${input.autoApproveUsd} USD; hard notional $${input.maxNotionalUsd} USD via DopaRiskGuardHook.`,
    mcpEndpoint: `${base}/api/markets/ens/agent/${encoded}/mcp`,
    a2aEndpoint: `${base}/api/markets/ens/agent/${encoded}/a2a`,
  };
}

export interface Ensip28OwnedAccount {
  address: Address;
  chainId: number;
  consentMessage: string;
  signature: Hex;
  verified: boolean;
  signedAt: string;
}

export function deriveBotAccount(seed: string) {
  const privKey = `0x${sha256Hex(`dopa-ensv2-bot:${seed}`)}` as Hex;
  return privateKeyToAccount(privKey);
}

export function ownedAccountConsentMessage(ensName: string, address: string, chainId: number): string {
  return `ENSIP-28 Owned Account Consent\nENS Name: ${ensName}\nAccount: ${address.toLowerCase()}\nChain: eip155:${chainId}`;
}

export async function signOwnedAccountConsent(input: {
  ensName: string;
  chainId: number;
  seed: string;
}): Promise<Ensip28OwnedAccount> {
  const account = deriveBotAccount(input.seed);
  const consentMessage = ownedAccountConsentMessage(input.ensName, account.address, input.chainId);
  const signature = await account.signMessage({ message: consentMessage });
  return {
    address: account.address,
    chainId: input.chainId,
    consentMessage,
    signature,
    verified: true,
    signedAt: new Date().toISOString(),
  };
}

export async function verifyOwnedAccountConsent(input: {
  ensName: string;
  address: string;
  chainId: number;
  signature: Hex;
}): Promise<{ valid: boolean; consentMessage: string }> {
  const consentMessage = ownedAccountConsentMessage(input.ensName, input.address, input.chainId);
  try {
    const valid = await verifyMessage({
      address: input.address as Address,
      message: consentMessage,
      signature: input.signature,
    });
    return { valid, consentMessage };
  } catch {
    return { valid: false, consentMessage };
  }
}

export interface Ensip31PaymentPreference {
  chainId: number;
  chainName: string;
  assetSymbol: string;
  tokenAddress?: string;
}

export interface Ensip31Bundle {
  preferences: Ensip31PaymentPreference[];
  encodedHex: Hex;
  textKey: "payment-preference";
}

export function encodeEnsip31PaymentPreferences(preferences: readonly Ensip31PaymentPreference[]): Ensip31Bundle {
  const chunks = preferences.map((p) => {
    const payload = encodeErc7930Address(p.chainId, p.tokenAddress).slice(2);
    const byteLen = (payload.length / 2).toString(16).padStart(2, "0");
    return `${byteLen}${payload}`;
  });
  return {
    preferences: [...preferences],
    encodedHex: `0x${chunks.join("")}`,
    textKey: "payment-preference",
  };
}

export interface LiveEnsResolution {
  ensName: string;
  normalized: string;
  network: "sepolia" | "mainnet";
  rpcUrl: string;
  namehash: Hex;
  universalResolver: string;
  blockNumber: string | null;
  resolvedAddress: string | null;
  resolverAddress: string | null;
  records: Record<string, string | null>;
  resolved: boolean;
  error?: string;
  checkedAt: string;
}

const LIVE_TEXT_KEYS = [
  "description",
  "avatar",
  "agent-context",
  "agent-endpoint[mcp]",
  "agent-endpoint[a2a]",
  "payment-preference",
  "com.dopa.policy.autoApproveUsd",
  "com.dopa.policy.maxNotionalUsd",
  "com.dopa.policy.maxSlippageBps",
  "com.dopa.policy.maxDailyDrawdownPct",
] as const;

const RPC_FALLBACKS: Record<"sepolia" | "mainnet", string[]> = {
  mainnet: [
    process.env.ENS_RPC_URL_MAINNET?.trim() || "https://ethereum-rpc.publicnode.com",
    "https://eth.llamarpc.com",
  ],
  sepolia: [
    process.env.ENS_RPC_URL_SEPOLIA?.trim() || "https://ethereum-sepolia-rpc.publicnode.com",
    "https://sepolia.drpc.org",
  ],
};

export async function resolveLiveEnsName(
  ensName: string,
  network: "sepolia" | "mainnet" = "sepolia",
  opts?: {
    rpcUrl?: string;
    mock?: Partial<LiveEnsResolution>;
  },
): Promise<LiveEnsResolution> {
  const checkedAt = new Date().toISOString();
  let normalized = ensName.trim().toLowerCase();
  try {
    normalized = normalize(ensName.trim());
  } catch {
    // Keep trimmed lowercase if non-UTS46 chars are supplied; validation happens on RPC call.
  }
  const hash = computeNamehash(normalized);

  if (opts?.mock) {
    return {
      ensName,
      normalized,
      network,
      rpcUrl: opts.mock.rpcUrl ?? "mock://ens",
      namehash: hash,
      universalResolver: ENS_UNIVERSAL_RESOLVER,
      blockNumber: opts.mock.blockNumber ?? "7400001",
      resolvedAddress: opts.mock.resolvedAddress ?? null,
      resolverAddress: opts.mock.resolverAddress ?? null,
      records: opts.mock.records ?? {},
      resolved: opts.mock.resolved ?? Boolean(opts.mock.resolvedAddress || opts.mock.resolverAddress),
      checkedAt,
    };
  }

  const urls = opts?.rpcUrl ? [opts.rpcUrl] : RPC_FALLBACKS[network];
  let lastError = "RPC unavailable";

  for (const rpcUrl of urls) {
    try {
      const client = createPublicClient({
        chain: network === "mainnet" ? mainnet : sepolia,
        transport: http(rpcUrl, { timeout: 8000 }),
      });
      const [blockRes, addrRes, resolverRes, ...textResults] = await Promise.allSettled([
        client.getBlockNumber(),
        client.getEnsAddress({ name: normalized }),
        client.getEnsResolver({ name: normalized }),
        ...LIVE_TEXT_KEYS.map((key) => client.getEnsText({ name: normalized, key })),
      ]);

      const records: Record<string, string | null> = {};
      LIVE_TEXT_KEYS.forEach((key, idx) => {
        const res = textResults[idx];
        records[key] = res && res.status === "fulfilled" ? res.value : null;
      });
      const resolvedAddress = addrRes.status === "fulfilled" ? addrRes.value : null;
      const resolverAddress = resolverRes.status === "fulfilled" ? resolverRes.value : null;
      const blockNumber = blockRes.status === "fulfilled" ? blockRes.value.toString() : null;

      return {
        ensName,
        normalized,
        network,
        rpcUrl,
        namehash: hash,
        universalResolver: ENS_UNIVERSAL_RESOLVER,
        blockNumber,
        resolvedAddress,
        resolverAddress,
        records,
        resolved: Boolean(resolvedAddress || resolverAddress || Object.values(records).some(Boolean)),
        checkedAt,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    ensName,
    normalized,
    network,
    rpcUrl: urls[0] ?? "",
    namehash: hash,
    universalResolver: ENS_UNIVERSAL_RESOLVER,
    blockNumber: null,
    resolvedAddress: null,
    resolverAddress: null,
    records: {},
    resolved: false,
    error: lastError,
    checkedAt,
  };
}
