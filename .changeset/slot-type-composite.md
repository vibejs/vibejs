---
'@usevibejs/language-tools': patch
---

Fix `vibejs check` for a component with a `<slot>` and no `defineSlots()`. In a project with `composite: true`, which new apps have, it failed with `TS4078` and no line number.
