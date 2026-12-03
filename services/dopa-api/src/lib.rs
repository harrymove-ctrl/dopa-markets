use axum::extract::{Path, State};
use axum::http::{header, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use dopa_domain::models::{
    ApproveCheckpointRequest, DemoChatRequest, StageCheckpointRequest, TamperCheckRequest,
    UpdateDecisionRequest, WaitlistRequest,
};
use dopa_ledger::{ErgoLedger, LedgerError};
use serde_json::json;
use std::path::PathBuf;
use std::time::Duration;
use tokio_stream::wrappers::ReceiverStream;
use tower_http::cors::CorsLayer;
use tower_http::services::ServeDir;

pub mod market_routes;
pub mod staff_routes;

#[derive(Clone)]
pub struct AppState {
    pub ledger: ErgoLedger,
}

#[derive(Debug)]
pub struct ApiError(LedgerError);

impl From<LedgerError> for ApiError {
    fn from(value: LedgerError) -> Self {
        Self(value)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, code) = match &self.0 {
            LedgerError::Validation(_) => (StatusCode::BAD_REQUEST, "validation_error"),
            LedgerError::NotFound(_) => (StatusCode::NOT_FOUND, "not_found"),
            LedgerError::Forbidden(_) => (StatusCode::FORBIDDEN, "forbidden"),
            LedgerError::Conflict(_) => (StatusCode::CONFLICT, "conflict"),
            LedgerError::PayloadMismatch(_) => (StatusCode::CONFLICT, "payload_hash_mismatch"),
            LedgerError::Crypto(_) | LedgerError::Io(_) | LedgerError::Serde(_) => {
                (StatusCode::INTERNAL_SERVER_ERROR, "internal_error")
            }
        };
        let body = json!({
            "error": {
                "code": code,
                "message": self.0.to_string(),
            }
        });
        (status, Json(body)).into_response()
    }
}

pub fn build_router(ledger: ErgoLedger, static_dir: Option<PathBuf>) -> Router {
    let state = AppState { ledger };

    let api = Router::new()
        .route("/api/health", get(health_handler))
        .route("/api/workspace", get(workspace_handler))
        .route("/api/docs/epics", get(docs_epics_handler))
        .route("/api/docs/decisions", get(docs_decisions_handler))
        .route("/api/docs/decisions/{id}", patch(update_decision_handler))
        .route("/api/docs/updates", get(docs_updates_handler))
        .route("/api/demo/chat", post(demo_chat_handler))
        .route("/api/demo/chat/stream", post(demo_chat_stream_handler))
        .route("/api/demo/approvals/stage", post(stage_checkpoint_handler))
        .route("/api/demo/approvals/{id}/approve", post(approve_checkpoint_handler))
        .route("/api/ledger/verify", get(ledger_verify_handler))
        .route("/api/ledger/tamper-check", post(ledger_tamper_check_handler))
        .route("/api/ledger/export-bundle", get(export_bundle_handler))
        .route("/api/waitlist", post(waitlist_handler))
        .merge(staff_routes::staff_router())
        .merge(market_routes::market_router())
        .with_state(state);

    let router = if let Some(dir) = static_dir {
        let index = dir.join("index.html");
        if dir.exists() && index.exists() {
            let spa_fallback = Router::new().fallback(
                move |uri: axum::http::Uri, method: axum::http::Method| {
                    let index_path = index.clone();
                    async move {
                        let path = uri.path();
                        let last_seg = path.rsplit('/').next().unwrap_or("");
                        if !matches!(method, axum::http::Method::GET | axum::http::Method::HEAD)
                            || path.starts_with("/assets/")
                            || last_seg.contains('.')
                        {
                            return StatusCode::NOT_FOUND.into_response();
                        }
                        match tokio::fs::read(&index_path).await {
                            Ok(bytes) => {
                                let body = if method == axum::http::Method::HEAD {
                                    axum::body::Body::empty()
                                } else {
                                    axum::body::Body::from(bytes)
                                };
                                Response::builder()
                                    .status(StatusCode::OK)
                                    .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
                                    .body(body)
                                    .unwrap_or_else(|_| {
                                        StatusCode::INTERNAL_SERVER_ERROR.into_response()
                                    })
                            }
                            Err(_) => StatusCode::NOT_FOUND.into_response(),
                        }
                    }
                },
            );
            let service = ServeDir::new(&dir).fallback(spa_fallback);
            api.fallback_service(service)
        } else {
            api.fallback(missing_dist_fallback)
        }
    } else {
        api
    };

    router.layer(CorsLayer::permissive())
}

