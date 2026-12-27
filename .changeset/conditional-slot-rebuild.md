---
'@usevibejs/compiler': patch
---

Keep the content of a slot under `v-if` while the result of its condition stays the same. It was rebuilt each time the condition was computed, so an input in it lost its text and focus.
