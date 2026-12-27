---
'@usevibejs/ui': minor
---

A server render rejects with an error of a component that no `onErrorCaptured` hook handles, so the app falls back to the single-page app. Before, the component was missing from the page and hydration failed. `app.config.errorHandler` receives the error and does not count as handled. A component whose error is handled is rendered by the browser.

`watchPostEffect()` and watchers without `immediate` no longer run on the server. The server HTML keeps `!important` in `:style` and the attributes of bound properties such as `:checked`, `:muted` and `:value` on a button.

A `v-if` renders again when a component inside it changes its condition while it is created, as an error boundary does.
