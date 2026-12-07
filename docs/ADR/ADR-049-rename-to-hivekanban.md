# ADR-049: Rename Product to HiveKanban + Legacy Data Compatibility

**Status**: Accepted  
**Date**: 2026-12-08  

## Context

`HiveDeck` collided directly with an existing commercial macOS multi-agent desktop application (`hivedeck.dev` / `hivedeck.app`) in the same problem space. Because this project is prepared for open-source distribution and accompanies `trieuluan/hiverouter` (`@trieuluan/hiverouter`), it needs a clean, collision-free brand and identifier set.

Checks on GitHub and npm showed `hivekanban` and `@trieuluan/hivekanban` have no competing product under that exact name.

## Decision

Rename the product to **HiveKanban** (wordmark `HIVE` + `KANBAN`) / **`hivekanban`** (package/binary/identifier slug), paired with a cohesive Honeycomb Hexagon + 3 Kanban columns icon in the HiveRouter amber-orange palette (`#F97815` -> `#C2590A` on `#141416`).

| What | Before | After |
|---|---|---|
| Display name | HiveDeck | HiveKanban |
| npm package + CLI bin | `hivedeck` | `hivekanban` |
| Binaries | `hivedeck-mcp`, `hivedeck-tui`, `hivedeck-telegram-bridge` | `hivekanban-mcp`, `hivekanban-tui`, `hivekanban-telegram-bridge` |
| Desktop App ID | `dev.hivedeck.app` | `dev.hivekanban.app` |
| App data dir (`ProjectDirs`) | `dev/hivedeck/hivedeck` | `dev/hivekanban/hivekanban` (falls back to `dev/hivedeck/hivedeck`) |
| Home dir | `~/.hivedeck[-dev]` | `~/.hivekanban[-dev]` (falls back to `~/.hivedeck[-dev]`) |
| Temp dir / port file | `$TMPDIR/hivedeck/hivedeck.port` | `$TMPDIR/hivekanban/hivekanban.port` |
| Env vars | `HIVEDECK_*` | `HIVEKANBAN_*` (falls back to `HIVEDECK_*`) |
| Agent commit identity | `HiveDeck <noreply@hivedeck.local>` | `HiveKanban <noreply@hivekanban.local>` |
| Repo / release URLs | `trieuluan/hivedeck` | `trieuluan/hivekanban` |

Deliberately kept:

- Historical `ADR-001` through `ADR-048`, `CHANGELOG.md`, `CONTEXT.md`.
- External Claude Code plugin `vibe-kanban-indie` (`ADR-025`).

## Backwards Compatibility & Consequences

- If `~/.hivekanban` (or `~/.hivekanban-dev`, `.hivekanban-workspaces`, or platform `ProjectDirs`) does not exist yet while the legacy `~/.hivedeck` equivalent already exists on disk, HiveKanban seamlessly continues using the existing directory so SQLite databases, Project Memory, Captain state, and active git worktrees keep working without manual migration.
- `HIVEDECK_ASSET_DIR`, `HIVEDECK_TELEGRAM_CONFIG`, legacy port files, artifact regexes, `extension_metadata` proposal keys, and Electron's `window.hivedeckDesktop` bridge remain accepted as fallbacks.
