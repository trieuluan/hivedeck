use rmcp::{model::CallToolResult, schemars, tool, tool_router};
use serde::Deserialize;
use uuid::Uuid;

use super::{McpServer, ToolCallResult};

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct McpPreviewOpenRequest {
    #[schemars(
        description = "URL to open in the HiveKanban Preview Browser (e.g. http://localhost:5173, https://github.com/..., or artifact://mockup.html for an HTML mockup in $HIVEKANBAN_ARTIFACTS_DIR)"
    )]
    url: String,
    #[schemars(
        description = "Optional workspace ID (defaults to the active workspace bound to this MCP session)"
    )]
    #[serde(default)]
    workspace_id: Option<Uuid>,
    #[schemars(description = "When true, resize viewport to 390x844 mobile emulation")]
    #[serde(default)]
    mobile: Option<bool>,
    #[schemars(
        description = "Optional custom viewport width in pixels (e.g. 1440 desktop, 768 tablet, 390 mobile)"
    )]
    #[serde(default)]
    width: Option<u32>,
    #[schemars(
        description = "Optional custom viewport height in pixels (e.g. 900 desktop, 1024 tablet, 844 mobile)"
    )]
    #[serde(default)]
    height: Option<u32>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct McpPreviewResizeRequest {
    #[schemars(
        description = "Target viewport width in pixels (e.g. 1440 desktop, 768 tablet, 390 mobile)"
    )]
    #[serde(default)]
    width: Option<u32>,
    #[schemars(
        description = "Target viewport height in pixels (e.g. 900 desktop, 1024 tablet, 844 mobile)"
    )]
    #[serde(default)]
    height: Option<u32>,
    #[schemars(
        description = "Toggle 390x844 mobile emulation when explicit width/height are omitted"
    )]
    #[serde(default)]
    mobile: Option<bool>,
    #[schemars(
        description = "Set true to reset viewport metrics override back to the visible pane size"
    )]
    #[serde(default)]
    reset: Option<bool>,
    #[schemars(
        description = "Optional workspace ID (defaults to the active workspace bound to this MCP session)"
    )]
    #[serde(default)]
    workspace_id: Option<Uuid>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct McpPreviewWorkspaceRequest {
    #[schemars(
        description = "Optional workspace ID (defaults to the active workspace bound to this MCP session)"
    )]
    #[serde(default)]
    workspace_id: Option<Uuid>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct McpPreviewTargetRequest {
    #[schemars(
        description = "Element ref from preview_snapshot (e.g. 'e4') or CSS selector (e.g. 'button[type=submit]')"
    )]
    target: String,
    #[schemars(description = "Optional workspace ID")]
    #[serde(default)]
    workspace_id: Option<Uuid>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct McpPreviewTypeRequest {
    #[schemars(description = "Element ref from preview_snapshot (e.g. 'e2') or CSS selector")]
    target: String,
    #[schemars(description = "Text to type into the focused element")]
    text: String,
    #[schemars(description = "Press Enter after typing")]
    #[serde(default)]
    submit: Option<bool>,
    #[schemars(description = "Optional workspace ID")]
    #[serde(default)]
    workspace_id: Option<Uuid>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct McpPreviewKeyRequest {
    #[schemars(
        description = "Key name to press (e.g. 'Enter', 'Escape', 'Tab', 'Backspace', 'ArrowDown', 'ArrowUp')"
    )]
    key: String,
    #[schemars(description = "Optional workspace ID")]
    #[serde(default)]
    workspace_id: Option<Uuid>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct McpPreviewScrollRequest {
    #[schemars(description = "Vertical scroll delta in pixels (positive = down, negative = up)")]
    delta_y: f64,
    #[schemars(description = "Horizontal scroll delta in pixels")]
    #[serde(default)]
    delta_x: Option<f64>,
    #[schemars(description = "Optional element ref or CSS selector to scroll over")]
    #[serde(default)]
    target: Option<String>,
    #[schemars(description = "Optional workspace ID")]
    #[serde(default)]
    workspace_id: Option<Uuid>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct McpPreviewLogsRequest {
    #[schemars(description = "Clear buffered entries after reading")]
    #[serde(default)]
    clear: Option<bool>,
    #[schemars(description = "Optional workspace ID")]
    #[serde(default)]
    workspace_id: Option<Uuid>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct McpPreviewEvalRequest {
    #[schemars(description = "JavaScript expression to evaluate in the preview page context")]
    expression: String,
    #[schemars(description = "Optional workspace ID")]
    #[serde(default)]
    workspace_id: Option<Uuid>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct McpPreviewScreenshotRequest {
    #[schemars(
        description = "Optional PNG filename to save under the workspace artifacts directory (e.g. 'login-after.png')"
    )]
    #[serde(default)]
    filename: Option<String>,
    #[schemars(
        description = "Capture the full scrollable page instead of only the visible viewport"
    )]
    #[serde(default)]
    full_page: Option<bool>,
    #[schemars(description = "Optional workspace ID")]
    #[serde(default)]
    workspace_id: Option<Uuid>,
}

