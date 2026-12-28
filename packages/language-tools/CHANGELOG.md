# @usevibejs/language-tools

## 0.2.0

### Minor Changes

- 6076ce8: Report a template that writes to a plain `let` variable, as in `@click="open = !open"` or `v-model="open"` with `let open = false`. The write never changed the screen. It is now the compiler error `VIBE2512`, or a type error when only the type shows that the variable holds no ref. Hold the value in a `ref()`. A `let` that holds a ref can still be written, and a `:ref` function can still store its element in any `let`.
- ed93093: `v-model.number`, and `v-model` on `<input type="number">`, give `undefined` for a field that is empty or holds no number, and the type says so. The field used to write its text, such as `''`, into a ref of type `number`.
- be7be4a: Compile `.vibe` files from dependencies that set `vibejs.sfc` to true, and type-check those imports.
- 358eba7: A value that a template prints needs a text. An object, a list, a date, a function or a promise in `{{ }}`, in `v-text` or in a template string of the template is a type error that says what to write, and so is `{{ count && 'Some' }}`, which prints "0". A template string of the template takes no `undefined`, so ``:to="`/todos/${id}`"`` needs a value or a default.
- 2208fe2: **Breaking:** `v-html`, `:innerHTML` and the `:srcdoc` of an `<iframe>` take only the type `TrustedHtml`, no longer a `string`. `trustHtml(html)` makes one from constant markup or from the output of a sanitizer. The `TrustedHTML` of the browser fits too. See "Migrating to 0.2" in the docs.

  A bound `href`, `src`, `action`, `formaction`, `data` or `xlink:href` no longer gets a `javascript:` URL. The attribute is removed, and VIBE5403 goes to the error handler of the app.

### Patch Changes

- cb1d931: Fix `vibejs check` for a component with a `<slot>` and no `defineSlots()`. In a project with `composite: true`, which new apps have, it failed with `TS4078` and no line number.
- Updated dependencies [f8cb2ce]
- Updated dependencies [67399fb]
- Updated dependencies [11469fe]
- Updated dependencies [c60516a]
- Updated dependencies [09ee76a]
- Updated dependencies [b7de832]
- Updated dependencies [358eba7]
- Updated dependencies [aa2e2eb]
- Updated dependencies [ed93093]
- Updated dependencies [893e9e7]
- Updated dependencies [ed93093]
- Updated dependencies [a0237d6]
- Updated dependencies [80e3268]
- Updated dependencies [19646ab]
- Updated dependencies [45b7ea4]
- Updated dependencies [b8bfa8d]
- Updated dependencies [6076ce8]
- Updated dependencies [8380c6f]
- Updated dependencies [8380c6f]
- Updated dependencies [ed93093]
- Updated dependencies [f4a9afc]
- Updated dependencies [be7be4a]
- Updated dependencies [358eba7]
- Updated dependencies [e1ccd06]
- Updated dependencies [5d8dcdd]
- Updated dependencies [074afc1]
- Updated dependencies [22b18b3]
- Updated dependencies [251e789]
- Updated dependencies [b55254e]
- Updated dependencies [cebaa3b]
- Updated dependencies [f1c6e20]
- Updated dependencies [563c848]
- Updated dependencies [4b3c860]
- Updated dependencies [b9f9ab2]
- Updated dependencies [ed93093]
- Updated dependencies [7126731]
- Updated dependencies [ea685aa]
- Updated dependencies [2208fe2]
- Updated dependencies [8380c6f]
- Updated dependencies [12cb0fb]
- Updated dependencies [8380c6f]
- Updated dependencies [e1e7d7b]
- Updated dependencies [9f7d06f]
- Updated dependencies [6d5138d]
  - @usevibejs/compiler@0.2.0
  - @usevibejs/ui@0.2.0
  - @usevibejs/errors@0.2.0

## 0.1.0

### Minor Changes

- b23d925: Initial release.

### Patch Changes

- Updated dependencies [b23d925]
  - @usevibejs/errors@0.1.0
  - @usevibejs/ui@0.1.0
  - @usevibejs/compiler@0.1.0
