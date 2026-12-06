import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

export interface OfflineAuditChainEntry {
  seq: number;
  receiptId: string;
  actorId: string;
  actorKind: "person" | "agent" | "machine";
  actorPublicKeyHex: string;
  actionType: string;
  epicRef: string;
  targetRef: string;
  summary: string;
  payloadHash: string;
  prevHash: string;
  receiptHash: string;
  signatureHex: string;
  createdAt: string;
}

export interface OfflineEvidencePack {
  format: string;
  verifiabilityPlugin: string;
  orgId: string;
  sessionId: string;
  taskOutcome: string;
  outcomeReason: string | null;
  passSummary: {
    policyPlugin: string;
    allowedTools: string[];
    allowedCommands: string[];
    allowedPaths: string[];
    networkAllowlist: string[];
    allowedSecrets: string[];
    budgetLimitUsd: number;
    expiresAt: string;
  };
  warrantsUsed: Array<{
    id: string;
    actionKey: string;
    scope: "action" | "session" | "always";
    decidedBy: string | null;
    decidedAt: string | null;
  }>;
  auditTrail: OfflineAuditChainEntry[];
  secretsIncluded: boolean;
  operatorReadablePlaintext: boolean;
  orgPublicKeyHex: string;
  orgKeyFingerprint: string;
  receiptCount: number;
  packPayloadHash: string;
  signatureHex: string;
  exportedAt: string;
}

const SECRET_TOKEN_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{6,}\b/i,
  /\bghp_[A-Za-z0-9_]{6,}\b/i,
  /\bgithub_pat_[A-Za-z0-9_]{6,}\b/i,
  /\blin_api_[A-Za-z0-9_]{6,}\b/i,
  /\bxoxb-[A-Za-z0-9_-]{6,}\b/i,
  /\bzrk_[A-Za-z0-9_-]{6,}\b/i,
  /\bAKIA[0-9A-Z]{12,}\b/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}\b/i,
];

function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  const entries = sortedKeys.map((key) => `${JSON.stringify(key)}:${canonicalizeJson(record[key])}`);
  return `{${entries.join(",")}}`;
}

function hashCanonical(payload: unknown): string {
  return bytesToHex(sha256(utf8ToBytes(canonicalizeJson(payload))));
}

function verifyCanonicalMldsa65(publicKeyHex: string, payload: unknown, signatureHex: string): boolean {
  try {
    const msgBytes = utf8ToBytes(canonicalizeJson(payload));
    return ml_dsa65.verify(hexToBytes(signatureHex), msgBytes, hexToBytes(publicKeyHex));
  } catch {
    return false;
  }
}

function containsRawSecret(raw: string): boolean {
  return SECRET_TOKEN_PATTERNS.some((pattern) => pattern.test(raw));
}

/**
 * Pure client-side offline verifier (STAFF-4.3 & STAFF-4.6): checks zero-secret invariants,
 * published org ML-DSA-65 public key, full genesis-to-head hash-chained audit trail, canonical
 * SHA-256 pack digest, and detached ML-DSA-65 organization signature with zero server calls.
 */
export function verifyEvidencePackOffline(
  pack: OfflineEvidencePack,
  expectedOrgPublicKeyHex?: string,
): { valid: boolean; reason: string } {
  if (pack.secretsIncluded || pack.operatorReadablePlaintext) {
    return {
      valid: false,
      reason: "Evidence pack rejected because secretsIncluded or operatorReadablePlaintext is true.",
    };
  }
  if (containsRawSecret(JSON.stringify(pack))) {
    return {
      valid: false,
      reason: "Evidence pack rejected because a raw secret token was detected in payload.",
    };
  }
  if (expectedOrgPublicKeyHex && pack.orgPublicKeyHex !== expectedOrgPublicKeyHex) {
    return {
      valid: false,
      reason: "Evidence pack rejected because orgPublicKeyHex does not match the organization's published public key.",
    };
  }
  if (!Array.isArray(pack.auditTrail) || pack.auditTrail.length === 0 || pack.auditTrail.length !== pack.receiptCount) {
    return {
      valid: false,
      reason: "Audit log tampered: audit trail entries were removed or receipt count does not match.",
    };
  }

  let expectedPrev = "GENESIS_ERGO_ZEN_V1";
  let prevSeq = 0;
  for (const entry of pack.auditTrail) {
    if (entry.seq <= prevSeq || entry.prevHash !== expectedPrev) {
      return {
        valid: false,
        reason: `Audit log tampered: hash chain broken at receipt #${entry.seq} (${entry.receiptId}).`,
      };
    }
    const envelope = {
      v: 1,
      alg: "ML-DSA-65",
      orgId: pack.orgId,
      actorId: entry.actorId,
      actorKind: entry.actorKind,
      actionType: entry.actionType,
      epicRef: entry.epicRef,
      targetRef: entry.targetRef,
      payloadHash: entry.payloadHash,
      prevHash: entry.prevHash,
      createdAt: entry.createdAt,
    };
    if (!verifyCanonicalMldsa65(entry.actorPublicKeyHex, envelope, entry.signatureHex)) {
      return {
        valid: false,
        reason: `Audit log tampered: invalid actor signature at receipt #${entry.seq} (${entry.receiptId}).`,
      };
    }
    const recomputedReceiptHash = hashCanonical({ envelope, signatureHex: entry.signatureHex });
    if (recomputedReceiptHash !== entry.receiptHash) {
      return {
        valid: false,
        reason: `Audit log tampered: receipt hash mismatch at receipt #${entry.seq}.`,
      };
    }
    expectedPrev = entry.receiptHash;
    prevSeq = entry.seq;
  }

  const expectedPackHash = hashCanonical({
    format: pack.format,
    verifiabilityPlugin: pack.verifiabilityPlugin,
    orgId: pack.orgId,
    sessionId: pack.sessionId,
    taskOutcome: pack.taskOutcome,
    outcomeReason: pack.outcomeReason ?? null,
    passSummary: pack.passSummary,
    warrantsUsed: pack.warrantsUsed,
    secretsIncluded: false,
    operatorReadablePlaintext: false,
    receiptHashes: pack.auditTrail.map((r) => r.receiptHash),
    exportedAt: pack.exportedAt,
  });
  if (expectedPackHash !== pack.packPayloadHash) {
    return {
      valid: false,
      reason: "Evidence pack tampered: canonical pack digest does not match signed packPayloadHash.",
    };
  }

  const ok = verifyCanonicalMldsa65(
    pack.orgPublicKeyHex,
    {
      orgId: pack.orgId,
      sessionId: pack.sessionId,
      taskOutcome: pack.taskOutcome,
      packPayloadHash: pack.packPayloadHash,
    },
    pack.signatureHex,
  );

  return ok
    ? {
        valid: true,
        reason: `Verified offline in browser: ML-DSA-65 signature and ${pack.receiptCount}-entry hash chain match org key ${pack.orgKeyFingerprint} (zero server calls, zero secrets).`,
      }
    : {
        valid: false,
        reason: "Signature mismatch: evidence pack was modified after organization signing.",
      };
}

export function downloadEvidencePackJson(pack: OfflineEvidencePack): void {
  const blob = new Blob([`${JSON.stringify(pack, null, 2)}\n`], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${pack.sessionId}.evidence-pack.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