impl McpServer {
    async fn call_preview_rpc(
        &self,
        workspace_id: Option<Uuid>,
        payload: serde_json::Value,
    ) -> ToolCallResult {
        let ws_id = match self.resolve_preview_workspace_id(workspace_id) {
            Ok(id) => id,
            Err(e) => return Ok(McpServer::tool_error(e)),
        };
        let url = self.url(&format!("/api/workspaces/{ws_id}/browser/rpc"));
        let val: serde_json::Value =
            match self.send_json(self.client.post(&url).json(&payload)).await {
                Ok(v) => v,
                Err(e) => return Ok(McpServer::tool_error(e)),
            };
        Ok(CallToolResult::success(vec![rmcp::model::Content::text(
            serde_json::to_string_pretty(&val)
                .unwrap_or_else(|_| "Failed to serialize preview response".to_string()),
        )]))
    }
}

#[tool_router(router = preview_tools_router, vis = "pub(super)")]
impl McpServer {
    #[tool(
        description = "Open or navigate to a live URL or artifact:// HTML mockup inside the HiveKanban workspace Chromium CDP Preview Browser."
    )]
    async fn preview_open(
        &self,
        rmcp::handler::server::wrapper::Parameters(req): rmcp::handler::server::wrapper::Parameters<
            McpPreviewOpenRequest,
        >,
    ) -> ToolCallResult {
        self.call_preview_rpc(
            req.workspace_id,
            serde_json::json!({
                "action": "open",
                "url": req.url,
                "mobile": req.mobile,
                "width": req.width,
                "height": req.height,
            }),
        )
        .await
    }

    #[tool(
        description = "Resize or reset the Preview Browser viewport dimensions (e.g. 1440x900 desktop, 768x1024 tablet, 390x844 mobile, or reset=true) without reloading the current page."
    )]
    async fn preview_resize(
        &self,
        rmcp::handler::server::wrapper::Parameters(req): rmcp::handler::server::wrapper::Parameters<
            McpPreviewResizeRequest,
        >,
    ) -> ToolCallResult {
        self.call_preview_rpc(
            req.workspace_id,
            serde_json::json!({
                "action": "resize",
                "width": req.width,
                "height": req.height,
                "mobile": req.mobile,
                "reset": req.reset.unwrap_or(false),
            }),
        )
        .await
    }

    #[tool(
        description = "Capture interactive DOM elements with compact refs (e1, e2, ...) and coordinates from the Preview Browser."
    )]
    async fn preview_snapshot(
        &self,
        rmcp::handler::server::wrapper::Parameters(req): rmcp::handler::server::wrapper::Parameters<
            McpPreviewWorkspaceRequest,
        >,
    ) -> ToolCallResult {
        self.call_preview_rpc(
            req.workspace_id,
            serde_json::json!({ "action": "snapshot" }),
        )
        .await
    }

    #[tool(
        description = "Click an interactive element in the Preview Browser using its ref (e.g. 'e4') or a CSS selector."
    )]
    async fn preview_click(
        &self,
        rmcp::handler::server::wrapper::Parameters(req): rmcp::handler::server::wrapper::Parameters<
            McpPreviewTargetRequest,
        >,
    ) -> ToolCallResult {
        self.call_preview_rpc(
            req.workspace_id,
            serde_json::json!({ "action": "click", "target": req.target }),
        )
        .await
    }

    #[tool(
        description = "Hover over an element in the Preview Browser using its ref (e.g. 'e4') or a CSS selector."
    )]
    async fn preview_hover(
        &self,
        rmcp::handler::server::wrapper::Parameters(req): rmcp::handler::server::wrapper::Parameters<
            McpPreviewTargetRequest,
        >,
    ) -> ToolCallResult {
        self.call_preview_rpc(
            req.workspace_id,
            serde_json::json!({ "action": "hover", "target": req.target }),
        )
        .await
    }

    #[tool(
        description = "Focus an input/textarea by ref or CSS selector and type text via CDP Input.insertText."
    )]
    async fn preview_type(
        &self,
        rmcp::handler::server::wrapper::Parameters(req): rmcp::handler::server::wrapper::Parameters<
            McpPreviewTypeRequest,
        >,
    ) -> ToolCallResult {
        self.call_preview_rpc(
            req.workspace_id,
            serde_json::json!({
                "action": "type",
                "target": req.target,
                "text": req.text,
                "submit": req.submit.unwrap_or(false),
            }),
        )
        .await
    }

    #[tool(description = "Press a keyboard key (e.g. Enter, Escape, Tab) in the Preview Browser.")]
    async fn preview_press_key(
        &self,
        rmcp::handler::server::wrapper::Parameters(req): rmcp::handler::server::wrapper::Parameters<
            McpPreviewKeyRequest,
        >,
    ) -> ToolCallResult {
        self.call_preview_rpc(
            req.workspace_id,
            serde_json::json!({ "action": "press_key", "key": req.key }),
        )
        .await
    }

    #[tool(description = "Scroll the Preview Browser viewport or a target element.")]
    async fn preview_scroll(
        &self,
        rmcp::handler::server::wrapper::Parameters(req): rmcp::handler::server::wrapper::Parameters<
            McpPreviewScrollRequest,
        >,
    ) -> ToolCallResult {
        self.call_preview_rpc(
            req.workspace_id,
            serde_json::json!({
                "action": "scroll",
                "delta_x": req.delta_x.unwrap_or(0.0),
                "delta_y": req.delta_y,
                "target": req.target,
            }),
        )
        .await
    }

    #[tool(
        description = "Read buffered browser console logs and runtime exceptions from the Preview Browser."
    )]
    async fn preview_console(
        &self,
        rmcp::handler::server::wrapper::Parameters(req): rmcp::handler::server::wrapper::Parameters<
            McpPreviewLogsRequest,
        >,
    ) -> ToolCallResult {
        self.call_preview_rpc(
            req.workspace_id,
            serde_json::json!({
                "action": "console",
                "clear": req.clear.unwrap_or(false),
            }),
        )
        .await
    }

    #[tool(
        description = "Read failed network requests and HTTP 4xx/5xx responses observed in the Preview Browser."
    )]
    async fn preview_network(
        &self,
        rmcp::handler::server::wrapper::Parameters(req): rmcp::handler::server::wrapper::Parameters<
            McpPreviewLogsRequest,
        >,
    ) -> ToolCallResult {
        self.call_preview_rpc(
            req.workspace_id,
            serde_json::json!({
                "action": "network",
                "clear": req.clear.unwrap_or(false),
            }),
        )
        .await
    }

    #[tool(description = "Evaluate a JavaScript expression in the Preview Browser page context.")]
    async fn preview_eval(
        &self,
        rmcp::handler::server::wrapper::Parameters(req): rmcp::handler::server::wrapper::Parameters<
            McpPreviewEvalRequest,
        >,
    ) -> ToolCallResult {
        self.call_preview_rpc(
            req.workspace_id,
            serde_json::json!({
                "action": "eval",
                "expression": req.expression,
            }),
        )
        .await
    }

    #[tool(
        description = "Capture a real PNG screenshot of the Preview Browser into $HIVEKANBAN_ARTIFACTS_DIR and return its absolute `path` so you can visually inspect it with your file-reading tool."
    )]
    async fn preview_screenshot(
        &self,
        rmcp::handler::server::wrapper::Parameters(req): rmcp::handler::server::wrapper::Parameters<
            McpPreviewScreenshotRequest,
        >,
    ) -> ToolCallResult {
        self.call_preview_rpc(
            req.workspace_id,
            serde_json::json!({
                "action": "screenshot",
                "filename": req.filename,
                "full_page": req.full_page.unwrap_or(false),
            }),
        )
        .await
    }
}
