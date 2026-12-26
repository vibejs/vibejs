# Client

## VIBE9091: Missing path param

> The call to "{path}" has no usable value for the path param "{param}".

A client call fills each `:param` of the route's full path from `input.params`. The call rejects before any request is sent when one of them is `undefined`, `''`, `.` or `..`. The last three would build the URL of another route: with an empty `id`, a call to `DELETE /todos/:id` would become `DELETE /todos`.

### Fix

- Pass `params.{param}` in the call input, with a value other than an empty string, `.` or `..`.
- Do not make the call while the value is still empty, such as an id that has not loaded.
- Check that the route path "{path}" is the one you meant to call.

## VIBE9092: Upload is not FormData

> The call to "{path}" needs a FormData body.

A route declared with `files()` sends its body as `multipart/form-data`. The call rejects before any request is sent when `body` is missing or is not a `FormData` value.

### Fix

- Pass a `FormData` value as `body`, with one entry per file.
