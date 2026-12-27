---
'@usevibejs/server': patch
---

- Accept a single value for an array in the query. `?tags=a` got a 400 when the schema had no JSON Schema, which is every valibot schema and a zod schema with a date.
- Run the lifecycle hooks of the guards, interceptors and filters in `AppOptions`.
- Answer a `Response` that a handler returns a second time with a problem, and log it. It was an empty 500 without a log.
