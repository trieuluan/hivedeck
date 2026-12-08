use std::collections::HashMap;

use chrono::{DateTime, Utc};
use executors::actions::ExecutorActionType;
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, SqlitePool};
use thiserror::Error;
use ts_rs::TS;
use uuid::Uuid;

use super::execution_process::ExecutorActionField;

pub const MAX_CHAINED_WAKEUPS: i64 = 12;
pub const MIN_WAKEUP_DELAY_SECS: i64 = 10;
pub const MAX_WAKEUP_DELAY_SECS: i64 = 86_400;
pub const MAX_WAKEUP_REASON_CHARS: usize = 500;
pub const SCHEDULED_WAKEUP_MARKER: &str = "<!-- hivekanban:scheduled-wakeup -->";

#[derive(Debug, Error)]
pub enum SessionWakeupError {
    #[error(transparent)]
    Database(#[from] sqlx::Error),
    #[error("Scheduled wake-up not found")]
    NotFound,
    #[error("Validation error: {0}")]
    Validation(String),
    #[error(
        "Maximum consecutive auto-wakeup limit ({0}) reached without owner interaction; summarize your current findings and ask the owner before scheduling more wait cycles."
    )]
    ChainLimitReached(i64),
    #[error("Wake-up is not pending (current status: {0})")]
    InvalidState(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "TEXT", rename_all = "snake_case")]
pub enum SessionWakeupStatus {
    Pending,
    Firing,
    Fired,
    Cancelled,
    Superseded,
    Failed,
}

impl SessionWakeupStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Firing => "firing",
            Self::Fired => "fired",
            Self::Cancelled => "cancelled",
            Self::Superseded => "superseded",
            Self::Failed => "failed",
        }
    }
}

#[derive(Debug, Clone, FromRow, Serialize, Deserialize, TS)]
pub struct SessionWakeup {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub session_id: Uuid,
    pub scheduled_at: DateTime<Utc>,
    pub wake_at: DateTime<Utc>,
    pub delay_seconds: i64,
    pub reason: String,
    pub status: SessionWakeupStatus,
    pub chained_hop: i64,
    pub created_at: DateTime<Utc>,
    pub fired_at: Option<DateTime<Utc>>,
    pub cancelled_at: Option<DateTime<Utc>>,
    pub error: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ScheduleWakeupInput {
    pub workspace_id: Uuid,
    pub session_id: Uuid,
    pub scheduled_at: DateTime<Utc>,
    pub wake_at: DateTime<Utc>,
    pub delay_seconds: i64,
    pub reason: String,
    pub replace_existing: bool,
}

fn extract_prompt_from_action_field(field: &ExecutorActionField) -> Option<&str> {
    match field {
        ExecutorActionField::ExecutorAction(action) => match action.typ() {
            ExecutorActionType::CodingAgentInitialRequest(req) => Some(req.prompt.as_str()),
            ExecutorActionType::CodingAgentFollowUpRequest(req) => Some(req.prompt.as_str()),
            _ => None,
        },
        ExecutorActionField::Other(value) => value.get("prompt").and_then(|v| v.as_str()),
    }
}

/// Counts consecutive recent `CodingAgent` turns on `session_id` that were
/// initiated by the wake-up scheduler (`SCHEDULED_WAKEUP_MARKER`). Stops at
/// the first non-wakeup turn (e.g. an owner message or kickoff), so owner
/// interaction automatically resets the chain counter to zero.
pub async fn count_consecutive_auto_wakeup_turns(
    pool: &SqlitePool,
    session_id: Uuid,
) -> Result<i64, sqlx::Error> {
    let rows: Vec<(sqlx::types::Json<ExecutorActionField>,)> = sqlx::query_as(
        "SELECT executor_action
         FROM execution_processes
         WHERE session_id = ?1
           AND run_reason = 'codingagent'
           AND dropped = FALSE
         ORDER BY created_at DESC, rowid DESC
         LIMIT 20",
    )
    .bind(session_id)
    .fetch_all(pool)
    .await?;

    let mut consecutive = 0i64;
    for (action_json,) in rows {
        let Some(prompt) = extract_prompt_from_action_field(&action_json.0) else {
            break;
        };
        if prompt.trim_start().starts_with(SCHEDULED_WAKEUP_MARKER) {
            consecutive += 1;
        } else {
            break;
        }
    }
    Ok(consecutive)
}

impl SessionWakeup {
    /// Schedules a new pending wake-up for `session_id`, validating bounds and
    /// consecutive auto-wakeup hop limits.
    pub async fn schedule(
        pool: &SqlitePool,
        input: ScheduleWakeupInput,
    ) -> Result<Self, SessionWakeupError> {
        if input.delay_seconds < MIN_WAKEUP_DELAY_SECS
            || input.delay_seconds > MAX_WAKEUP_DELAY_SECS
        {
            return Err(SessionWakeupError::Validation(format!(
                "Wake-up delay must be between {MIN_WAKEUP_DELAY_SECS}s and {MAX_WAKEUP_DELAY_SECS}s (got {}s).",
                input.delay_seconds
            )));
        }

        let trimmed_reason = input.reason.trim();
        if trimmed_reason.is_empty() {
            return Err(SessionWakeupError::Validation(
                "reason must not be empty.".to_string(),
            ));
        }
        let reason: String = trimmed_reason
            .chars()
            .take(MAX_WAKEUP_REASON_CHARS)
            .collect();

        let consecutive = count_consecutive_auto_wakeup_turns(pool, input.session_id).await?;
        if consecutive >= MAX_CHAINED_WAKEUPS {
            return Err(SessionWakeupError::ChainLimitReached(MAX_CHAINED_WAKEUPS));
        }
        let chained_hop = consecutive + 1;

        let mut tx = pool.begin().await?;
        if input.replace_existing {
            sqlx::query(
                "UPDATE session_wakeups
                 SET status = 'superseded', cancelled_at = ?2
                 WHERE session_id = ?1 AND status = 'pending'",
            )
            .bind(input.session_id)
            .bind(input.scheduled_at)
            .execute(&mut *tx)
            .await?;
        }

        let id = Uuid::new_v4();
        let row = sqlx::query_as::<_, Self>(
            "INSERT INTO session_wakeups (
                id, workspace_id, session_id, scheduled_at, wake_at,
                delay_seconds, reason, status, chained_hop
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', ?8)
             RETURNING id, workspace_id, session_id, scheduled_at, wake_at,
                       delay_seconds, reason, status, chained_hop, created_at,
                       fired_at, cancelled_at, error",
        )
        .bind(id)
        .bind(input.workspace_id)
        .bind(input.session_id)
        .bind(input.scheduled_at)
        .bind(input.wake_at)
        .bind(input.delay_seconds)
        .bind(reason)
        .bind(chained_hop)
        .fetch_one(&mut *tx)
        .await?;

        tx.commit().await?;
        Ok(row)
    }

