---
'@usevibejs/server': patch
'@usevibejs/contract': patch
'@usevibejs/cli': patch
'create-vibejs': patch
---

- A handler, a middleware or an exception filter can return `fetch(upstream)` for a compressed answer: the headers of the encoded body are left out, because `fetch` has decoded it.
- The client does not send a `null` value in `query`, and a `null` path parameter fails with VIBE9091. Both were sent as the text `null`.
- `vibejs check` reports a failed test at the line that failed instead of the start of the test, with the whole message, the difference of a value that Vitest cuts, and the place of the throw when it is in another file.
- A second `vibejs dev` on a slow machine finds the first server instead of deleting its lock and starting a second one.
- `vibejs dev` logs a call of a server render to another origin, like the production server, and no longer fails when a Vite plugin logs a value that is not a string.
- The commands that `vibejs generate` suggests keep `--singular`.
- `create-vibejs --help` prints the usage.