async fn missing_dist_fallback() -> impl IntoResponse {
    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
        "<!doctype html><html><body><h1>Dopa Markets API Running</h1><p>Build apps/web to serve the frontend bundle.</p></body></html>",
    )
}

async fn health_handler(State(state): State<AppState>) -> impl IntoResponse {
    let report = state.ledger.verify_report().await;
    Json(json!({
        "status": "ok",
        "service": "dopa-api",
        "version": env!("CARGO_PKG_VERSION"),
        "algorithm": report.algorithm,
        "ledgerValid": report.valid,
        "verifiedReceipts": report.verified_receipts,
        "headHash": report.head_hash,
    }))
}

async fn workspace_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.ledger.workspace_snapshot().await)
}

async fn docs_epics_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.ledger.docs_epics())
}

async fn docs_decisions_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.ledger.docs_decisions().await)
}

async fn update_decision_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<UpdateDecisionRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let updated = state.ledger.update_decision(&id, req).await?;
    Ok(Json(updated))
}

async fn docs_updates_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.ledger.docs_updates())
}

async fn demo_chat_handler(
    State(state): State<AppState>,
    Json(req): Json<DemoChatRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let res = state.ledger.run_demo_chat(req).await?;
    Ok(Json(res))
}

async fn demo_chat_stream_handler(
    State(state): State<AppState>,
    Json(req): Json<DemoChatRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let result = state.ledger.run_demo_chat(req).await?;
    let (tx, rx) = tokio::sync::mpsc::channel::<Result<Event, std::convert::Infallible>>(16);

    tokio::spawn(async move {
        let thinking = json!({
            "phase": "thinking",
            "agentHandle": result.agent_handle,
            "label": format!("{} is working on your request...", result.agent_handle),
        });
        if tx
            .send(Ok(Event::default().event("step").data(thinking.to_string())))
            .await
            .is_err()
        {
            return;
        }

        for step in &result.steps {
            tokio::time::sleep(Duration::from_millis(80)).await;
            let payload = json!({
                "phase": "step",
                "step": step,
            });
            if tx
                .send(Ok(Event::default().event("step").data(payload.to_string())))
                .await
                .is_err()
            {
                return;
            }
        }

        let complete = serde_json::to_string(&result).unwrap_or_else(|_| "{}".into());
        let _ = tx
            .send(Ok(Event::default().event("complete").data(complete)))
            .await;
    });

    Ok(Sse::new(ReceiverStream::new(rx)).keep_alive(KeepAlive::default()))
}

async fn stage_checkpoint_handler(
    State(state): State<AppState>,
    Json(req): Json<StageCheckpointRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let res = state.ledger.stage_checkpoint(req).await?;
    Ok(Json(res))
}

async fn approve_checkpoint_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<ApproveCheckpointRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let res = state.ledger.approve_checkpoint(&id, req).await?;
    Ok(Json(res))
}

async fn ledger_verify_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.ledger.inspect_and_verify().await)
}

async fn ledger_tamper_check_handler(
    State(state): State<AppState>,
    Json(req): Json<TamperCheckRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let res = state.ledger.simulate_tamper(req).await?;
    Ok(Json(res))
}

async fn export_bundle_handler(State(state): State<AppState>) -> impl IntoResponse {
    let bundle = state.ledger.export_bundle().await;
    let body = serde_json::to_string_pretty(&bundle).unwrap_or_else(|_| "{}".into());
    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/json; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "inline; filename=\"dopa.dopa-bundle.json\"",
            ),
        ],
        body,
    )
}

