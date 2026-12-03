#!/usr/bin/env node
import { createPublicClient, createWalletClient, encodeFunctionData, http, namehash, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainnet, sepolia } from "viem/chains";
import { normalize } from "viem/ens";

const ENS_UNIVERSAL_RESOLVER = "0xeeeEEBeE14D718C2B47D9923Deab1335E144EeEe";
const ENSV2_SEPOLIA_VERIFIABLE_FACTORY = "0xda70306c98e97ece36f997a21368e53298572991";
const ENSV2_SEPOLIA_USER_REGISTRY_IMPL = "0x9bd8a88719068d09ecee662f36c0e3856708366a";

const EAC_ABI = parseAbi([
  "function grantRoles(uint256 resource, address account, uint256 roleBitmap)",
]);

const RESOLVER_SET_TEXT_ABI = parseAbi([
  "function setText(bytes32 node, string key, string value)",
]);

function parseArgs(argv) {
  const out = { parent: "dopa.eth", network: "sepolia", dryRun: true, resolver: ENS_UNIVERSAL_RESOLVER, target: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--parent" && argv[i + 1]) out.parent = argv[++i];
    else if (a === "--network" && argv[i + 1]) out.network = argv[++i] === "mainnet" ? "mainnet" : "sepolia";
    else if (a === "--resolver" && argv[i + 1]) out.resolver = argv[++i];
    else if (a === "--target" && argv[i + 1]) out.target = argv[++i];
    else if (a === "--broadcast") out.dryRun = false;
    else if (a === "--dry-run") out.dryRun = true;
  }
  return out;
}

const DEFAULT_FLEET = [
  { label: "ada", role: "Execution & Swap Engineer", bitmap: 0x000000000000000cn, autoUsd: 500, maxUsd: 5000 },
  { label: "theo", role: "Slippage & Hook Verifier", bitmap: 0x0000000400000006n, autoUsd: 250, maxUsd: 2500 },
  { label: "lia", role: "Risk Officer & Liquidity Desk", bitmap: 0x0000003d0000003dn, autoUsd: 1000, maxUsd: 10000 },
  { label: "astra", role: "x402 Orderflow & Treasury", bitmap: 0x0000001000000030n, autoUsd: 300, maxUsd: 3500 },
];

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const chain = args.network === "mainnet" ? mainnet : sepolia;
  const rpcUrl =
    process.env.ENS_RPC_URL?.trim() ||
    (args.network === "mainnet"
      ? "https://ethereum-rpc.publicnode.com"
      : "https://ethereum-sepolia-rpc.publicnode.com");

  const parent = normalize(args.parent);
  const client = createPublicClient({ chain, transport: http(rpcUrl, { timeout: 10_000 }) });

  let resolverAddress = args.resolver;
  let ownerAddress = "0x0000000000000000000000000000000000000000";
  try {
    const [resolvedAddr, resolvedRes] = await Promise.allSettled([
      client.getEnsAddress({ name: parent }),
      client.getEnsResolver({ name: parent }),
    ]);
    if (resolvedAddr.status === "fulfilled" && resolvedAddr.value) ownerAddress = resolvedAddr.value;
    if (resolvedRes.status === "fulfilled" && resolvedRes.value) resolverAddress = resolvedRes.value;
  } catch {
    // Allow dry-run plan output even when offline.
  }

  const targetAccount = args.target || ownerAddress;
  const plan = DEFAULT_FLEET.map((bot) => {
    const subname = `${bot.label}.${parent}`;
    const node = namehash(subname);
    const grantCalldata = encodeFunctionData({
      abi: EAC_ABI,
      functionName: "grantRoles",
      args: [BigInt(node), targetAccount, bot.bitmap],
    });
    const textCalls = [
      ["agent-context", `${subname} · ${bot.role}`],
      ["com.dopa.policy.autoApproveUsd", String(bot.autoUsd)],
      ["com.dopa.policy.maxNotionalUsd", String(bot.maxUsd)],
    ].map(([key, value]) => ({
      key,
      value,
      calldata: encodeFunctionData({
        abi: RESOLVER_SET_TEXT_ABI,
        functionName: "setText",
        args: [node, key, value],
      }),
    }));
    return { subname, node, grantCalldata, textCalls };
  });

  if (args.dryRun) {
    console.log(
      JSON.stringify(
        {
          mode: "dry-run",
          network: args.network,
          chainId: chain.id,
          parent,
          parentNamehash: namehash(parent),
          universalResolver: ENS_UNIVERSAL_RESOLVER,
          verifiableFactory: ENSV2_SEPOLIA_VERIFIABLE_FACTORY,
          userRegistryImpl: ENSV2_SEPOLIA_USER_REGISTRY_IMPL,
          resolvedResolver: resolverAddress,
          resolvedOwnerAddress: ownerAddress,
          subnames: plan,
        },
        null,
        2,
      ),
    );
    return;
  }

  const pk = process.env.ENS_PRIVATE_KEY?.trim();
  if (!pk) {
    throw new Error("ENS_PRIVATE_KEY is required when passing --broadcast");
  }
  const account = privateKeyToAccount(pk.startsWith("0x") ? pk : `0x${pk}`);
  const wallet = createWalletClient({ account, chain, transport: http(rpcUrl) });
  const txHashes = [];
  for (const bot of plan) {
    for (const tc of bot.textCalls) {
      const hash = await wallet.sendTransaction({ to: resolverAddress, data: tc.calldata });
      txHashes.push({ subname: bot.subname, key: tc.key, hash });
    }
  }
  console.log(JSON.stringify({ mode: "broadcast", network: args.network, signer: account.address, txHashes }, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
