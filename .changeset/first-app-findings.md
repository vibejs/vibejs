---
'@usevibejs/ui': patch
'@usevibejs/server': patch
---

Three faults that writing a first larger app brought up:

- `createApp(App).use(router).provide(KEY, value)` shows the first page also when a guard injects `KEY`. The guards of the first navigation now start after the setup of the app. Before, the page stayed empty with VIBE5206.
- `Test.createTestingModule({ imports: [AppModule], ...appOptions })` takes `AppModule` as the root, so a global guard sees its providers. Before, it failed with VIBE9102 although the app started.
- With `static: { spa: true }`, a missing script, image or other file is a 404. Before, the answer was `index.html` with status 200. A page whose address ends like a file still gets `index.html`, because the browser asks for HTML.
