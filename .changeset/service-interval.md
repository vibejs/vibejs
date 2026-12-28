---
'@usevibejs/cli': patch
---

VIBE8720 also reports an interval of a service that nothing stops, so it goes on after `app.close()`.
