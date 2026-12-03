use fips204::ml_dsa_65;
use fips204::traits::{KeyGen, SerDes, Signer, Verifier};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use thiserror::Error;

pub const GENESIS_HASH: &str = "GENESIS_DOPA_V1";
pub const DOPA_SIGNING_CONTEXT: &[u8] = b"dopa-v1";
pub const SIGNATURE_ALGORITHM: &str = "ML-DSA-65";

#[derive(Debug, Error)]
pub enum CryptoError {
    #[error("failed to sign payload with ML-DSA-65: {0}")]
    SigningFailed(String),
    #[error("invalid hex encoding: {0}")]
    InvalidHex(#[from] hex::FromHexError),
    #[error("invalid public key length: expected {expected} bytes, got {actual}")]
    InvalidPublicKeyLength { expected: usize, actual: usize },
    #[error("invalid signature length: expected {expected} bytes, got {actual}")]
    InvalidSignatureLength { expected: usize, actual: usize },
    #[error("malformed ML-DSA-65 key or signature: {0}")]
    MalformedArtifact(String),
    #[error("serialization failure: {0}")]
    Serialization(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReceiptEnvelope {
    pub v: u32,
    pub alg: String,
    pub org_id: String,
    pub actor_id: String,
    pub actor_name: String,
    pub actor_kind: String,
    pub action_type: String,
    pub summary: String,
    pub epic_ref: String,
    pub target_ref: String,
    pub payload_hash: String,
    pub prev_hash: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SignedReceipt {
    pub id: String,
    pub sequence: u64,
    pub envelope: ReceiptEnvelope,
    pub receipt_hash: String,
    pub signature_hex: String,
    pub signature_preview: String,
    pub public_key_hex: String,
    pub key_fingerprint: String,
    pub causal_parent_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReceiptFailure {
    pub sequence: u64,
    pub receipt_id: String,
    pub field: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChainVerificationReport {
    pub valid: bool,
    pub algorithm: String,
    pub total_receipts: usize,
    pub verified_receipts: usize,
    pub head_hash: String,
    pub verified_at: String,
    pub failures: Vec<ReceiptFailure>,
}

#[derive(Clone)]
pub struct DeterministicIdentity {
    pub entity_id: String,
    pub display_name: String,
    pub public_key_hex: String,
    pub key_fingerprint: String,
    public_key: ml_dsa_65::PublicKey,
    private_key: ml_dsa_65::PrivateKey,
}

impl DeterministicIdentity {
    pub fn from_label(entity_id: impl Into<String>, display_name: impl Into<String>) -> Self {
        let entity_id = entity_id.into();
        let display_name = display_name.into();
        let mut hasher = Sha256::new();
        hasher.update(b"dopa-identity-seed-v1:");
        hasher.update(entity_id.as_bytes());
        let digest = hasher.finalize();
        let mut seed = [0u8; 32];
        seed.copy_from_slice(&digest);

        let (public_key, private_key) = ml_dsa_65::KG::keygen_from_seed(&seed);
        let pk_bytes = public_key.clone().into_bytes();
        let public_key_hex = hex::encode(pk_bytes);
        let key_fingerprint = format!("fp:{}", &sha256_hex(&pk_bytes)[..16]);

        Self {
            entity_id,
            display_name,
            public_key_hex,
            key_fingerprint,
            public_key,
            private_key,
        }
    }

    pub fn sign_envelope(
        &self,
        id: impl Into<String>,
        sequence: u64,
        envelope: ReceiptEnvelope,
        causal_parent_id: Option<String>,
    ) -> Result<SignedReceipt, CryptoError> {
        let canonical = canonical_envelope_json(&envelope)?;
        let receipt_hash = sha256_hex(canonical.as_bytes());
        let sig_bytes = self
            .private_key
            .try_sign(canonical.as_bytes(), DOPA_SIGNING_CONTEXT)
            .map_err(|e| CryptoError::SigningFailed(e.to_string()))?;
        let signature_hex = hex::encode(sig_bytes);
        let signature_preview = format!(
            "{}..{}",
            &signature_hex[..18],
            &signature_hex[signature_hex.len() - 12..]
        );

        Ok(SignedReceipt {
            id: id.into(),
            sequence,
            envelope,
            receipt_hash,
            signature_hex,
            signature_preview,
            public_key_hex: self.public_key_hex.clone(),
            key_fingerprint: self.key_fingerprint.clone(),
            causal_parent_id,
        })
    }

    pub fn public_key(&self) -> &ml_dsa_65::PublicKey {
        &self.public_key
    }

    pub fn sign_detached_hex(&self, message: &[u8]) -> Result<String, CryptoError> {
        let sig_bytes = self
            .private_key
            .try_sign(message, DOPA_SIGNING_CONTEXT)
            .map_err(|e| CryptoError::SigningFailed(e.to_string()))?;
        Ok(hex::encode(sig_bytes))
    }
}

pub fn verify_detached_hex(
    public_key_hex: &str,
    message: &[u8],
    signature_hex: &str,
) -> Result<(), String> {
    let pk_vec =
        hex::decode(public_key_hex).map_err(|e| format!("publicKeyHex decode failed: {e}"))?;
    let pk_arr: [u8; ml_dsa_65::PK_LEN] = pk_vec.try_into().map_err(|v: Vec<u8>| {
        format!(
            "publicKey length mismatch: expected {}, got {}",
            ml_dsa_65::PK_LEN,
            v.len()
        )
    })?;
    let pk = ml_dsa_65::PublicKey::try_from_bytes(pk_arr)
        .map_err(|e| format!("malformed ML-DSA-65 public key: {e}"))?;

    let sig_vec =
        hex::decode(signature_hex).map_err(|e| format!("signatureHex decode failed: {e}"))?;
    let sig_arr: [u8; ml_dsa_65::SIG_LEN] = sig_vec.try_into().map_err(|v: Vec<u8>| {
        format!(
            "signature length mismatch: expected {}, got {}",
            ml_dsa_65::SIG_LEN,
            v.len()
        )
    })?;

    if !pk.verify(message, &sig_arr, DOPA_SIGNING_CONTEXT) {
        return Err("ML-DSA-65 detached signature verification rejected payload".to_string());
    }
    Ok(())
}

pub fn sha256_hex(input: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input);
    hex::encode(hasher.finalize())
}

pub fn canonicalize_value(value: &serde_json::Value) -> serde_json::Value {
    match value {
        serde_json::Value::Object(map) => {
            let mut sorted = BTreeMap::new();
            for (k, v) in map {
                sorted.insert(k.clone(), canonicalize_value(v));
            }
            let out: serde_json::Map<String, serde_json::Value> = sorted.into_iter().collect();
            serde_json::Value::Object(out)
        }
        serde_json::Value::Array(items) => {
            serde_json::Value::Array(items.iter().map(canonicalize_value).collect())
        }
        other => other.clone(),
    }
}

pub fn canonical_json(value: &serde_json::Value) -> Result<String, CryptoError> {
    let normalized = canonicalize_value(value);
    Ok(serde_json::to_string(&normalized)?)
}

pub fn canonical_sha256(value: &serde_json::Value) -> Result<String, CryptoError> {
    let serialized = canonical_json(value)?;
    Ok(sha256_hex(serialized.as_bytes()))
}

pub fn canonical_envelope_json(envelope: &ReceiptEnvelope) -> Result<String, CryptoError> {
    let val = serde_json::to_value(envelope)?;
    canonical_json(&val)
}

pub fn verify_receipt_signature(receipt: &SignedReceipt) -> Result<(), String> {
    if receipt.envelope.alg != SIGNATURE_ALGORITHM {
        return Err(format!(
            "unsupported signature algorithm: {}",
            receipt.envelope.alg
        ));
    }

    let canonical = canonical_envelope_json(&receipt.envelope)
        .map_err(|e| format!("canonicalization error: {e}"))?;
    let expected_hash = sha256_hex(canonical.as_bytes());
    if expected_hash != receipt.receipt_hash {
        return Err(format!(
            "receiptHash mismatch: expected {expected_hash}, found {}",
            receipt.receipt_hash
        ));
    }

    let pk_vec = hex::decode(&receipt.public_key_hex)
        .map_err(|e| format!("publicKeyHex decode failed: {e}"))?;
    let pk_arr: [u8; ml_dsa_65::PK_LEN] = pk_vec.try_into().map_err(|v: Vec<u8>| {
        format!(
            "publicKey length mismatch: expected {}, got {}",
            ml_dsa_65::PK_LEN,
            v.len()
        )
    })?;
    let pk = ml_dsa_65::PublicKey::try_from_bytes(pk_arr)
        .map_err(|e| format!("malformed ML-DSA-65 public key: {e}"))?;

    let sig_vec = hex::decode(&receipt.signature_hex)
        .map_err(|e| format!("signatureHex decode failed: {e}"))?;
    let sig_arr: [u8; ml_dsa_65::SIG_LEN] = sig_vec.try_into().map_err(|v: Vec<u8>| {
        format!(
            "signature length mismatch: expected {}, got {}",
            ml_dsa_65::SIG_LEN,
            v.len()
        )
    })?;

    if !pk.verify(canonical.as_bytes(), &sig_arr, DOPA_SIGNING_CONTEXT) {
        return Err("ML-DSA-65 signature verification rejected payload".to_string());
    }

    Ok(())
}

pub fn verify_receipt_chain(receipts: &[SignedReceipt], verified_at: impl Into<String>) -> ChainVerificationReport {
    let mut expected_prev = GENESIS_HASH.to_string();
    let mut verified_count = 0usize;
    let mut failures = Vec::new();
    let mut head_hash = GENESIS_HASH.to_string();

    for receipt in receipts {
        let mut row_failed = false;

        if receipt.envelope.prev_hash != expected_prev {
            failures.push(ReceiptFailure {
                sequence: receipt.sequence,
                receipt_id: receipt.id.clone(),
                field: "prevHash".to_string(),
                reason: format!(
                    "chain link broken: expected prevHash {expected_prev}, got {}",
                    receipt.envelope.prev_hash
                ),
            });
            row_failed = true;
        }

        if let Err(err) = verify_receipt_signature(receipt) {
            let field = if err.contains("receiptHash") {
                "receiptHash"
            } else {
                "signatureHex"
            };
            failures.push(ReceiptFailure {
                sequence: receipt.sequence,
                receipt_id: receipt.id.clone(),
                field: field.to_string(),
                reason: err,
            });
            row_failed = true;
        }

        if !row_failed {
            verified_count += 1;
        }
        expected_prev = receipt.receipt_hash.clone();
        head_hash = receipt.receipt_hash.clone();
    }

    ChainVerificationReport {
        valid: failures.is_empty(),
        algorithm: SIGNATURE_ALGORITHM.to_string(),
        total_receipts: receipts.len(),
        verified_receipts: verified_count,
        head_hash,
        verified_at: verified_at.into(),
        failures,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_envelope(prev_hash: &str) -> ReceiptEnvelope {
        ReceiptEnvelope {
            v: 1,
            alg: SIGNATURE_ALGORITHM.to_string(),
            org_id: "org_commandoss".to_string(),
            actor_id: "usr_harry".to_string(),
            actor_name: "Harry Phan".to_string(),
            actor_kind: "human".to_string(),
            action_type: "approval.signed".to_string(),
            summary: "Approved staging release v2.4.0 after verified checkout checks".to_string(),
            epic_ref: "E14/F14.2".to_string(),
            target_ref: "checkpoint:chk_rel_2_4".to_string(),
            payload_hash: sha256_hex(b"{\"release\":\"2.4.0\",\"branch\":\"main\"}"),
            prev_hash: prev_hash.to_string(),
            created_at: "2026-11-14T04:00:00Z".to_string(),
        }
    }

    #[test]
    fn deterministic_canonical_json_sorts_nested_keys() {
        let a = serde_json::json!({"z": 1, "a": {"y": true, "b": "ok"}});
        let b = serde_json::json!({"a": {"b": "ok", "y": true}, "z": 1});
        assert_eq!(canonical_json(&a).unwrap(), canonical_json(&b).unwrap());
        assert_eq!(canonical_sha256(&a).unwrap(), canonical_sha256(&b).unwrap());
    }

    #[test]
    fn real_fips204_sign_and_chain_verify_succeeds() {
        let id1 = DeterministicIdentity::from_label("agent_ada", "@ada");
        let id2 = DeterministicIdentity::from_label("usr_harry", "Harry Phan");

        let r1 = id1
            .sign_envelope("rcpt_1", 1, sample_envelope(GENESIS_HASH), None)
            .unwrap();
        let r2 = id2
            .sign_envelope(
                "rcpt_2",
                2,
                sample_envelope(&r1.receipt_hash),
                Some(r1.id.clone()),
            )
            .unwrap();

        let report = verify_receipt_chain(&[r1, r2], "2026-11-14T04:05:00Z");
        assert!(report.valid, "unexpected failures: {:?}", report.failures);
        assert_eq!(report.verified_receipts, 2);
        assert_eq!(report.total_receipts, 2);
    }

    #[test]
    fn detects_payload_tamper_and_single_nibble_signature_tamper() {
        let id = DeterministicIdentity::from_label("agent_lia", "@lia");
        let r1 = id
            .sign_envelope("rcpt_1", 1, sample_envelope(GENESIS_HASH), None)
            .unwrap();
        let r2 = id
            .sign_envelope("rcpt_2", 2, sample_envelope(&r1.receipt_hash), None)
            .unwrap();

        // Tamper receipt 1 targetRef
        let mut tampered_payload = vec![r1.clone(), r2.clone()];
        tampered_payload[0].envelope.target_ref = "checkpoint:chk_evil".to_string();
        let report_payload = verify_receipt_chain(&tampered_payload, "2026-11-14T04:06:00Z");
        assert!(!report_payload.valid);
        assert_eq!(report_payload.failures[0].receipt_id, "rcpt_1");
        assert_eq!(report_payload.failures[0].field, "receiptHash");

        // Tamper single nibble of signature in receipt 2
        let mut tampered_sig = vec![r1, r2];
        let mut bytes = tampered_sig[1].signature_hex.clone().into_bytes();
        bytes[10] = if bytes[10] == b'a' { b'b' } else { b'a' };
        tampered_sig[1].signature_hex = String::from_utf8(bytes).unwrap();
        let report_sig = verify_receipt_chain(&tampered_sig, "2026-11-14T04:06:00Z");
        assert!(!report_sig.valid);
        assert_eq!(report_sig.failures[0].receipt_id, "rcpt_2");
        assert_eq!(report_sig.failures[0].field, "signatureHex");
    }

    #[test]
    fn detects_chain_reordering_or_deleted_predecessor() {
        let id = DeterministicIdentity::from_label("agent_theo", "@theo");
        let r1 = id
            .sign_envelope("rcpt_1", 1, sample_envelope(GENESIS_HASH), None)
            .unwrap();
        let r2 = id
            .sign_envelope("rcpt_2", 2, sample_envelope(&r1.receipt_hash), None)
            .unwrap();

        // Dropping r1 breaks expected genesis link at r2
        let report = verify_receipt_chain(&[r2], "2026-11-14T04:07:00Z");
        assert!(!report.valid);
        assert_eq!(report.failures[0].field, "prevHash");
    }
}
