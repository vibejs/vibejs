---
'@usevibejs/cli': minor
'create-vibejs': minor
---

`vibejs check` has a new step, `rules`, for mistakes that fail without a message. The first rule, VIBE8701, reports the result of an API call that nothing reads. A comment `// vibe-allow VIBE8701: reason` turns one error off. The step needs a stable TypeScript 7.1 or later.
