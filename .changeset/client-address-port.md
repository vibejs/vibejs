---
'@usevibejs/server': patch
---

`ctx.ip` leaves out the port that some trusted proxies, such as Azure Application Gateway, add to an address in `X-Forwarded-For`. With the port, each connection of a client looked like another client to a rate limit.