    pub async fn find_by_id(pool: &SqlitePool, id: Uuid) -> Result<Option<Self>, sqlx::Error> {
        sqlx::query_as::<_, Self>(
            "SELECT id, workspace_id, session_id, scheduled_at, wake_at,
                    delay_seconds, reason, status, chained_hop, created_at,
                    fired_at, cancelled_at, error
             FROM session_wakeups
             WHERE id = ?1",
        )
        .bind(id)
        .fetch_optional(pool)
        .await
    }

    pub async fn find_pending_for_session(
        pool: &SqlitePool,
        session_id: Uuid,
    ) -> Result<Option<Self>, sqlx::Error> {
        sqlx::query_as::<_, Self>(
            "SELECT id, workspace_id, session_id, scheduled_at, wake_at,
                    delay_seconds, reason, status, chained_hop, created_at,
                    fired_at, cancelled_at, error
             FROM session_wakeups
             WHERE session_id = ?1 AND status = 'pending'
             ORDER BY wake_at ASC, created_at DESC
             LIMIT 1",
        )
        .bind(session_id)
        .fetch_optional(pool)
        .await
    }

    pub async fn list_for_session(
        pool: &SqlitePool,
        session_id: Uuid,
        include_history: bool,
    ) -> Result<(Option<Self>, Vec<Self>), sqlx::Error> {
        let pending = Self::find_pending_for_session(pool, session_id).await?;
        let history = if include_history {
            sqlx::query_as::<_, Self>(
                "SELECT id, workspace_id, session_id, scheduled_at, wake_at,
                        delay_seconds, reason, status, chained_hop, created_at,
                        fired_at, cancelled_at, error
                 FROM session_wakeups
                 WHERE session_id = ?1 AND status != 'pending'
                 ORDER BY created_at DESC
                 LIMIT 20",
            )
            .bind(session_id)
            .fetch_all(pool)
            .await?
        } else {
            Vec::new()
        };
        Ok((pending, history))
    }

