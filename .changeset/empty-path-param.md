---
'@usevibejs/contract': patch
---

Security: a client call with `''`, `.` or `..` as a path param now throws VIBE9091 and sends no request. `remove({ params: { id: '' } })` used to send `DELETE /todos`, the URL of the list route.
