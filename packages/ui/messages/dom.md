# DOM

## VIBE5401: Invalid v-for source

> v-for cannot iterate over a value of type {type}, so it rendered nothing.

`v-for` iterates over arrays, iterables such as `Map` and `Set`, strings, plain objects (as value, key and index) and a non-negative integer `n` (as `1` to `n`). `null` and `undefined` render nothing without a warning. Any other value, such as a boolean, a function, a negative or a fractional number, renders nothing and reports this warning in development builds.

### Fix

- Pass an array, an iterable, a string, a plain object or a non-negative integer to `v-for`.
- Use `v-if` to skip the list while its source is not ready, or default the source to `[]`.

## VIBE5402: Duplicate keys in v-for

> Two items of a v-for have the key {key}.

`v-for` matches items across updates by their `:key`. When two items share a key, it cannot tell which DOM nodes belong to which item, so it may recreate nodes or keep the state of the wrong item. This warning is reported in development builds.

### Fix

- Key each item by a value that is unique within the list, such as its id.
- Remove the duplicate items from the source before rendering it.

## VIBE5403: URL that runs code

> `{attribute}` of `<{tag}>` received a `javascript:` URL, which would run code in the page, so it was not set.

The browser runs the text after `javascript:` as code when someone follows the link, submits the form or when the frame loads. In a value that comes from a user, such as the website in a profile, this is an attack on everyone who opens the page. A bound `href`, `src`, `action`, `formaction`, `data` or `xlink:href` therefore never gets such a URL: the attribute is removed, and the error goes to `app.config.errorHandler`, also in production builds.

A static attribute in a template, such as `href="javascript:void(0)"`, is part of the code and is not checked.

### Fix

- Accept only web addresses, with `/^https?:/.test(url)`, in the contract where the value enters the app or before the link is shown.
- Use a `<button>` with `@click` for an action of the page.

### Example

```vue
<script setup lang="ts">
const { website } = defineProps<{ website: string }>();
</script>

<template>
  <a v-if="/^https?:/.test(website)" :href="website">Website</a>
</template>
```

## VIBE5404: Number without a unit in a style

> The browser ignored `{name}: {value}`, because the number needs a unit.

A length, a time or an angle in CSS needs its unit. The type of `:style` rejects such a number, but a value of type `any`, such as one from `JSON.parse()`, reaches the page, and the browser then ignores the declaration. This is a warning, printed in development builds only.

### Fix

- Write the unit, such as `{value}{unit}`.
- Give the value its type, so that the type check finds the mistake.

## VIBE5405: Submit ignored

> The submit was ignored, because the submit handler has not finished after {seconds} seconds.

While the promise that a `submit` handler returns runs, the form ignores the next submit, so a double click does not send twice. Here that promise is still pending after a long time, so the form looks dead to the user. This is a warning, printed in development builds only.

### Fix

- Let the promise of the handler settle in each case. A common cause is an `await` on a promise that nothing resolves.
- Give a request a time limit: pass `AbortSignal.timeout(10_000)` as the `signal` of the call.
- When a second submit is right while the first one runs, as in a chat, return no promise: `@submit.prevent="void send()"`.
