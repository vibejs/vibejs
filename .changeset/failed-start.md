---
'@usevibejs/server': patch
---

Run `onModuleDestroy` and `onApplicationShutdown` when an `onModuleInit` or `onApplicationBootstrap` fails. What the app had opened, such as a database, stayed open. `vibejs dev` starts the app again in the same process, so the next start could open the same files a second time.
