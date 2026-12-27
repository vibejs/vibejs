---
'@usevibejs/ui': minor
'create-vibejs': minor
---

**Breaking:** a warning of the runtime fails the test in which it appears, and so does an error in a component that nothing handles (VIBE5102). `expectWarning('VIBE5402')` from `@usevibejs/ui/testing` names a warning that a test causes on purpose, and fails the test when it does not appear. A setup file that imports `@usevibejs/ui/testing` covers every test file; the template has one. See "Migrating to 0.2" in the docs.
