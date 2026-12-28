---
'@usevibejs/cli': minor
---

`vibejs check` reports input without a limit (VIBE8716): a text, a list or a number in the body, the query or the path of a served route, a schema that accepts fields it does not name, and a response that can hold anything. It also reports a `fetch()` on the server without a `signal`, a number read from the address of the page without a check, and a regular expression that can take exponential time. `vibejs g resource` writes a contract with a limit.
