---
'@usevibejs/cli': minor
---

`vibejs check` reports code that the screen does not follow as VIBE8719: a plain `let` that the template shows and a function changes, a `computed()` that reads the clock, the storage or the window, a ref or prop that a loader reads only after its first `await`, a `watch()` without `deep` on an object whose fields change, a watcher that only fills an empty ref, and a script that writes the text of an element that the template fills.
