---
'@usevibejs/cli': patch
'@usevibejs/compiler': patch
'create-vibejs': patch
---

Require Vite 8.3.7 or later, which fixes a remote code execution problem in a dev server that is open to the network (GHSA-p4f5-76q4-ffq7). `@usevibejs/cli` no longer asks for one exact Vite version, so an app can take Vite updates on its own, and new apps start on Vite 8.4.2.
