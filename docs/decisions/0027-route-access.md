# 0027. Every route says who may call it

- Status: Accepted
- Date: 2026-12-27

## Context

A route is protected when somebody adds a guard to its method, its controller or the app. When nobody does, the route is open, and nothing shows it: the types are right, the tests pass, and `vibejs check` is clean. It is the mistake with the highest cost that an API can have, and it looks the same as a route that is open on purpose. The server cannot tell the two apart, because the contract does not say what was meant.

## Decision

- `RouteDef` has the required field `access`: `'public'`, or a name that the app chooses, such as `'user'`. A route without it is a type error. There is no default for a contract or an app, because a route that is added later would get it without a decision.
- A guard class names the access it grants with `static access`, a string or a list. A route that is not public needs such a guard on the method, on the controller or in `AppOptions.guards`. Any other guard, such as a rate limit, does not count.
- The server checks both when it starts, before it constructs anything: VIBE9308 for a route without `access` (code that was not type-checked) and VIBE9309 for a route without its guard. `inspect()` does the same, so `vibejs check`, `routes`, `di` and the tests report it too.
- A public route with a guard of its own that grants an access is VIBE9313. Either the contract or the guard is wrong, and a guard that lets everyone pass on a public route would hide it. A guard of a controller with other routes, and a guard of the app, may see public routes.
- `vibejs generate resource` needs `--access`. Without it the command fails with VIBE8003, and the suggested command uses `user`, never `public`.
- `routes --json` and the MCP tool `get_routes` show the access of each route.

## Consequences

- This breaks every contract and is part of 0.2. A codemod in the CLI package adds a given `access` to the routes of the files it gets. It cannot decide the value.
- A test that builds one module must pass the guards of the app when they protect its routes, for example with `...appOptions`.
- The check proves that the guard is there, not that it is right. It does not find a guard whose `canActivate()` always returns `true`, a `static access` on the wrong class, a wrong `'public'`, a missing check of who owns a record, or a guard that keeps everyone out of a public route.
- A route name that no guard grants is found, so a typo such as `'usr'` is an error.

## Alternatives considered

- **A default per contract:** less to write, but a new route gets it silently, which is the mistake this decision is about.
- **Any guard is enough:** no change to guards, but a rate limit would count as protection.
- **A lint rule for routes without a guard:** it cannot know which routes are open on purpose, so it needs the same declaration, in a second place.
- **Metadata on the handler, such as `@Public()`:** the client, the docs and the reader of the contract would not see it, and a forgotten decorator still needs a default.
