---
'@usevibejs/server': patch
'@usevibejs/cli': patch
---

- Send the cookies that the API calls of a server render set, such as a renewed session, with the page. They were lost. Such a page is always sent with `Cache-Control: private, no-store`. `vibejs dev` does the same.
- Answer `HEAD` for pages and static files like `GET`. It was a 404.
- Log a render `fetch` to another origin as VIBE9413, also when the page handles the failed call.
