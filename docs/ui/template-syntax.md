---
title: Template syntax
description: Interpolation, attribute bindings and spreads, class and style values, events and modifiers, conditions, keyed lists, v-show, v-model, template refs and dynamic components.
---

# Template syntax

A template is HTML with expressions and directives. An expression reads the bindings and imports of `<script setup>`, the props, and `$attrs`, `$slots`, `$emit` and `$props`; refs are unwrapped. A name that is none of these is reported as [VIBE2007](/errors/VIBE2007) when the file compiles.

Elements must be where the HTML parser leaves them. A block such as `<div>` in a `<p>`, a link in a link, a button in a button, a form in a form, and a part of a table outside its table are compile errors ([VIBE2013](/errors/VIBE2013)), because a server render of them does not hydrate.

## Text

`{{ expression }}` renders text. `null` and `undefined` render nothing.

The value needs a text, so an object, a list, a date, a function or a promise is a type error: show a property, `list.join(', ')` or `date.toLocaleDateString()`. `{{ count && 'Some' }}` is one too, because it prints "0"; write `v-if` or `{{ count > 0 ? 'Some' : '' }}`. The same holds for `v-text` and for each value in a template string of the template, which also takes no `undefined`: ``:to="`/todos/${id}`"`` needs an id that is there. A value of type `any` is not checked and renders arrays and plain objects as JSON.

```vibe
<script setup lang="ts">
import { ref, trustHtml } from '@usevibejs/ui';

const user = ref({ name: 'Ada', unread: 3 });
const html = trustHtml('<em>Welcome back</em>');
</script>

<template>
  <p>{{ user.name }} has {{ user.unread }} unread {{ user.unread === 1 ? 'message' : 'messages' }}.</p>
  <p v-html="html"></p>
</template>
```

`v-text="value"` sets the text content of an element and `v-html="value"` its inner HTML. `:textContent` and `:innerHTML` do the same.

### Trusted HTML

HTML from a user can run code in the browser of everyone who sees it. So `v-html`, `:innerHTML` and the `:srcdoc` of an `<iframe>` do not take a `string`, only the type `TrustedHtml`. `trustHtml()` makes one. It does not check or change the text, so call it only on markup that is part of your code, or on what a sanitizer returned:

```ts
import { trustHtml } from '@usevibejs/ui';

declare const DOMPurify: { sanitize(html: string): string };
declare const comment: { body: string };
// ---cut---
const welcome = trustHtml('<em>Welcome back</em>');
const body = trustHtml(DOMPurify.sanitize(comment.body));
```

Give a prop or a function that takes ready HTML the type `TrustedHtml`, so that the value is sanitized where it enters the app. The `TrustedHTML` of the browser's [Trusted Types](https://developer.mozilla.org/docs/Web/API/Trusted_Types_API) fits as well, when `types` in `ui/tsconfig.json` lists `trusted-types` of `@types/trusted-types`.

To show the text of a user, use `{{ text }}`. It is always shown as text.

## Attributes

`:name="expression"`, short for `v-bind:name`, binds an attribute or a DOM property. `null` and `undefined` remove the attribute, and `false` removes a boolean attribute such as `disabled`. `v-bind="object"` spreads every key of an object.

```vibe
<script setup lang="ts">
import { ref } from '@usevibejs/ui';

const busy = ref(false);
const link = { href: 'https://vibejs.org', target: '_blank', rel: 'noopener' };
</script>

<template>
  <button type="submit" :disabled="busy" :aria-busy="busy">Save</button>
  <a v-bind="link">Docs</a>
</template>
```

`:value`, `:checked` and `:selected` set the property and the attribute, so the reset of a form goes back to the bound state.

A name that is a DOM property, such as `:srcObject`, `:readOnly` or `:scrollTop`, sets that property. On a custom element, `:name` sets the property when the element has one of that name, and the attribute otherwise.

A bound `href`, `src`, `action`, `formaction` or `data` never gets a `javascript:` URL, which would run as code: the attribute is removed, and [VIBE5403](/errors/VIBE5403) goes to `app.config.errorHandler`, also in production. A server render rejects, and the server then answers with the page that the browser renders. Other addresses are not checked, so test one that comes from a user, as in `/^https?:/.test(url)`.

The `.prop` modifier always sets a DOM property and `.attr` always an attribute; `.camel` camelizes the name.

## Class and style

