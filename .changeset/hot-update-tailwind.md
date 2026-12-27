---
'@usevibejs/compiler': patch
---

Fix hot updates of `.vibe` files in an app with Tailwind. Each save sent the error "Cannot read properties of undefined (reading 'split')" to the browser instead of the update.
