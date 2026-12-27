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

## VIBE8707: Form that reloads the page

> Nothing prevents the submit after `@{event}`, so the browser loads the page again and the input is lost.

The browser answers the submit of a form by loading the address in `action`, or the same page when there is none. In an app with a client router that restarts the app: the state and the input are gone, often before the request of the handler is sent. The `.prevent` modifier stops it.

`vibejs check` reports a `<form>` with a `@submit` handler that does not take the event, and a `<button>` with a `@click` handler in a form without a `@submit` handler, because a button without `type="button"` submits its form. It reports neither when a handler takes the event, as `submit` of `@usevibejs/form` does, because the handler can prevent the submit itself. A form with an `action` or with `method="dialog"` is not reported.

### Fix

- Add the modifier: `@{event}.prevent`.
- Give a button that must not submit the form `type="button"`.
- When the handler prevents the submit itself, give it the event, as in `@{event}="save($event)"`.
- When the browser must send the form, set its `action`.

### Example

```vue
<script setup lang="ts">
import { ref } from '@usevibejs/ui';

const title = ref('');
function add() {
  title.value = '';
}
</script>

<template>
  <form @submit.prevent="add">
    <input v-model="title" />
    <button>Add</button>
  </form>
</template>
```

## VIBE8708: Ref object in a condition

> `{expression}` is a ref object, not its value, so a condition on it always has the same result.

A ref is an object, so it is always truthy and never `null` or `undefined`. A template reads a top-level ref by its value, but not a ref inside another object: after `const users = useAsync(load)`, `v-if="users.loading"` tests the ref and is always true. In a script every ref needs `.value`.

`vibejs check` reports a ref in `v-if`, `v-else-if`, `v-show` and the object of a `:class`, in `if`, `while` and `for`, with `!`, `&&`, `||`, `??` and `?:`, in a comparison with `null` or `undefined`, in `Boolean()` and in the callback of an array method such as `filter()`. A value that is not always a ref, such as `Ref<boolean> | undefined`, is not reported.

### Fix

- Read the value: `{expression}.value`.
- In a template, destructure the object in `<script setup>` and use the ref by its name, as in the example below.

### Example

```vue
<script setup lang="ts">
import { useAsync } from '@usevibejs/ui';

const { data, loading } = useAsync(async () => 'done');
</script>

<template>
  <p v-if="loading">Loading…</p>
  <p v-else>{{ data }}</p>
</template>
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
