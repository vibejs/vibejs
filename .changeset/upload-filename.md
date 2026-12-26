---
'@usevibejs/contract': patch
'@usevibejs/server': patch
---

Security: `filename` of an uploaded file is now only the last path part, without control characters. A client could send `../../etc/x`, so a handler that joined the name to a folder wrote outside that folder. The name is `''` when the client sent no name, `.` or `..`.