async fn waitlist_handler(
    State(state): State<AppState>,
    Json(req): Json<WaitlistRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let res = state.ledger.join_waitlist(req).await?;
    Ok(Json(res))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    async fn read_json(res: Response) -> serde_json::Value {
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[tokio::test]
    async fn api_serves_clean_workspace_and_technical_docs_separately() {
        let ledger = ErgoLedger::in_memory().unwrap();
        let app = build_router(ledger, None);

        let health = app
            .clone()
            .oneshot(Request::get("/api/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(health.status(), StatusCode::OK);
        let h_json = read_json(health).await;
        assert_eq!(h_json["ledgerValid"], true);
        assert_eq!(h_json["algorithm"], "ML-DSA-65");

        let ws = app
            .clone()
            .oneshot(Request::get("/api/workspace").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(ws.status(), StatusCode::OK);
        let ws_json = read_json(ws).await;
        assert_eq!(ws_json["orgName"], "Dopa Markets");
        assert_eq!(ws_json["agents"].as_array().unwrap().len(), 4);

        let epics = app
            .clone()
            .oneshot(Request::get("/api/docs/epics").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(epics.status(), StatusCode::OK);
        let epics_json = read_json(epics).await;
        assert_eq!(epics_json["epics"].as_array().unwrap().len(), 6);
        assert_eq!(epics_json["qualityBar"].as_array().unwrap().len(), 4);
    }

    #[tokio::test]
    async fn api_chat_approval_tamper_and_decision_flows_work_end_to_end() {
        let ledger = ErgoLedger::in_memory().unwrap();
        let app = build_router(ledger, None);

        // Chat turn increments runs and appends receipt
        let chat = app
            .clone()
            .oneshot(
                Request::post("/api/demo/chat")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"agentHandle":"@ada","prompt":"Fix mobile coupon discount validation"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(chat.status(), StatusCode::OK);
        let chat_json = read_json(chat).await;
        assert_eq!(chat_json["agentHandle"], "@ada");
        assert_eq!(chat_json["telemetry"]["totalRuns"], 143);

        // Patch D1 decision
        let patch = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PATCH")
                    .uri("/api/docs/decisions/D1")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"status":"locked","ownerNote":"Confirmed in review"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(patch.status(), StatusCode::OK);
        let p_json = read_json(patch).await;
        assert_eq!(p_json["decision"]["status"], "locked");

        // Tamper check proves broken chain while keeping live chain valid
        let tamper = app
            .clone()
            .oneshot(
                Request::post("/api/ledger/tamper-check")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"mode":"signature"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(tamper.status(), StatusCode::OK);
        let t_json = read_json(tamper).await;
        assert_eq!(t_json["canonicalReport"]["valid"], true);
        assert_eq!(t_json["tamperedReport"]["valid"], false);

        // Bundle export has secretsIncluded = false
        let bundle = app
            .clone()
            .oneshot(
                Request::get("/api/ledger/export-bundle")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bundle.status(), StatusCode::OK);
        let b_json = read_json(bundle).await;
        assert_eq!(b_json["secretsIncluded"], false);
        assert_eq!(b_json["format"], ".dopa-bundle/v1");
    }

    #[tokio::test]
    async fn api_streams_sse_steps_and_enforces_checkpoint_single_resolution() {
        let ledger = ErgoLedger::in_memory().unwrap();
        let ws_snap = ledger.workspace_snapshot().await;
        let chk = &ws_snap.approvals[0];
        let app = build_router(ledger, None);

        // 1. Omitted agentHandle routes automatically and streams SSE events in order
        let sse = app
            .clone()
            .oneshot(
                Request::post("/api/demo/chat/stream")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"prompt":"Verify ENS policy bounds"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(sse.status(), StatusCode::OK);
        let content_type = sse
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        assert!(content_type.starts_with("text/event-stream"), "unexpected content-type: {content_type}");

        let body_bytes = sse.into_body().collect().await.unwrap().to_bytes();
        let body_str = String::from_utf8(body_bytes.to_vec()).unwrap();
        let thinking_pos = body_str.find(r#""phase":"thinking""#).expect("missing thinking SSE event");
        let step1_pos = body_str.find(r#""step":"01""#).expect("missing step 01 SSE event");
        let step2_pos = body_str.find(r#""step":"02""#).expect("missing step 02 SSE event");
        let step3_pos = body_str.find(r#""step":"03""#).expect("missing step 03 SSE event");
        let complete_pos = body_str.find("event: complete").expect("missing complete SSE event");
        assert!(thinking_pos < step1_pos && step1_pos < step2_pos && step2_pos < step3_pos && step3_pos < complete_pos);
        assert!(body_str.contains(r#""agentHandle":"@theo""#));

        // 2. First approval succeeds, duplicate conflicting resolution returns 409 Conflict
        let body_approve = serde_json::json!({
            "decision": "approved",
            "reviewerId": "usr_harry",
            "expectedPayloadHash": chk.payload_sha256,
        })
        .to_string();
        let first = app
            .clone()
            .oneshot(
                Request::post(format!("/api/demo/approvals/{}/approve", chk.id))
                    .header("content-type", "application/json")
                    .body(Body::from(body_approve))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(first.status(), StatusCode::OK);

        let body_reject = serde_json::json!({
            "decision": "rejected",
            "reviewerId": "usr_harry",
            "expectedPayloadHash": chk.payload_sha256,
        })
        .to_string();
        let second = app
            .oneshot(
                Request::post(format!("/api/demo/approvals/{}/approve", chk.id))
                    .header("content-type", "application/json")
                    .body(Body::from(body_reject))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(second.status(), StatusCode::CONFLICT);
    }

    #[tokio::test]
    async fn api_enforces_persona_acls_and_stages_lia_checkpoints() {
        let ledger = ErgoLedger::in_memory().unwrap();
        let app = build_router(ledger, None);

        // 1. Seeded workspace preserves 5 rooms, 6 receipts, 142 runs, and portable skills
        let ws = app
            .clone()
            .oneshot(Request::get("/api/workspace").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(ws.status(), StatusCode::OK);
        let ws_json = read_json(ws).await;
        assert_eq!(ws_json["channels"].as_array().unwrap().len(), 5);
        assert_eq!(ws_json["signedReceiptCount"], 6);
        assert_eq!(ws_json["telemetry"]["totalRuns"], 142);
        assert!(!ws_json["portableSkills"].as_array().unwrap().is_empty());

        // 2. #hedera-treasury blocks standard members and anonymous requests, permits owner @daniel
        let denied_member = app
            .clone()
            .oneshot(
                Request::post("/api/demo/chat")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"channelId":"ch_hedera_treasury","actorId":"usr_harry","agentHandle":"@lia","prompt":"Check signing status"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(denied_member.status(), StatusCode::FORBIDDEN);

        let denied_anon = app
            .clone()
            .oneshot(
                Request::post("/api/demo/chat")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"channelId":"ch_hedera_treasury","agentHandle":"@lia","prompt":"Check signing status"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(denied_anon.status(), StatusCode::FORBIDDEN);

        let allowed_owner = app
            .clone()
            .oneshot(
                Request::post("/api/demo/chat")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"channelId":"ch_hedera_treasury","actorId":"usr_daniel","agentHandle":"@lia","prompt":"Audit Hedera treasury runway"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(allowed_owner.status(), StatusCode::OK);

        // 3. External guest blocked in #market-desk, permitted in #lp-shared
        let guest_denied = app
            .clone()
            .oneshot(
                Request::post("/api/demo/chat")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"channelId":"ch_market_desk","actorId":"usr_guest","agentHandle":"@ada","prompt":"Summarize trades"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(guest_denied.status(), StatusCode::FORBIDDEN);

        let guest_allowed = app
            .clone()
            .oneshot(
                Request::post("/api/demo/chat")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"channelId":"ch_lp_shared","actorId":"usr_guest","agentHandle":"@astra","prompt":"Share HCS audit status"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(guest_allowed.status(), StatusCode::OK);

        // Verify persisted channel messages carry resolved persona handles & names
        let ws_after_chat = app
            .clone()
            .oneshot(Request::get("/api/workspace").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(ws_after_chat.status(), StatusCode::OK);
        let ws_after_json = read_json(ws_after_chat).await;
        let channels = ws_after_json["channels"].as_array().unwrap();
        let exec_msgs = channels
            .iter()
            .find(|c| c["id"] == "ch_hedera_treasury")
            .unwrap()["messages"]
            .as_array()
            .unwrap();
        assert!(exec_msgs.iter().any(|m| {
            m["authorHandle"] == "@daniel" && m["authorName"] == "Daniel Lam"
        }));
        let guest_msgs = channels
            .iter()
            .find(|c| c["id"] == "ch_lp_shared")
            .unwrap()["messages"]
            .as_array()
            .unwrap();
        assert!(guest_msgs.iter().any(|m| {
            m["authorHandle"] == "@guest" && m["authorName"] == "LP Counterparty"
        }));

        // 4. POST /api/demo/approvals/stage creates pending @lia checkpoint & keeps chain valid
        let staged = app
            .clone()
            .oneshot(
                Request::post("/api/demo/approvals/stage")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"title":"Approve $1,200 ETH/USDC swap","channelId":"ch_uniswap_v4"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(staged.status(), StatusCode::OK);
        let staged_json = read_json(staged).await;
        assert_eq!(staged_json["checkpoint"]["status"], "pending");
        assert_eq!(staged_json["checkpoint"]["agentHandle"], "@lia");
        let staged_id = staged_json["checkpoint"]["id"].as_str().unwrap();
        let staged_hash = staged_json["checkpoint"]["payloadSha256"].as_str().unwrap();

        let approve_staged = app
            .clone()
            .oneshot(
                Request::post(format!("/api/demo/approvals/{staged_id}/approve"))
                    .header("content-type", "application/json")
                    .body(
                        serde_json::json!({
                            "decision": "approved",
                            "reviewerId": "usr_daniel",
                            "expectedPayloadHash": staged_hash,
                        })
                        .to_string(),
                    )
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(approve_staged.status(), StatusCode::OK);

        let verify = app
            .oneshot(Request::get("/api/ledger/verify").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(verify.status(), StatusCode::OK);
        let verify_json = read_json(verify).await;
        assert_eq!(verify_json["report"]["valid"], true);
    }

    #[tokio::test]
    async fn spa_fallback_serves_200_ok_for_workspace_and_updates_routes() {
        let dir = std::env::temp_dir().join(format!("ergo-spa-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("index.html"), "<!doctype html><html><body>Ergo SPA</body></html>").unwrap();

        let ledger = ErgoLedger::in_memory().unwrap();
        let app = build_router(ledger, Some(dir.clone()));

        for path in ["/workspace", "/updates", "/deck"] {
            let res = app
                .clone()
                .oneshot(Request::get(path).body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::OK, "expected 200 OK for SPA route {path}");
            let body = res.into_body().collect().await.unwrap().to_bytes();
            let text = String::from_utf8(body.to_vec()).unwrap();
            assert!(text.contains("Ergo SPA"), "expected index.html body for {path}");
        }

        for missing_asset in ["/assets/does-not-exist.js", "/brand/missing.svg"] {
            let res = app
                .clone()
                .oneshot(Request::get(missing_asset).body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(
                res.status(),
                StatusCode::NOT_FOUND,
                "expected 404 Not Found for missing static asset {missing_asset}"
            );
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn api_serves_real_http_402_x402_uniswap_ens_and_hedera_flows() {
        let ledger = ErgoLedger::in_memory().unwrap();
        let app = build_router(ledger, None);

        // 1. Real HTTP 402 Payment Required on unauthenticated x402 signal request
        let res_402 = app
            .clone()
            .oneshot(Request::get("/api/markets/x402/signal").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res_402.status(), StatusCode::PAYMENT_REQUIRED);
        assert!(res_402.headers().contains_key("X-PAYMENT-REQUIRED"));
        let challenge = read_json(res_402).await;
        let nonce = challenge["nonce"].as_str().unwrap().to_string();

        // 2. Pay via Tachi SatVM
        let pay_res = app
            .clone()
            .oneshot(
                Request::post("/api/markets/x402/pay")
                    .header("content-type", "application/json")
                    .body(Body::from(format!(r#"{{"nonce":"{nonce}","payerAgent":"@astra"}}"#)))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(pay_res.status(), StatusCode::OK);
        let pay_json = read_json(pay_res).await;
        let x_payment = pay_json["xPaymentToken"].as_str().unwrap().to_string();

        // 3. Re-fetch with X-PAYMENT unlocks 200 OK
        let res_200 = app
            .clone()
            .oneshot(
                Request::get("/api/markets/x402/signal")
                    .header("X-PAYMENT", &x_payment)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_200.status(), StatusCode::OK);
        let sig_json = read_json(res_200).await;
        assert_eq!(sig_json["unlocked"], true);

        // 4. Replay of same X-PAYMENT returns 402 again
        let replay = app
            .clone()
            .oneshot(
                Request::get("/api/markets/x402/signal")
                    .header("X-PAYMENT", &x_payment)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(replay.status(), StatusCode::PAYMENT_REQUIRED);

        // 5. Uniswap slippage breach returns 403 Forbidden; ENS resolve & Hedera settle succeed
        let bad_swap = app
            .clone()
            .oneshot(
                Request::post("/api/markets/uniswap/stage")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"pair":"ETH/USDC","amountUsd":300,"slippageBps":120,"agentHandle":"@ada"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad_swap.status(), StatusCode::FORBIDDEN);

        let ens_res = app
            .clone()
            .oneshot(Request::get("/api/markets/ens/resolve/ada.dopa.eth").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(ens_res.status(), StatusCode::OK);
        let ens_json = read_json(ens_res).await;
        assert_eq!(ens_json["ensName"], "ada.dopa.eth");

        let hedera_res = app
            .oneshot(
                Request::post("/api/markets/hedera/settle")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"kind":"fee_earned","amountUsd":30,"memo":"Test fee"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(hedera_res.status(), StatusCode::OK);
    }
}
