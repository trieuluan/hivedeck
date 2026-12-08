//! The HiveKanban MCP server over streamable HTTP at `/mcp` (ADR-030).
//!
//! Serves the same global-mode tool surface as the `hivekanban-mcp` stdio
//! binary, so the captain (and any MCP client) can connect with a URL instead
//! of a separate binary. Stateless + JSON responses: every tool is a plain
//! request/response call, and it keeps working behind the app's compression
//! layer. The tools call back into this server's own REST API on loopback.

use std::sync::Arc;

use axum::{
    Router,
    body::Body,
    extract::{Path as AxumPath, Request, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::any,
};
use deployment::Deployment;
use mcp::task_server::McpServer;
use rmcp::transport::streamable_http_server::{
    StreamableHttpServerConfig, StreamableHttpService, session::local::LocalSessionManager,
};
use tower::ServiceExt;
use uuid::Uuid;

use crate::DeploymentImpl;

pub(super) fn router(deployment: &DeploymentImpl) -> Router {
    let deployment_global = deployment.clone();
    let service = StreamableHttpService::new(
        move || {
            let port = deployment_global
                .client_info()
                .get_server_addr()
                .map(|addr| addr.port())
                .ok_or_else(|| std::io::Error::other("server address not known yet"))?;
            // Headed local control: the captain drives headed sessions, so it
            // gets their tmux/session identifiers.
            Ok(
                McpServer::new_global(&format!("http://127.0.0.1:{port}"), true)
                    .without_context_tool(),
            )
        },
        Arc::new(LocalSessionManager::default()),
        StreamableHttpServerConfig::default()
            .with_stateful_mode(false)
            .with_json_response(true),
    );
    Router::new()
        .nest_service(services::services::captain::MCP_PATH, service)
        .route(
            "/mcp/captain/{workspace_id}",
            any(handle_captain_mcp).with_state(deployment.clone()),
        )
        .route(
            "/mcp/preview/{workspace_id}",
            any(handle_preview_mcp).with_state(deployment.clone()),
        )
        .route(
            "/mcp/memory/{workspace_id}",
            any(handle_memory_mcp).with_state(deployment.clone()),
        )
        .route(
            "/mcp/wakeup/{workspace_id}",
            any(handle_wakeup_mcp).with_state(deployment.clone()),
        )
}

async fn handle_captain_mcp(
    AxumPath(workspace_id): AxumPath<Uuid>,
    State(deployment): State<DeploymentImpl>,
    request: Request<Body>,
) -> Response {
    let Some(port) = deployment.client_info().get_server_addr().map(|a| a.port()) else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            "server address not known yet",
        )
            .into_response();
    };
    let service = StreamableHttpService::new(
        move || {
            Ok(McpServer::new_global_for_workspace(
                &format!("http://127.0.0.1:{port}"),
                Some(workspace_id),
                true,
            )
            .without_context_tool())
        },
        Arc::new(LocalSessionManager::default()),
        StreamableHttpServerConfig::default()
            .with_stateful_mode(false)
            .with_json_response(true),
    );
    let Ok(res) = service.oneshot(request).await;
    res.into_response()
}

async fn handle_preview_mcp(
    AxumPath(workspace_id): AxumPath<Uuid>,
    State(deployment): State<DeploymentImpl>,
    request: Request<Body>,
) -> Response {
    let Some(port) = deployment.client_info().get_server_addr().map(|a| a.port()) else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            "server address not known yet",
        )
            .into_response();
    };
    let service = StreamableHttpService::new(
        move || {
            Ok(McpServer::new_preview(
                &format!("http://127.0.0.1:{port}"),
                Some(workspace_id),
            ))
        },
        Arc::new(LocalSessionManager::default()),
        StreamableHttpServerConfig::default()
            .with_stateful_mode(false)
            .with_json_response(true),
    );
    let Ok(res) = service.oneshot(request).await;
    res.into_response()
}

async fn handle_memory_mcp(
    AxumPath(workspace_id): AxumPath<Uuid>,
    State(deployment): State<DeploymentImpl>,
    request: Request<Body>,
) -> Response {
    let Some(port) = deployment.client_info().get_server_addr().map(|a| a.port()) else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            "server address not known yet",
        )
            .into_response();
    };
    let service = StreamableHttpService::new(
        move || {
            Ok(McpServer::new_memory(
                &format!("http://127.0.0.1:{port}"),
                Some(workspace_id),
            ))
        },
        Arc::new(LocalSessionManager::default()),
        StreamableHttpServerConfig::default()
            .with_stateful_mode(false)
            .with_json_response(true),
    );
    let Ok(res) = service.oneshot(request).await;
    res.into_response()
}

async fn handle_wakeup_mcp(
    AxumPath(workspace_id): AxumPath<Uuid>,
    State(deployment): State<DeploymentImpl>,
    request: Request<Body>,
) -> Response {
    let Some(port) = deployment.client_info().get_server_addr().map(|a| a.port()) else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            "server address not known yet",
        )
            .into_response();
    };
    let service = StreamableHttpService::new(
        move || {
            Ok(McpServer::new_wakeup(
                &format!("http://127.0.0.1:{port}"),
                Some(workspace_id),
            ))
        },
        Arc::new(LocalSessionManager::default()),
        StreamableHttpServerConfig::default()
            .with_stateful_mode(false)
            .with_json_response(true),
    );
    let Ok(res) = service.oneshot(request).await;
    res.into_response()
}
