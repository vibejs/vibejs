---
'@usevibejs/cli': patch
'create-vibejs': patch
---

New apps use the stable TypeScript 7.1.2 instead of a nightly, and `vibejs check` suggests `typescript@latest` when the installed TypeScript is missing or older than 7.1.
