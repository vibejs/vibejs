---
'@usevibejs/cli': minor
---

`vibejs generate resource users` also writes `ui/src/pages/UsersPage.vibe` with a test, and adds the route `/users`. The page lists the resource and has a loading, an error and an empty state. `vibejs generate page` still writes a page with only a heading. A page that the app already has under this name stays as it is.
