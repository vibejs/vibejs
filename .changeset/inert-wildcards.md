---
'@usevibejs/contract': patch
'@usevibejs/server': patch
---

`image/*` in `files()` leaves out SVG, and `text/*` leaves out HTML and XML. A browser runs the scripts in such a file when the application serves it. List the type itself, such as `image/svg+xml`, to accept it.
