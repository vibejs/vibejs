---
'@usevibejs/cli': minor
---

`vibejs check` reports a value that setup reads once from a ref, a prop or the route and that the page uses later as VIBE8704, such as `const id = route.params.id`. Values that are meant to be the first ones are free: the argument of `ref()`, and names that start with `initial`, `default` or `original`.
