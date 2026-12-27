---
'@usevibejs/contract': minor
'@usevibejs/server': minor
'@usevibejs/cli': minor
'create-vibejs': minor
---

**Breaking:** every route says who may call it. A route definition has the required field `access`: `'public'`, or a name such as `'user'`. A route that is not public needs a guard that grants the name with `static access`, on the method, on the controller or in `AppOptions.guards`. The server does not start, and `vibejs check` fails, for a route without `access` (VIBE9308) or without its guard (VIBE9309). `ctx.route.def.access` tells a guard who may call the route. `vibejs routes --json` and the MCP tool `get_routes` show the access, and `vibejs generate resource` needs `--access <public|name>`. The guide "Migrating to 0.2" shows the script that updates contracts.
