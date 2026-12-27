---
'@usevibejs/contract': patch
---

When the `headers` function of `createClient()` throws or rejects, the call resolves with `{ ok: false }` and the code `NETWORK_ERROR`. Before, the call rejected.
