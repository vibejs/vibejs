---
'@usevibejs/cli': minor
---

`vibejs check` reports what a component or a composable starts and never stops as VIBE8720: an interval, a listener on `window` or `document`, an observer of the document, a `WebSocket` and the like. It also reports a watcher whose old timer still fires or whose old answer can replace the new one, and an `onMounted()` that loads by a prop.
