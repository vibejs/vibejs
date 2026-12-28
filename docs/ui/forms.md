---
title: Forms
description: Build a form with v-model and the API client, and use the VibeForm library for validation in the browser and errors per field.
---

# Forms

A small form needs no library: a ref for each field, a submit handler, and the failure of the call. The server validates the input with the schema of the contract, so the form shows what the server answers.

```vibe
<script setup lang="ts">
import type { ApiResult, Route } from '@usevibejs/contract';
import { ref } from '@usevibejs/ui';

const props = defineProps<{ add: (name: string) => Promise<ApiResult<Route>> }>();

const name = ref('');
const failed = ref<string>();
const saving = ref(false);

async function submit() {
  saving.value = true;
  const r = await props.add(name.value);
  saving.value = false;
  failed.value = r.ok ? undefined : r.error.code;
  if (r.ok) name.value = '';
}
</script>

<template>
  <form @submit.prevent="submit">
    <label>Name <input v-model="name" required /></label>
    <p v-if="failed" role="alert">{{ failed }}</p>
    <button :disabled="saving">Add</button>
  </form>
</template>
```

- `@submit.prevent` stops the browser from loading the page again. `vibejs check` reports a form without it ([VIBE8707](/errors/VIBE8707)).
- A form waits for its handler: while the promise of `submit` runs, it ignores the next submit, so a double click does not send twice. `:disabled` shows this to the user. This also holds for `@submit.prevent="emit('save')"` in a component, which waits for the handler of the parent. A handler that returns no promise does not make the form wait, as in a chat: `@submit.prevent="void send()"`. When the promise is still pending after ten seconds, an ignored submit warns [VIBE5405](/errors/VIBE5405) in development.
- Show the failure of the call. `vibejs check` reports a result whose failure nobody sees ([VIBE8709](/errors/VIBE8709)).
- Disable the button while the call runs, so that a second click does not send the form twice.

## VibeForm

[VibeForm](https://github.com/vibejs/vibeform) is the library `@usevibejs/form`. It connects TanStack Form to vibe.js. Use it when the form checks its input in the browser, shows an error next to each field, or has a list of rows.

```txt
<script setup lang="ts">
import { inject } from '@usevibejs/ui';
import { formErrorMessages, useField, useForm } from '@usevibejs/form';
import { applyApiResult, clearServerErrors } from '@usevibejs/form/contract';
import { API } from '../api.ts';

const api = inject(API);
const form = useForm({
  defaultValues: { name: '' },
  onSubmit: async ({ value, formApi }) => {
    const r = applyApiResult(formApi, await api.users.create({ body: value }));
    if (r.ok) formApi.reset();
  },
});
const name = useField(form, 'name', {
  validators: {
    onBlur: ({ value }) => (value.trim() ? undefined : 'Enter a name'),
  },
});

function submit(event: Event) {
  clearServerErrors(form);
  return form.submit(event);
}
</script>

<template>
  <form @submit="submit">
    <label>
      Name
      <input
        v-model="name.value"
        :aria-invalid="name.invalid || undefined"
        @blur="name.handleBlur"
      />
    </label>
    <p v-if="name.error" role="alert">{{ name.error }}</p>
    <p v-for="message in formErrorMessages(form.errors)" :key="message" role="alert">
      {{ message }}
    </p>
    <button :disabled="form.isSubmitting">Add</button>
  </form>
</template>
```

- `form.submit` takes the event and prevents the submit of the browser itself, so it needs no `.prevent`. It ignores a second submit while one runs.
- Clear the errors of the server before each submit. While one is there, the form counts as invalid and does not call `onSubmit`, so the user could not try again after a network failure.
- Read `name.error` and `form.isSubmitting` from the objects. A copy from destructuring does not change.
- `applyApiResult()` puts each error of the server at its field and all others in `form.errors`, and returns the result.
- A Zod, Valibot or ArkType schema works as a validator, so the form can use the body schema of the contract: `validators: { onChange: CreateUser }`. `value` in `onSubmit` is still what the user typed, not the output of the schema. The server parses it again.
