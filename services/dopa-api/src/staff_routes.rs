use crate::{ApiError, AppState};
use axum::extract::{Path, State};
use axum::http::{header, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use dopa_domain::staff::{
    AddSessionAddonRequest, AssignIssueRequest, ConfigureRoleRequest, CreateStaffSessionRequest,
    HandoffSessionRequest, PolicyCheckRequest, ResolveWarrantRequest, SessionConnectionRequest,
    SessionControlInputRequest, TaskEvidencePack, UpdatePassRequest, UpdatePluginConfigRequest,
};
use dopa_ledger::staff::verify_evidence_pack_offline;
use serde_json::json;

pub fn staff_router() -> Router<AppState> {
    Router::new()
        .route("/api/staff/overview", get(staff_overview_handler))
        .route("/api/staff/sessions", post(create_session_handler))
        .route("/api/staff/sessions/{id}/handoff", post(handoff_session_handler))
        .route("/api/staff/sessions/{id}/input", post(session_input_handler))
        .route("/api/staff/sessions/{id}/connection", post(session_connection_handler))
        .route("/api/staff/sessions/{id}/addons", post(session_addons_handler))
        .route("/api/staff/sessions/{id}/evidence-pack", get(export_evidence_pack_handler))
        .route("/api/staff/evidence-pack/verify", post(verify_evidence_pack_handler))
        .route("/api/staff/policy/check", post(policy_check_handler))
        .route("/api/staff/warrants/{id}/resolve", post(resolve_warrant_handler))
        .route("/api/staff/pass", patch(update_pass_handler))
        .route("/api/staff/plugins", patch(update_plugins_handler))
        .route("/api/staff/role", patch(configure_role_handler))
        .route("/api/staff/role/assign-issue", post(assign_issue_handler))
}

async fn staff_overview_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.ledger.staff_overview().await)
}

async fn create_session_handler(
    State(state): State<AppState>,
    Json(req): Json<CreateStaffSessionRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let res = state.ledger.create_staff_session(req).await?;
    Ok(Json(res))
}

async fn handoff_session_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<HandoffSessionRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let (session, receipt) = state.ledger.handoff_staff_session(&id, req).await?;
    Ok(Json(json!({ "session": session, "receipt": receipt })))
}

async fn session_input_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<SessionControlInputRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let session = state.ledger.send_session_control_input(&id, req).await?;
    Ok(Json(json!({ "session": session })))
}

async fn session_connection_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<SessionConnectionRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let session = state.ledger.set_session_connection(&id, req).await?;
    Ok(Json(json!({ "session": session })))
}

async fn session_addons_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<AddSessionAddonRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let session = state.ledger.add_session_addon(&id, req).await?;
    Ok(Json(json!({ "session": session })))
}

async fn export_evidence_pack_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let pack = state.ledger.export_task_evidence_pack(&id).await?;
    let body = serde_json::to_string_pretty(&pack).unwrap_or_else(|_| "{}".into());
    let disposition = format!("inline; filename=\"{id}.evidence-pack.json\"");
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/json; charset=utf-8".to_string()),
            (header::CONTENT_DISPOSITION, disposition),
        ],
        body,
    ))
}

async fn verify_evidence_pack_handler(
    Json(pack): Json<TaskEvidencePack>,
) -> impl IntoResponse {
    Json(verify_evidence_pack_offline(&pack))
}

async fn policy_check_handler(
    State(state): State<AppState>,
    Json(req): Json<PolicyCheckRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let res = state.ledger.check_staff_policy(req).await?;
    Ok(Json(res))
}

async fn resolve_warrant_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<ResolveWarrantRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let (warrant, receipt) = state.ledger.resolve_staff_warrant(&id, req).await?;
    Ok(Json(json!({ "warrant": warrant, "receipt": receipt })))
}

async fn update_pass_handler(
    State(state): State<AppState>,
    Json(req): Json<UpdatePassRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let (pass, receipt) = state.ledger.update_staff_pass(req).await?;
    Ok(Json(json!({ "pass": pass, "receipt": receipt })))
}

async fn update_plugins_handler(
    State(state): State<AppState>,
    Json(req): Json<UpdatePluginConfigRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let plugins = state.ledger.update_staff_plugin_config(req).await?;
    Ok(Json(json!({ "plugins": plugins })))
}

async fn configure_role_handler(
    State(state): State<AppState>,
    Json(req): Json<ConfigureRoleRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let built_in_role = state.ledger.configure_staff_role(req).await?;
    Ok(Json(json!({ "builtInRole": built_in_role })))
}

async fn assign_issue_handler(
    State(state): State<AppState>,
    Json(req): Json<AssignIssueRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let (run, session) = state.ledger.assign_staff_issue(req).await?;
    Ok(Json(json!({ "run": run, "session": session })))
}