`:class` takes a string, an object whose keys are added when their values are truthy, or an array of these. `:style` takes a string, an object of CSS properties in camelCase or kebab-case, or an array. CSS custom properties (`--name`) and `!important` work in both forms. A length needs its unit, as in `` `${size}px` ``: `width: 100` is a type error, because the browser ignores it. When such a number gets past the types, as `any`, a development build warns ([VIBE5404](/errors/VIBE5404)). A static `class` or `style`, the bound one and the one of a `v-bind` object are merged, on elements and on components.

```vibe
<script setup lang="ts">
import { ref } from '@usevibejs/ui';

const active = ref(true);
const size = ref(16);
</script>

<template>
  <div class="card" :class="{ active, large: size > 20 }" :style="{ fontSize: `${size}px`, '--accent': 'teal' }">
    <span :class="['badge', active && 'badge-on']">On</span>
  </div>
</template>
```

## Events

`@event="handler"`, short for `v-on:event`, adds a listener. The value is a function, or a statement that runs when the event fires, where `$event` is the event.

```vibe
<script setup lang="ts">
import { ref } from '@usevibejs/ui';

const count = ref(0);
const text = ref('');
function add(step: number) {
  count.value += step;
}
function submit() {
  text.value = '';
}
function type(event: Event) {
  text.value = (event.target as HTMLInputElement).value;
}
</script>

<template>
  <button type="button" @click="add(1)">Add</button>
  <button type="button" @click.shift="add(10)">Add 10 with Shift</button>
  <form @submit.prevent="submit">
    <input :value="text" @input="type" @keydown.enter.exact="submit" />
  </form>
</template>
```

- Modifiers: `.stop` and `.prevent` call `stopPropagation()` and `preventDefault()`, `.self` ignores events from children, `.once`, `.capture` and `.passive` are listener options, `.ctrl`, `.alt`, `.shift` and `.meta` require the key, `.exact` requires exactly the keys listed, and `.left`, `.middle` and `.right` select the mouse button. A browser fires `click` only for the primary button, so `@click.right` listens to `contextmenu` and `@click.middle` to `mouseup`.
- On `keydown`, `keyup` and `keypress`, other modifiers name keys in kebab case: `.enter`, `.esc`, `.page-down`. A name that no key has, or a key code such as `.13`, is an error.
- Each listener is attached to its own element with `addEventListener`; events are not delegated to a common ancestor. `event.currentTarget` is the element, and `.stop` in a handler stops the event from reaching listeners of ancestors.
- The event name is static ([VIBE2303](/errors/VIBE2303)), and there is one attribute per event ([VIBE2302](/errors/VIBE2302)).

## Conditions

`v-if`, `v-else-if` and `v-else` render one of several branches. A branch that is removed is unmounted: its components run their unmount hooks and its state is gone. `<template v-if>` groups several elements without a wrapper.

```vibe
<script setup lang="ts">
import { ref } from '@usevibejs/ui';

const status = ref<'loading' | 'error' | 'ready'>('loading');
</script>

<template>
  <p v-if="status === 'loading'">Loading…</p>
  <template v-else-if="status === 'error'">
    <h2>Something went wrong</h2>
    <button type="button" @click="status = 'loading'">Retry</button>
  </template>
  <p v-else>Ready</p>
</template>
```

## Lists

`v-for` renders an element for each item of an array, an iterable such as a `Map` or `Set`, the numbers from 1 to `n`, or the values of an object. Every element in a `v-for` needs a unique, stable `:key` ([VIBE2203](/errors/VIBE2203)); only a range written as a number, such as `n in 3`, needs none.

```vibe
<script setup lang="ts">
import { ref } from '@usevibejs/ui';

const todos = ref([
  { id: 1, title: 'Write docs', done: false },
  { id: 2, title: 'Ship', done: true },
]);
const scores = { ada: 3, grace: 5 };
</script>

<template>
  <ul>
    <li v-for="(todo, index) in todos" :key="todo.id" :class="{ done: todo.done }">{{ index + 1 }}. {{ todo.title }}</li>
  </ul>
  <dl>
    <template v-for="(score, name) in scores" :key="name">
      <dt>{{ name }}</dt>
      <dd>{{ score }}</dd>
    </template>
  </dl>
  <span v-for="n in 3">{{ n }}</span>
</template>
```

When the list changes, items with the same key keep their elements and state, and the fewest elements are moved. `v-if` and `v-for` cannot share an element ([VIBE2103](/errors/VIBE2103)): filter the list in a `computed` instead.

## v-show

