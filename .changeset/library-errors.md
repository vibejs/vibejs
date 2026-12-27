---
'@usevibejs/cli': minor
---

A library can register its own error codes: `"vibejs": { "errors": "./dist/errors.json" }` in its `package.json` names a JSON file with the message, the fixes and the docs link of each code. `vibejs explain` and `vibejs docs` explain these codes offline, and `vibejs check` shows their fixes when such an error fails a test. A test that fails with a `VIBE####` error now shows its fixes too.

The block in `AGENTS.md` lists the installed `@usevibejs/*` libraries with the path of their docs. It also describes `access`, the step `rules` and `vibe-allow`. Run `vibejs agents sync` to update it.
