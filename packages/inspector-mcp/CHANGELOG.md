# Changelog

## [0.1.0] - _unreleased_

### Added
- First version: an MCP server that looks inside a running melonJS game through the query API of `@melonjs/inspector-plugin`. It opens the game in a browser it drives and gives a coding assistant sixteen tools: `open_game`, `game_overview`, `scene_tree`, `find_nodes`, `inspect_node`, `nodes_at`, `game_events`, `game_assets`, `game_performance`, `monitor_game`, `press_keys`, `click_game`, `wait`, `screenshot`, `console_messages` and `close_game`
- `--headed` shows the browser; `--browser`, `--channel` and `MELONJS_INSPECTOR_BROWSER` choose it
- `GameSession`, for the same from a script or a test, without MCP
