# 0035. `v-html` takes only trusted HTML

- Status: Accepted
- Date: 2026-12-27

## Context

`v-html`, `:innerHTML` and the `:srcdoc` of a frame took a `string`. The text of a user is a `string` too, and as HTML it can run code in the browser of everyone who sees it. The page looks right with harmless text, so neither the types, nor the tests, nor `vibejs check` said anything. A bound `href` with a `javascript:` URL has the same effect once someone follows the link.

## Decision

- The three attributes take `TrustedHtml`: a string with a brand that only `trustHtml(html)` gives. The function does not check or change the text. Its name says what the caller vouches for, and a review can search for it.
- The brand exists only in the types. The runtime and the compiled code stay the same, and server rendering needs nothing extra.
- The `TrustedHTML` of the browser is part of the type when the app has its declaration. The value reaches `innerHTML` unchanged, so it works under a policy that enforces Trusted Types.
- A static `srcdoc="…"` is constant markup and passes.
- The runtime refuses a `javascript:` URL in a bound `href`, `src`, `action`, `formaction`, `data` or `xlink:href`, in development and in production. It removes the attribute and throws VIBE5403, which goes to the error handler of the app. A static attribute is not checked.

## Consequences

- Each use of `v-html` with a `string` is now a type error ([Migrating to 0.2](../guides/migrating-to-0.2.md)).
- `trustHtml(userText)` and a value of type `any` still pass. The types cannot see where a text comes from.
- Code that writes to the DOM by itself, as in `element.innerHTML = text`, is not covered.
- `:srcdoc` is written as an attribute, so a `TrustedHTML` object becomes a string there.
- The check of URLs adds about 110 bytes to every app, so the size limit of the counter bundle rises from 10.5 to 10.75 kB (C10).

## Alternatives considered

- **A check of URLs that the compiler adds only where a template binds `href` or `src`.** It would cost nothing in the counter. But an `href` that a parent passes to a component reaches the root element without such a binding, and so does an object in `v-bind`, so an attack could still get through.
- **A sanitizer in the runtime.** It would add its size to every app and its bugs to the framework, and the allowed tags differ from app to app.
- **An object such as `{ __html }`.** It is easy to write without a thought about where the text comes from, and it would change what the runtime accepts.
- **A rule that follows the value back to its source.** Most values come from an API, and the types do not say who wrote the text.
- **A type for URLs.** Almost every bound `href` is a harmless string, so the conversion would be a habit, not a check.
- **Only a warning for `javascript:`.** The code would still run in production.
