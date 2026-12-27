---
'@usevibejs/ui': patch
---

`createApp()` takes the props of its root component: `createApp(List, { items: ['a'] })` compiles when `List.vibe` has a required prop, and a missing or wrong prop is a type error.
