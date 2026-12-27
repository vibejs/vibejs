---
'@usevibejs/contract': minor
'@usevibejs/server': minor
'@usevibejs/ui': minor
'@usevibejs/cli': minor
'create-vibejs': minor
---

**Breaking:** a route that changes data names the reads that it makes stale. `post`, `put`, `patch` and `del` routes have the required field `invalidates`: keys of GET routes in the same contract, routes of another contract such as `projects.get`, or `[]`. A missing or wrong list is a type error, and `defineContract()` throws VIBE9006 or VIBE9007. After a successful call, `useAsync()` runs again when its function called one of these routes with its `signal`, so pages no longer need `refresh()` after a change. A call without the signal warns VIBE7302 in development. The client's calls have `route`, and those of GET routes `onStale(listener)`, for query libraries. `vibejs routes --json` and the MCP tool `get_routes` show `invalidates`, and `vibejs generate resource` writes it. The script in the guide "Migrating to 0.2" adds an empty list to decide.
