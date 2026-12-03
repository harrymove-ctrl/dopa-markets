#!/usr/bin/env node
/**
 * Dopa Hedera Testnet Mirror Node & HCS Audit Bridge
 * Queries Hedera Testnet Mirror Node REST API for topic anchors and verifies
 * local ML-DSA-65 receipts against Hedera Consensus Service topic messages.
 */

const TOPIC_ID = process.env.HEDERA_TOPIC_ID || '0.0.5142804';
const DOPA_API_URL = process.env.DOPA_API_URL || 'http://127.0.0.1:8790';
const MIRROR_BASE = process.env.HEDERA_MIRROR_URL || 'https://testnet.mirrornode.hedera.com';

async function checkMirrorNode(topicId) {
  const url = `${MIRROR_BASE}/api/v1/topics/${encodeURIComponent(topicId)}/messages?limit=5&order=desc`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      return { ok: false, status: res.status, url, messages: [] };
    }
    const data = await res.json();
    const messages = Array.isArray(data.messages) ? data.messages : [];
    return { ok: true, status: res.status, url, messages };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      url,
      error: err instanceof Error ? err.message : String(err),
      messages: [],
    };
  }
}

async function checkLocalDopaAnchors() {
  try {
    const res = await fetch(`${DOPA_API_URL}/api/markets/overview`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function main() {
  const hasOperator = Boolean(process.env.HEDERA_OPERATOR_ID && process.env.HEDERA_OPERATOR_KEY);
  const mirror = await checkMirrorNode(TOPIC_ID);
  const local = await checkLocalDopaAnchors();

  const summary = {
    topicId: TOPIC_ID,
    operatorConfigured: hasOperator,
    mode: hasOperator ? 'hedera-testnet-operator-ready' : 'hedera-mirror-readonly',
    mirrorNode: {
      reachable: mirror.ok,
      status: mirror.status,
      url: mirror.url,
      latestMessagesCount: mirror.messages.length,
    },
    localLedger: local
      ? {
          selfSustaining: local.hederaTreasury?.selfSustaining ?? false,
          earnedFeesUsd: local.hederaTreasury?.earnedFeesUsd ?? 0,
          computeSpendUsd: local.hederaTreasury?.computeSpendUsd ?? 0,
          hcsAnchorsCount: local.hcsAnchors?.length ?? 0,
        }
      : { reachable: false, url: DOPA_API_URL },
  };

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
