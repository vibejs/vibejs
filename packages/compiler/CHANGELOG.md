# @usevibejs/compiler

## 0.2.0

### Minor Changes

- 358eba7: A modifier of a keyboard event that names no key, such as `.entr` or `.13`, is the error VIBE2304. `.passive` with `.prevent` is VIBE2306, and a condition that an earlier branch of the same `v-if` chain has is VIBE2105.
- 45b7ea4: Unwrap a ref that a template reads from an import, as Vue does. `v-if="isOpen"` with an imported `isOpen` was always true and `todos.length` was `undefined`, because the template read the ref itself. Assignments and `v-model` now write to the imported ref. A template that reads `.value` of an imported ref must drop the `.value`; `vibejs check` reports each place.
- 6076ce8: Report a template that writes to a plain `let` variable, as in `@click="open = !open"` or `v-model="open"` with `let open = false`. The write never changed the screen. It is now the compiler error `VIBE2512`, or a type error when only the type shows that the variable holds no ref. Hold the value in a `ref()`. A `let` that holds a ref can still be written, and a `:ref` function can still store its element in any `let`.
- be7be4a: Compile `.vibe` files from dependencies that set `vibejs.sfc` to true, and type-check those imports.
- 358eba7: A value that a template prints needs a text. An object, a list, a date, a function or a promise in `{{ }}`, in `v-text` or in a template string of the template is a type error that says what to write, and so is `{{ count && 'Some' }}`, which prints "0". A template string of the template takes no `undefined`, so ``:to="`/todos/${id}`"`` needs a value or a default.
- ed93093: Import the file that a relative address of a template names, as in `<img src="./logo.svg">`. The build gives it its final address and fails when the file does not exist.
- 12cb0fb: Small defects of the router, `useHead()`, styles and invalid nesting:

  - The compiler rejects elements that the HTML parser moves as VIBE2013: a block in `<p>`, `<a>` in `<a>`, `<button>` in `<button>`, `<form>` in `<form>`, and parts of a table in the wrong place. They failed in hydration before. A `<tr>` directly in `<table>` stays allowed.
  - `router.push()`, `router.replace()`, `router.resolve()` and redirects reject an address outside the app, such as `https://example.com/a` or `//example.com`, with VIBE7114, as `RouterLink` does. Before, they opened the path of that address inside the app. The full URL of a page of the app is rejected too: pass its path.
  - `useHead({ meta })` replaces the `<meta>` of `index.html` with the same `name`, `property` or `http-equiv` instead of adding a second one. It comes back when the component unmounts. A server render does the same with its template.
  - A development build warns with VIBE5404 when the browser ignores a number in `:style` because it has no unit, such as `width: 100` from a value of type `any`.

### Patch Changes

- f8cb2ce: The rejection of an async event handler written as a call, such as `@click="save()"`, and of an async lifecycle hook, such as `onMounted(async () => { ... })`, reaches `onErrorCaptured` and `app.config.errorHandler`, as for `@click="save"`. It was an unhandled rejection of the page before.
- 67399fb: Merge a name that a component gets from two sources, as Vue does. `class` with `:class`, `style` with `:style`, `v-model` with `@update:modelValue`, and `v-bind="$attrs"` with a listener or class of the component kept only one of the two. `class` and `style` in a `v-bind` object now also add to those of a plain element. Two listeners of one event reach the component as an array in `$attrs`.
- 11469fe: Keep the content of a slot under `v-if` while the result of its condition stays the same. It was rebuilt each time the condition was computed, so an input in it lost its text and focus.
- 09ee76a: `:hidden="false"` no longer hides the element. `:innerHTML` and `:textContent` set the content of the element, as in Vue, instead of an attribute; like `v-html`, only pass `:innerHTML` content you trust. A `:style` length that is a number, such as `{ width: 100 }`, is now a type error, because the browser ignores it: write the unit.
- b7de832: A binding whose name is a DOM property, such as `:srcObject`, `:readOnly`, `:volume` or `:onclick`, sets that property, also as a static `className` or `innerHTML`. A binding on a custom element sets the property when the element has it. Before, all of these were written as attributes without an error. `.prop` and `.attr` also work next to `v-bind="object"`.

  A range input is no longer clamped by `min`, `max` or `step` values that are set after its value. VIBE5201 is reported for attributes on a component whose root `<slot>` holds a component. The router rejects empty items in a repeatable param (VIBE7118), and a link to `/.//host` stays on the site.

