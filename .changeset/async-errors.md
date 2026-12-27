---
'@usevibejs/compiler': patch
'@usevibejs/ui': patch
---

The rejection of an async event handler written as a call, such as `@click="save()"`, and of an async lifecycle hook, such as `onMounted(async () => { ... })`, reaches `onErrorCaptured` and `app.config.errorHandler`, as for `@click="save"`. It was an unhandled rejection of the page before.