    /// Returns the earliest pending wake-up per non-archived (or archived) workspace.
    pub async fn find_pending_by_workspaces(
        pool: &SqlitePool,
        archived: bool,
    ) -> Result<HashMap<Uuid, Self>, sqlx::Error> {
        let rows = sqlx::query_as::<_, Self>(
            "SELECT sw.id, sw.workspace_id, sw.session_id, sw.scheduled_at, sw.wake_at,
                    sw.delay_seconds, sw.reason, sw.status, sw.chained_hop, sw.created_at,
                    sw.fired_at, sw.cancelled_at, sw.error
             FROM session_wakeups sw
             JOIN workspaces w ON w.id = sw.workspace_id
             WHERE w.archived = ?1 AND sw.status = 'pending'
             ORDER BY sw.wake_at ASC",
        )
        .bind(archived)
        .fetch_all(pool)
        .await?;

        let mut map = HashMap::new();
        for row in rows {
            map.entry(row.workspace_id).or_insert(row);
        }
        Ok(map)
    }

    pub async fn cancel_by_id(pool: &SqlitePool, id: Uuid) -> Result<Self, SessionWakeupError> {
        let now = Utc::now();
        if let Some(updated) = sqlx::query_as::<_, Self>(
            "UPDATE session_wakeups
             SET status = 'cancelled', cancelled_at = ?2
             WHERE id = ?1 AND status = 'pending'
             RETURNING id, workspace_id, session_id, scheduled_at, wake_at,
                       delay_seconds, reason, status, chained_hop, created_at,
                       fired_at, cancelled_at, error",
        )
        .bind(id)
        .bind(now)
        .fetch_optional(pool)
        .await?
        {
            return Ok(updated);
        }

        match Self::find_by_id(pool, id).await? {
            Some(existing) => Err(SessionWakeupError::InvalidState(
                existing.status.as_str().to_string(),
            )),
            None => Err(SessionWakeupError::NotFound),
        }
    }

    pub async fn cancel_all_pending_for_session(
        pool: &SqlitePool,
        session_id: Uuid,
    ) -> Result<u64, sqlx::Error> {
        let res = sqlx::query(
            "UPDATE session_wakeups
             SET status = 'cancelled', cancelled_at = ?2
             WHERE session_id = ?1 AND status = 'pending'",
        )
        .bind(session_id)
        .bind(Utc::now())
        .execute(pool)
        .await?;
        Ok(res.rows_affected())
    }

    pub async fn cancel_all_pending_for_workspace(
        pool: &SqlitePool,
        workspace_id: Uuid,
    ) -> Result<u64, sqlx::Error> {
        let res = sqlx::query(
            "UPDATE session_wakeups
             SET status = 'cancelled', cancelled_at = ?2
             WHERE workspace_id = ?1 AND status = 'pending'",
        )
        .bind(workspace_id)
        .bind(Utc::now())
        .execute(pool)
        .await?;
        Ok(res.rows_affected())
    }

    pub async fn recover_interrupted_firing(pool: &SqlitePool) -> Result<u64, sqlx::Error> {
        let res = sqlx::query(
            "UPDATE session_wakeups
             SET status = 'pending'
             WHERE status = 'firing'",
        )
        .execute(pool)
        .await?;
        Ok(res.rows_affected())
    }

    pub async fn list_due_pending(
        pool: &SqlitePool,
        now: DateTime<Utc>,
    ) -> Result<Vec<Self>, sqlx::Error> {
        sqlx::query_as::<_, Self>(
            "SELECT id, workspace_id, session_id, scheduled_at, wake_at,
                    delay_seconds, reason, status, chained_hop, created_at,
                    fired_at, cancelled_at, error
             FROM session_wakeups
             WHERE status = 'pending' AND datetime(wake_at) <= datetime(?1)
             ORDER BY wake_at ASC",
        )
        .bind(now)
        .fetch_all(pool)
        .await
    }

    pub async fn claim_for_firing(pool: &SqlitePool, id: Uuid) -> Result<bool, sqlx::Error> {
        let res = sqlx::query(
            "UPDATE session_wakeups
             SET status = 'firing'
             WHERE id = ?1 AND status = 'pending'",
        )
        .bind(id)
        .execute(pool)
        .await?;
        Ok(res.rows_affected() == 1)
    }

