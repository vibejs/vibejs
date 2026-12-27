---
'@usevibejs/ui': minor
'@usevibejs/language-tools': minor
'@usevibejs/cli': minor
---

**Breaking:** `v-html`, `:innerHTML` and the `:srcdoc` of an `<iframe>` take only the type `TrustedHtml`, no longer a `string`. `trustHtml(html)` makes one from constant markup or from the output of a sanitizer. The `TrustedHTML` of the browser fits too. See "Migrating to 0.2" in the docs.

A bound `href`, `src`, `action`, `formaction`, `data` or `xlink:href` no longer gets a `javascript:` URL. The attribute is removed, and VIBE5403 goes to the error handler of the app.
