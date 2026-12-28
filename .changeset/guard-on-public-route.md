---
'@usevibejs/server': minor
---

**Breaking:** the server does not start, and `vibejs check` fails, for a route with `access: 'public'` whose own guard grants an access (VIBE9313). Such a route was open without a word when the guard lets everyone pass on public routes, as the one of `@usevibejs/auth` does.
