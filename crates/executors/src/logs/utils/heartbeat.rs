use json_patch::Patch;
use workspace_utils::msg_store::MsgStore;

use crate::logs::{
    NormalizedEntry, NormalizedEntryType,
    utils::{ConversationPatch, EntryIndexProvider},
};

/// Returns `true` when an event/record type name represents a stream keep-alive
/// or heartbeat frame carrying no user-facing content.
pub fn is_heartbeat_record_type(record_type: &str) -> bool {
    matches!(
        record_type.trim().to_ascii_lowercase().as_str(),
        "keep_alive"
            | "keep-alive"
            | "keepalive"
            | "heartbeat"
            | "ping"
            | "pong"
            | "server.heartbeat"
            | "server.connected"
            | "$/ping"
            | "$/heartbeat"
            | "notifications/ping"
            | "codex/event/keep_alive"
            | "codex/event/heartbeat"
    )
}

fn is_heartbeat_lookup<'a>(mut get: impl FnMut(&str) -> Option<&'a serde_json::Value>) -> bool {
    if get("type")
        .or_else(|| get("event"))
        .or_else(|| get("method"))
        .and_then(|v| v.as_str())
        .is_some_and(is_heartbeat_record_type)
    {
        return true;
    }

    get("heartbeat").and_then(|v| v.as_bool()) == Some(true)
        && get("message").is_none()
        && get("content").is_none()
}

/// Inspects an arbitrary JSON payload for known heartbeat / keep-alive markers
/// across CLI output protocols (`type`, `event`, `method`, or boolean flag).
pub fn is_heartbeat_json(val: &serde_json::Value) -> bool {
    is_heartbeat_lookup(|k| val.get(k))
}

/// Inspects a flattened JSON object map (`ClaudeJson::Unknown`) for heartbeat markers.
pub fn is_heartbeat_map<S: std::hash::BuildHasher>(
    map: &std::collections::HashMap<String, serde_json::Value, S>,
) -> bool {
    is_heartbeat_lookup(|k| map.get(k))
}

/// Maintains a single in-place `NormalizedEntryType::Heartbeat` slot per
/// normalizer instance so repeated keep-alive pings never bloat history.
#[derive(Debug, Default, Clone)]
pub struct HeartbeatTracker {
    entry_index: Option<usize>,
    count: u32,
}

impl HeartbeatTracker {
    /// Returns the total number of heartbeats recorded so far.
    pub fn count(&self) -> u32 {
        self.count
    }

    /// Produces an `add` patch on the first heartbeat and an in-place
    /// `replace` patch on the same index for every subsequent heartbeat.
    pub fn next_patch(&mut self, index_provider: &EntryIndexProvider) -> Patch {
        self.count = self.count.saturating_add(1);
        let entry = NormalizedEntry {
            timestamp: Some(chrono::Utc::now().to_rfc3339()),
            entry_type: NormalizedEntryType::Heartbeat { count: self.count },
            content: String::new(),
            metadata: None,
        };

        if let Some(idx) = self.entry_index {
            ConversationPatch::replace(idx, entry)
        } else {
            let idx = index_provider.next();
            self.entry_index = Some(idx);
            ConversationPatch::add_normalized_entry(idx, entry)
        }
    }

    /// Emits the next heartbeat patch directly onto `msg_store`.
    pub fn emit(&mut self, msg_store: &MsgStore, index_provider: &EntryIndexProvider) {
        msg_store.push_patch(self.next_patch(index_provider));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::logs::utils::patch::extract_normalized_entry_from_patch;

    #[test]
    fn recognizes_heartbeat_record_types_case_insensitively() {
        for name in [
            "keep_alive",
            "keep-alive",
            "KEEPALIVE",
            "heartbeat",
            "ping",
            "pong",
            "server.heartbeat",
            "server.connected",
            "$/ping",
            "$/heartbeat",
            "notifications/ping",
            "codex/event/keep_alive",
            "codex/event/heartbeat",
        ] {
            assert!(is_heartbeat_record_type(name), "{name} must match");
        }
        assert!(!is_heartbeat_record_type("assistant"));
        assert!(!is_heartbeat_record_type("tool_progress"));
    }

    #[test]
    fn recognizes_heartbeat_json_shapes() {
        assert!(is_heartbeat_json(
            &serde_json::json!({"type": "keep_alive"})
        ));
        assert!(is_heartbeat_json(
            &serde_json::json!({"event": "server.heartbeat"})
        ));
        assert!(is_heartbeat_json(&serde_json::json!({"method": "$/ping"})));
        assert!(is_heartbeat_json(&serde_json::json!({"heartbeat": true})));

        assert!(!is_heartbeat_json(&serde_json::json!({
            "heartbeat": true,
            "content": "still alive"
        })));
        assert!(!is_heartbeat_json(&serde_json::json!({
            "type": "assistant",
            "message": {"content": []}
        })));
    }

    #[test]
    fn tracker_adds_once_and_replaces_in_place() {
        let mut tracker = HeartbeatTracker::default();
        let idx = EntryIndexProvider::test_new();

        let p1 = tracker.next_patch(&idx);
        let p1_op = serde_json::to_value(&p1).unwrap()[0]["op"]
            .as_str()
            .unwrap()
            .to_string();
        assert_eq!(p1_op, "add");
        let (i1, e1) = extract_normalized_entry_from_patch(&p1).unwrap();
        assert!(matches!(
            e1.entry_type,
            NormalizedEntryType::Heartbeat { count: 1 }
        ));
        assert!(
            e1.timestamp
                .as_deref()
                .and_then(|ts| chrono::DateTime::parse_from_rfc3339(ts).ok())
                .is_some()
        );

        let p2 = tracker.next_patch(&idx);
        let p2_op = serde_json::to_value(&p2).unwrap()[0]["op"]
            .as_str()
            .unwrap()
            .to_string();
        assert_eq!(p2_op, "replace");
        let (i2, e2) = extract_normalized_entry_from_patch(&p2).unwrap();
        assert_eq!(i1, i2);
        assert!(matches!(
            e2.entry_type,
            NormalizedEntryType::Heartbeat { count: 2 }
        ));
        assert_eq!(tracker.count(), 2);
    }
}
