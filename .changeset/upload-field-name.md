---
'@usevibejs/server': patch
---

Security: a file upload no longer reads the field name from inside another value. A part with `filename="../x"; name="doc"`, or with `name=` inside the file name, gave the handler the wrong `name`.
