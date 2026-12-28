---
'@usevibejs/cli': minor
'@usevibejs/server': patch
---

`vibejs dev` sends the pages through the middleware of `appOptions` when `main.ts` sets `static`, as the built app does. A redirect, a refusal or a `Content-Security-Policy` that breaks a page now shows in development. The policy gets a nonce for the styles that Vite adds as `<style>` elements; everything else that it forbids stays forbidden.
