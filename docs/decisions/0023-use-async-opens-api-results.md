# 0023. `useAsync` opens API results

- Status: Accepted
- Date: 2026-12-27

## Context

`useAsync()` returned `data` and `error`, but with the typed client both outcomes were in `data`: a call resolves to `{ ok: true, data }` or `{ ok: false, error }` and never rejects. `error` stayed empty after an HTTP failure, so `<p v-if="error">` never showed one, and the code looked right. The pages read `data.value.data` and had to know which of the two errors to use.

A rule of `vibejs check` ([0013](0013-silent-error-rules.md)) can require that a component reads `error` only when `error` holds every failure.

## Decision

- When the function given to `useAsync()` resolves to an API result, `data` holds the response data and `error` the failure. The types say so: `error` is `ApiError<R> | undefined`.
- A failure clears `data`. A page then never shows the data of another request next to the failure, for example after the id in the route changed.
- `@usevibejs/ui` does not depend on `@usevibejs/contract`. It knows a result by its shape: `ok`, `response`, and `data` or `error`. A `Response` of `fetch` and an object with only `ok` stay as they are.
- Every other function behaves as before: `data` holds what it resolves to, `error` what it throws, and `data` stays when a later run fails.
- VIBE8702 reports a `useAsync()` whose `error` nothing reads.

## Consequences

- This breaks code that reads `data.value.ok`. TypeScript reports each place, and [Migrating to 0.2](../guides/migrating-to-0.2.md) shows the change.
- A function that returns an API result can still throw, for example for an empty path param. The exception is in `error` too, although the type names only the failures of the API.
- The `response` of a result is no longer available from `useAsync()`. A function that needs a header reads the result itself.

## Alternatives considered

- **Put the failure into `error` and keep the result in `data`.** Existing code would keep working, but `data` would be truthy after a failure, so `v-if="data"` would still be wrong.
- **A second function for API calls.** Both would exist next to each other, and the wrong choice would again be silent.
- **`error: ApiError<R> | Error`.** It is exact, but every template would have to narrow the type before it can show `error.code`.
- **Keep `data` after a failure.** A list would stay on screen when a refresh fails. After a change of the route it would show the wrong item, and `v-if="data"` before `v-else-if="error"` would hide the failure.
