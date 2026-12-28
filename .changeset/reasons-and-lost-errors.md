---
'@usevibejs/cli': minor
---

`vibejs check` asks for a reason next to a setting that is weaker than the default (VIBE8717), such as `httpOnly: false`, a secret with a default value or an app that listens without `enableShutdownHooks()`. It reports an error that nobody learns of (VIBE8718), such as `ctx.fail()` inside a `try` with its own `catch`, or the body of a `fetch()` that is read without a look at `ok`. VIBE8706 also reports a method named like a lifecycle hook that the server does not know.
