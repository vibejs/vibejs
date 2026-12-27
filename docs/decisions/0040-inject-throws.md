# 0040. `inject()` throws without a provider

- Status: Accepted
- Date: 2026-12-27

## Context

`inject(key)` of `@usevibejs/ui` returned `undefined` and warned in development when nothing provides the key. Its type was `T | undefined`, so nearly every call was written `inject(API)!`. The `!` hid the mistake from TypeScript, and the page then failed later, at the first use of the value. The `inject()` of the server throws in the same case.

## Decision

- `inject(key)` throws VIBE5206 when nothing provides the key, in development and in production. Its type is `T`.
- Outside a setup and outside `app.runWithContext()` it throws VIBE5205.
- A second argument makes the value optional, also `null` and an explicit `undefined`: `inject(key, null)` has the type `T | null`. The number of arguments counts, not the value, because libraries pass `undefined` on purpose.
- Outside a setup, a call with a default returns the default and warns VIBE5205. Before, it returned `undefined` against its type.

## Consequences

- The error names the key and appears where the value is read. The component does not render, and the error handler of the app gets the error.
- Code that checks the result of `inject(key)` for `undefined` must pass a default ([Migrating to 0.2](../guides/migrating-to-0.2.md)). Neither TypeScript nor `vibejs check` reports it.
- `inject(key)!` stays valid.

## Alternatives considered

- **An option such as `{ optional: true }`, as on the server.** The second argument is the default already, so an object there would be ambiguous.
- **A rule that reports `inject(key)!`.** It would leave the wrong type in place.
