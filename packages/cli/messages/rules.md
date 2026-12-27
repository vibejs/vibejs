# Rules of vibejs check

## VIBE8701: Ignored API result

> The result of `{call}` is never read, so a failed request goes unnoticed.

A call of the typed client never throws for an HTTP or network failure. It resolves to `{ ok: true, data }` or `{ ok: false, error }`, so a `try`/`catch` around it catches nothing, and code that does not read the result continues as if the request had succeeded. `vibejs check` reports a call whose result nothing reads: a bare `await`, `void`, an event handler in a template, an unused variable, a `then()` callback without a parameter, a test for truthiness (`if (await call())` is always true), and calls inside `Promise.all()`.

A result counts as read when a property of it is used, or when it is returned, stored or passed to other code. A function of the project that returns the result unread is checked where it is called.

### Fix

- Read the result and show the failure: `const r = await {call}; if (!r.ok) error.value = r.error.code;`.
- With several calls, check each result: `const failed = (await Promise.all(calls)).find((r) => !r.ok);`.
- When the failure does not matter, say why on the line before: `// vibe-allow VIBE8701: reason`.

### Example

```ts
async function toggle(id: string) {
  const r = await api.todos.toggle({ params: { id } });
  error.value = r.ok ? undefined : r.error.code;
}
```

## VIBE8790: Exception without a rule or a reason

> A `vibe-allow` exception needs a rule code and a reason.

An exception turns off one rule of `vibejs check` for the next line. The reason tells the next reader why the code is right as it is, so an exception without one suppresses nothing. In a template it is an HTML comment before the element or interpolation, and covers the whole start tag.

### Fix

- Write `// vibe-allow VIBE8701: reason`, or `<!-- vibe-allow VIBE8701: reason -->` in a template.
- Remove the comment and fix the code below it.

## VIBE8791: Unused exception

> This exception suppresses no {code} error.

The next line, or the start tag that follows the comment in a template, has no error of this rule. The code was fixed or moved, or the comment is not directly before it.

### Fix

- Remove the comment when the code below it is fixed.
- Move the comment to the line before the one that `vibejs check` reports.
