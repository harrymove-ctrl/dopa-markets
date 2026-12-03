use crate::{ApiError, AppState};
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use dopa_domain::markets::{
    HederaSettleRequest, UniswapQuoteRequest, UniswapStageSwapRequest, UpdateEnsPolicyRequest,
    X402PayRequest,
};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignalQuery {
    pub signal_id: Option<String>,
}

pub fn market_router() -> Router<AppState> {
    Router::new()
        .route("/api/markets/overview", get(markets_overview_handler))
        .route("/api/markets/ens/resolve/{name}", get(ens_resolve_handler))
        .route("/api/markets/ens/policy/{name}", patch(ens_update_handler))
        .route("/api/markets/uniswap/quote", post(uniswap_quote_handler))
        .route("/api/markets/uniswap/stage", post(uniswap_stage_handler))
        .route("/api/markets/x402/signal", get(x402_signal_handler))
        .route("/api/markets/x402/pay", post(x402_pay_handler))
        .route("/api/markets/hedera/treasury", get(hedera_treasury_handler))
        .route("/api/markets/hedera/settle", post(hedera_settle_handler))
}

async fn markets_overview_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.ledger.market_snapshot().await)
}

async fn ens_resolve_handler(
    State(state): State<AppState>,
    Path(name): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let rec = state.ledger.resolve_ens_agent(&name).await?;
    Ok(Json(rec))
}

async fn ens_update_handler(
    State(state): State<AppState>,
    Path(name): Path<String>,
    Json(req): Json<UpdateEnsPolicyRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let res = state.ledger.update_ens_policy(&name, req).await?;
    Ok(Json(res))
}

async fn uniswap_quote_handler(
    State(state): State<AppState>,
    Json(req): Json<UniswapQuoteRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let res = state.ledger.quote_uniswap_swap(req).await?;
    Ok(Json(res))
}

async fn uniswap_stage_handler(
    State(state): State<AppState>,
    Json(req): Json<UniswapStageSwapRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let res = state.ledger.stage_or_execute_uniswap_swap(req).await?;
    Ok(Json(res))
}

async fn x402_signal_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<SignalQuery>,
) -> Response {
    let payment_header = headers
        .get("x-payment")
        .or_else(|| headers.get("X-PAYMENT"))
        .and_then(|v| v.to_str().ok());

    match state
        .ledger
        .verify_x402_payment_and_unlock(payment_header, query.signal_id.as_deref())
        .await
    {
        Ok(payload) => (StatusCode::OK, Json(payload)).into_response(),
        Err(challenge) => {
            let encoded = serde_json::to_string(&challenge).unwrap_or_else(|_| "{}".into());
            let mut res = (StatusCode::PAYMENT_REQUIRED, Json(&challenge)).into_response();
            if let Ok(hv) = HeaderValue::from_str(&encoded) {
                res.headers_mut().insert("X-PAYMENT-REQUIRED", hv);
            }
            res.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("no-store"),
            );
            res
        }
    }
}

async fn x402_pay_handler(
    State(state): State<AppState>,
    Json(req): Json<X402PayRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let res = state.ledger.pay_x402_via_tachi(req).await?;
    Ok(Json(res))
}

async fn hedera_treasury_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.ledger.hedera_treasury_snapshot().await)
}

async fn hedera_settle_handler(
    State(state): State<AppState>,
    Json(req): Json<HederaSettleRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let res = state.ledger.settle_hedera_treasury(req).await?;
    Ok(Json(res))
}
