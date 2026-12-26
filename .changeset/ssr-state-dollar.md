---
'@usevibejs/ui': patch
---

`renderToStringAsync()` without a `template` writes a `state` that contains `$'`, `$&` or `$$` as it is. These were expanded into parts of the page, which broke the JSON or changed the value.
