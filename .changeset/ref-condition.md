---
'@usevibejs/cli': minor
---

`vibejs check` reports a condition on a ref object, such as `v-if="users.loading"` after `const users = useAsync(load)`, as VIBE8708. Such a condition always has the same result.
