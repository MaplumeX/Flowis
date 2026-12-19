use axum::extract::{Query, State};
use axum::http::HeaderMap;
use axum::Json;
use serde::Deserialize;

use crate::db::{now_epoch_ms, SyncChangesResponse, SyncPushRequest, SyncPushResponse};
use crate::{authenticate, ApiError, AppState};

#[derive(Debug, Deserialize)]
pub struct ChangesQuery {
    #[serde(default)]
    pub since: u64,
    #[serde(default = "default_limit")]
    pub limit: usize,
}

fn default_limit() -> usize {
    500
}

pub async fn get_changes(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ChangesQuery>,
) -> Result<Json<SyncChangesResponse>, ApiError> {
    let auth = authenticate(&state, &headers)?;
    let resp = state
        .db
        .pull_changes(&auth.user_id, query.since, query.limit, now_epoch_ms())?;
    Ok(Json(resp))
}

pub async fn post_push(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<SyncPushRequest>,
) -> Result<Json<SyncPushResponse>, ApiError> {
    let auth = authenticate(&state, &headers)?;
    let resp = state
        .db
        .push_changes(&auth.user_id, &payload, now_epoch_ms())?;
    Ok(Json(resp))
}