`v-show="condition"` sets `display: none` while the condition is false and keeps the element in the DOM. Use it for content that toggles often; use `v-if` for content that is rarely shown. It applies to elements only, not to components or `<template>`.

## v-model on elements

`v-model` binds a form element to a ref in both directions.

```vibe
<script setup lang="ts">
import { ref } from '@usevibejs/ui';

const name = ref('');
const age = ref<number>();
const agree = ref(false);
const tags = ref<string[]>([]);
const plan = ref('free');
const color = ref('red');
</script>

<template>
  <input v-model.trim="name" />
  <input v-model.number="age" type="number" />
  <input v-model="agree" type="checkbox" />
  <input v-model="tags" type="checkbox" value="news" />
  <input v-model="tags" type="checkbox" value="offers" />
  <input v-model="plan" type="radio" value="free" />
  <input v-model="plan" type="radio" value="pro" />
  <select v-model="color">
    <option value="red">Red</option>
    <option value="blue">Blue</option>
  </select>
</template>
```

- Text inputs and `<textarea>` update on `input`. `.lazy` updates on `change` instead, `.trim` trims the value and `.number` converts it to a number (an `<input type="number">` always does). A field that is empty or holds no number gives `undefined`, and the type of the ref must allow it, so check the value before you send it. While an input method composes text, the model is updated when the composition ends.
- A checkbox binds a boolean, or adds and removes its `value` in an array or a `Set`; `true-value` and `false-value` replace `true` and `false`.
- A radio button sets the model to its `value`.
- `<select>` binds the selected option's value; `<select multiple>` binds an array of values. The selection follows the model when the options change later.

[Components](./components.md#v-model) can take `v-model` too.

## Fields that show state

`:checked`, or `:value` on a `<select>`, shows the state, and a `@change` handler changes it. When the handler is done, the field shows the state again. So a checkbox does not stay checked when the request failed:

```vibe
<script setup lang="ts">
const { done, save } = defineProps<{ done: boolean; save: (done: boolean) => Promise<void> }>();
</script>

<template>
  <label><input type="checkbox" :checked="done" @change="save(!done)" /> Done</label>
</template>
```

The field keeps the choice of the user while the promise of the handler and the `useAsync()` that it starts again run. A text field keeps its text, because the user would lose their work.

## Files next to the component

A relative address in a template is a file next to the component. The compiler imports it, so the build gives the file its final address and stops when the file does not exist:

```html
<img src="./logo.svg" alt="vibe.js" />
```

This holds for `src` and `srcset` of `<img>` and `<source>`, `src` of `<video>`, `<audio>` and `<track>`, `poster` of `<video>`, and `href` of the SVG elements `<use>` and `<image>`. Other addresses stay as they are: `/logo.svg` is a file in `ui/public`. Import a file for a binding or a component yourself: `import logo from './logo.svg'` and `:src="logo"`.

## Template refs

`ref="name"` on an element fills the template ref that the script declares with `useTemplateRef('name')`. Its value is `null` until the element is rendered and again after it is removed; inside `v-for` it is an array of elements.

```vibe
<script setup lang="ts">
import { onMounted, useTemplateRef } from '@usevibejs/ui';

const input = useTemplateRef<HTMLInputElement>('search');

onMounted(() => input.value?.focus());
</script>

<template>
  <input ref="search" type="search" />
</template>
```

A string ref without a matching `useTemplateRef()` is reported as [VIBE2701](/errors/VIBE2701). A bound `:ref="(el) => ..."` calls the function with the element, and with `null` when it is removed. A ref on a component gives the values that component [exposes](./components.md#exposing-values).

## Dynamic components

`<component :is="value">` renders the component that `value` holds, and nothing for `null` or `undefined`. Changing the value unmounts the previous component.

```vibe
<script setup lang="ts">
import { shallowRef, type Component } from '@usevibejs/ui';

const props = defineProps<{ views: Record<string, Component> }>();
const current = shallowRef<Component | null>(null);

function open(name: string) {
  current.value = props.views[name] ?? null;
}
</script>

<template>
  <nav>
    <button v-for="(view, name) in views" :key="name" type="button" @click="open(name)">{{ name }}</button>
  </nav>
  <component :is="current" />
</template>
```

`:is` takes a component object, never a name: there is no global registry ([VIBE2006](/errors/VIBE2006), [VIBE5207](/errors/VIBE5207)). Keep a component in a `shallowRef`, which does not make it reactive.