    pub async fn requeue_pending(pool: &SqlitePool, id: Uuid) -> Result<(), sqlx::Error> {
        sqlx::query(
            "UPDATE session_wakeups
             SET status = 'pending'
             WHERE id = ?1 AND status = 'firing'",
        )
        .bind(id)
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn mark_fired(
        pool: &SqlitePool,
        id: Uuid,
        fired_at: DateTime<Utc>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "UPDATE session_wakeups
             SET status = 'fired', fired_at = ?2, error = NULL
             WHERE id = ?1",
        )
        .bind(id)
        .bind(fired_at)
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn mark_failed(pool: &SqlitePool, id: Uuid, error: &str) -> Result<(), sqlx::Error> {
        sqlx::query(
            "UPDATE session_wakeups
             SET status = 'failed', error = ?2
             WHERE id = ?1",
        )
        .bind(id)
        .bind(error)
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn set_wake_at_now(
        pool: &SqlitePool,
        id: Uuid,
        now: DateTime<Utc>,
    ) -> Result<Self, SessionWakeupError> {
        if let Some(row) = sqlx::query_as::<_, Self>(
            "UPDATE session_wakeups
             SET wake_at = ?2
             WHERE id = ?1 AND status = 'pending'
             RETURNING id, workspace_id, session_id, scheduled_at, wake_at,
                       delay_seconds, reason, status, chained_hop, created_at,
                       fired_at, cancelled_at, error",
        )
        .bind(id)
        .bind(now)
        .fetch_optional(pool)
        .await?
        {
            return Ok(row);
        }
        match Self::find_by_id(pool, id).await? {
            Some(existing) => Err(SessionWakeupError::InvalidState(
                existing.status.as_str().to_string(),
            )),
            None => Err(SessionWakeupError::NotFound),
        }
    }
}

#[cfg(test)]
mod tests {
    use chrono::Duration;
    use executors::actions::{
        ExecutorAction, ExecutorActionType, coding_agent_follow_up::CodingAgentFollowUpRequest,
    };
    use sqlx::{SqlitePool, sqlite::SqlitePoolOptions};
    use uuid::Uuid;

    use super::{
        MAX_CHAINED_WAKEUPS, SCHEDULED_WAKEUP_MARKER, ScheduleWakeupInput, SessionWakeup,
        SessionWakeupError, SessionWakeupStatus,
    };
    use crate::models::{
        execution_process::{
            CreateExecutionProcess, ExecutionProcess, ExecutionProcessRunReason,
            ExecutionProcessStatus,
        },
        session::{CreateSession, Session},
        workspace::{CreateWorkspace, Workspace},
    };

    async fn pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    async fn create_session_fixture(pool: &SqlitePool) -> (Uuid, Uuid) {
        let ws = Workspace::create(
            pool,
            &CreateWorkspace {
                branch: "feat/wakeup".to_string(),
                name: Some("Wakeup ws".to_string()),
                kind: None,
            },
            Uuid::new_v4(),
        )
        .await
        .unwrap();
        let session = Session::create(
            pool,
            &CreateSession {
                executor: Some("CLAUDE_CODE".to_string()),
                name: None,
            },
            Uuid::new_v4(),
            ws.id,
        )
        .await
        .unwrap();
        (ws.id, session.id)
    }

    async fn insert_turn(pool: &SqlitePool, session_id: Uuid, prompt: &str) {
        let action = ExecutorAction::new(
            ExecutorActionType::CodingAgentFollowUpRequest(CodingAgentFollowUpRequest {
                prompt: prompt.to_string(),
                session_id: "claude-s1".to_string(),
                reset_to_message_id: None,
                executor_config: executors::profile::ExecutorConfig::new(
                    executors::executors::BaseCodingAgent::ClaudeCode,
                ),
                working_dir: None,
                interactive: None,
            }),
            None,
        );
        let ep = ExecutionProcess::create(
            pool,
            &CreateExecutionProcess {
                session_id,
                executor_action: action,
                run_reason: ExecutionProcessRunReason::CodingAgent,
            },
            Uuid::new_v4(),
            &[],
        )
        .await
        .unwrap();
        ExecutionProcess::update_completion(
            pool,
            ep.id,
            ExecutionProcessStatus::Completed,
            Some(0),
        )
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn schedule_replace_existing_supersedes_prior_pending() {
        let pool = pool().await;
        let (ws_id, session_id) = create_session_fixture(&pool).await;
        let now = chrono::Utc::now();

        let first = SessionWakeup::schedule(
            &pool,
            ScheduleWakeupInput {
                workspace_id: ws_id,
                session_id,
                scheduled_at: now,
                wake_at: now + Duration::seconds(120),
                delay_seconds: 120,
                reason: "First wait".to_string(),
                replace_existing: true,
            },
        )
        .await
        .unwrap();
        assert_eq!(first.status, SessionWakeupStatus::Pending);
        assert_eq!(first.chained_hop, 1);

        let second = SessionWakeup::schedule(
            &pool,
            ScheduleWakeupInput {
                workspace_id: ws_id,
                session_id,
                scheduled_at: now + Duration::seconds(1),
                wake_at: now + Duration::seconds(600),
                delay_seconds: 600,
                reason: "Second wait".to_string(),
                replace_existing: true,
            },
        )
        .await
        .unwrap();
        assert_eq!(second.status, SessionWakeupStatus::Pending);

        let reloaded_first = SessionWakeup::find_by_id(&pool, first.id)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(reloaded_first.status, SessionWakeupStatus::Superseded);
    }

    #[tokio::test]
    async fn chained_hop_caps_at_max_and_resets_after_owner_turn() {
        let pool = pool().await;
        let (ws_id, session_id) = create_session_fixture(&pool).await;
        let now = chrono::Utc::now();

        for idx in 0..MAX_CHAINED_WAKEUPS {
            insert_turn(
                &pool,
                session_id,
                &format!(
                    "{SCHEDULED_WAKEUP_MARKER}\n[Scheduled Wake-up · {}/12]\nReason: check",
                    idx + 1
                ),
            )
            .await;
        }

        let err = SessionWakeup::schedule(
            &pool,
            ScheduleWakeupInput {
                workspace_id: ws_id,
                session_id,
                scheduled_at: now,
                wake_at: now + Duration::seconds(60),
                delay_seconds: 60,
                reason: "Too many hops".to_string(),
                replace_existing: true,
            },
        )
        .await
        .unwrap_err();
        assert!(matches!(
            err,
            SessionWakeupError::ChainLimitReached(MAX_CHAINED_WAKEUPS)
        ));

        // An owner-initiated message resets the consecutive auto-wakeup counter.
        insert_turn(&pool, session_id, "Thanks, keep watching one more candle.").await;
        let scheduled = SessionWakeup::schedule(
            &pool,
            ScheduleWakeupInput {
                workspace_id: ws_id,
                session_id,
                scheduled_at: now,
                wake_at: now + Duration::seconds(60),
                delay_seconds: 60,
                reason: "After owner message".to_string(),
                replace_existing: true,
            },
        )
        .await
        .unwrap();
        assert_eq!(scheduled.chained_hop, 1);
    }

    #[tokio::test]
    async fn claim_for_firing_and_recover_interrupted_work_atomically() {
        let pool = pool().await;
        let (ws_id, session_id) = create_session_fixture(&pool).await;
        let now = chrono::Utc::now();

        let w = SessionWakeup::schedule(
            &pool,
            ScheduleWakeupInput {
                workspace_id: ws_id,
                session_id,
                scheduled_at: now - Duration::seconds(120),
                wake_at: now - Duration::seconds(5),
                delay_seconds: 115,
                reason: "Due now".to_string(),
                replace_existing: true,
            },
        )
        .await
        .unwrap();

        let due = SessionWakeup::list_due_pending(&pool, now).await.unwrap();
        assert_eq!(due.len(), 1);
        assert_eq!(due[0].id, w.id);

        assert!(SessionWakeup::claim_for_firing(&pool, w.id).await.unwrap());
        assert!(!SessionWakeup::claim_for_firing(&pool, w.id).await.unwrap());

        assert_eq!(
            SessionWakeup::recover_interrupted_firing(&pool)
                .await
                .unwrap(),
            1
        );
        let recovered = SessionWakeup::find_by_id(&pool, w.id)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(recovered.status, SessionWakeupStatus::Pending);

        let cancelled = SessionWakeup::cancel_by_id(&pool, w.id).await.unwrap();
        assert_eq!(cancelled.status, SessionWakeupStatus::Cancelled);
    }
}