- aa2e2eb: The text of an error has a line with the command that explains it without a network: `Explain: vibejs explain VIBE9102`. A production build of the UI still prints only the code and the link.
- a0237d6: Fix hot updates of `.vibe` files in an app with Tailwind. Each save sent the error "Cannot read properties of undefined (reading 'split')" to the browser instead of the update.
- 5d8dcdd: A component whose root is chosen with `v-if`, `v-else-if` and `v-else` gets the `class`, `style` and listeners of its parent in every branch, also when the branch is a component. A root with `v-bind="$attrs"` or `v-bind="{ ...$attrs }"` no longer runs the parent's listener twice and gets its class once.
- 074afc1: Require Vite 8.3.7 or later, which fixes a remote code execution problem in a dev server that is open to the network (GHSA-p4f5-76q4-ffq7). `@usevibejs/cli` no longer asks for one exact Vite version, so an app can take Vite updates on its own, and new apps start on Vite 8.4.2.
- 251e789: `triggerRef()` on a `shallowRef` list updates the `v-for` rows whose item changed in place. The defaults in slot props and `v-for` patterns, such as `v-slot="{ a = foo }"`, read the names of the script instead of failing with a `ReferenceError`. A function `:ref` on an element is typed with `Element | null`, so `:ref="(el) => (input = el)"` passes the type check. The name `_enter` is reserved like the other generated names.
- 7126731: `@click.right` and `@click.middle` run: they listen to `contextmenu` and `mouseup`, because a browser fires `click` only for the primary button. A handler that is `undefined`, as in `@click="maybe"`, is ignored instead of throwing. A dynamic argument that is `null`, as in `:[name]="value"`, sets no attribute; it set one named `null`.

  `:value`, `:checked` and `:selected` also set the attribute, so `form.reset()` goes back to the bound state. A server render writes no `value="[object Object]"` for an object.

- 6d5138d: Fix `v-model` fields that did not show their model. A radio button or checkbox with `v-model` before `:value` is checked, a `<select>` selects its model again when its options change, `v-model.number` and `v-model.trim` on a component convert the value, and `renderToString()` fills the fields of `v-model` instead of logging VIBE5102.
- Updated dependencies [f8cb2ce]
- Updated dependencies [67399fb]
- Updated dependencies [c60516a]
- Updated dependencies [09ee76a]
- Updated dependencies [b7de832]
- Updated dependencies [aa2e2eb]
- Updated dependencies [ed93093]
- Updated dependencies [893e9e7]
- Updated dependencies [ed93093]
- Updated dependencies [80e3268]
- Updated dependencies [19646ab]
- Updated dependencies [45b7ea4]
- Updated dependencies [b8bfa8d]
- Updated dependencies [8380c6f]
- Updated dependencies [8380c6f]
- Updated dependencies [ed93093]
- Updated dependencies [f4a9afc]
- Updated dependencies [358eba7]
- Updated dependencies [e1ccd06]
- Updated dependencies [5d8dcdd]
- Updated dependencies [22b18b3]
- Updated dependencies [251e789]
- Updated dependencies [b55254e]
- Updated dependencies [cebaa3b]
- Updated dependencies [f1c6e20]
- Updated dependencies [563c848]
- Updated dependencies [4b3c860]
- Updated dependencies [b9f9ab2]
- Updated dependencies [7126731]
- Updated dependencies [ea685aa]
- Updated dependencies [2208fe2]
- Updated dependencies [8380c6f]
- Updated dependencies [12cb0fb]
- Updated dependencies [8380c6f]
- Updated dependencies [e1e7d7b]
- Updated dependencies [9f7d06f]
- Updated dependencies [6d5138d]
  - @usevibejs/ui@0.2.0
  - @usevibejs/errors@0.2.0

## 0.1.0

### Minor Changes

- b23d925: Initial release.

### Patch Changes

- Updated dependencies [b23d925]
  - @usevibejs/errors@0.1.0
  - @usevibejs/ui@0.1.0
