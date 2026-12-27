---
'create-vibejs': minor
---

New apps lint with types and refuse `any`, `@ts-ignore`, promises that nobody awaits and `process.env` outside `defineConfig()`. `server/src/main.ts` reads `PORT` through `defineConfig()`.
