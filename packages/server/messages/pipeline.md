# Pipeline

## VIBE9501: Response violates the contract

> The value that {route} returned does not match its response schema: {issues}.

With `validateResponses` on (the default), a handler's result is validated against the route's `response` schema before it is sent. A mismatch is a server bug, so the client receives 500 INTERNAL_ERROR and the issues are logged.

### Fix

- Change the handler so that it returns a value that matches the `response` schema, or update the schema in the contract.
- Pass `validateResponses: false` to `VibeFactory.create()` only to diagnose; the client then receives the value unchecked.

## VIBE9502: Undeclared error code

> {route} answered with the error code {code}, which the route does not declare.

A route lists the error codes it raises in `errors`, so that clients can handle each of them. The problem is still sent; this warning shows that the contract is incomplete.

### Fix

- Add the code with the status it answers to the route's `errors`.
- Use a built-in code such as `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN` or `NOT_FOUND` when it fits.

## VIBE9503: Unhandled error

> A request failed with an unexpected error, so the client received 500 INTERNAL_ERROR.

Any error that is not an `HttpError` is logged with its cause and answered with a problem that hides the details. Only `HttpError` values and the declared error codes of a route reach the client.

### Fix

- Read the logged `cause` and fix the code that threw it.
- Throw an `HttpError`, or call `ctx.fail()` with a declared error code, when the error is meant for the client.

## VIBE9504: Invalid cookie name

> The cookie name "{name}" is not a valid token.

Cookie names follow the token rule of RFC 9110: they contain no spaces, separators or control characters.

### Fix

- Use a name made of letters, digits and ``!#$%&'*+-.^_`|~``.

## VIBE9505: Invalid raw result

> {route} declares a raw response but returned a value of type {type}.

A raw route sends its result unparsed, with the declared content type. The result must be a `Response` or a body that `new Response()` accepts.

### Fix

- Return a `Response`, or a `string`, `Blob`, `ArrayBuffer`, typed array, `ReadableStream`, `URLSearchParams` or `FormData` from the handler.

## VIBE9506: Upload is too large

> The upload is larger than {maxBytes} bytes.

A `files()` route reads at most `maxBytes` bytes of file content. A larger upload is rejected with 413 and this code. The bytes past the limit are not kept.

### Fix

- Send fewer or smaller files.
- Raise `maxBytes` on `files()` when the route should accept the upload.

## VIBE9507: Too many files

> The upload has more than {maxFiles} files.

A `files()` route accepts at most `maxFiles` file parts. One more is rejected with 400 and this code.

### Fix

- Send at most {maxFiles} files.
- Raise `maxFiles` on `files()`.

## VIBE9508: File type is not allowed

> The file {filename} has type {type}, which this route does not allow.

Each file part must match a type in `files()`. A type ending in `/*` matches that type's subtypes, except HTML, XML and SVG, because a browser runs the scripts in them. Anything else is rejected with 415 and this code.

### Fix

- Send a file of an allowed type.
- Add the type to `types`, such as `image/png` or `image/*`.
- To accept an SVG, list `image/svg+xml` itself, and never serve the file from the origin of the application as it is.

## VIBE9509: Broken response body

> The response body of {route} failed after the status was sent, so the client received only a part of it.

A stream that a handler returned threw an error. The status and the headers were already sent, so the connection is closed instead of a problem response. The `cause` is the error of the stream. A stream that fails because its client is gone is not logged.

### Fix

- Read the logged `cause` and fix the code that produces the stream.
- Catch an expected error in the stream and send it as data, such as an `error` event of an event stream.
