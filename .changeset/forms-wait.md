---
'@usevibejs/ui': minor
---

A form ignores the next submit while the promise of its `submit` handler runs, so a double click does not send twice. In development, VIBE5405 tells about a handler that is still pending after ten seconds.
