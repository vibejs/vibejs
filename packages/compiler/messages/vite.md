# Vite plugin

These codes come from the `vibe()` Vite plugin of `@usevibejs/compiler/vite`.

## VIBE4901: Component imported on the server (retired)

> `{file}` is imported by server code, but `.vibe` components run only in the browser.

Retired: the `vibe()` plugin now compiles `.vibe` files for server environments too, with the same output the browser runs, so server-side rendering and the dev module runner can load them. No current version throws this code.

### Fix

- Update `@usevibejs/compiler` and `@usevibejs/ui` to the same current version.

## VIBE4902: Package version mismatch

> `@usevibejs/ui` is at version {ui}, but `@usevibejs/compiler` is at version {compiler}.

Compiled components call the runtime of `@usevibejs/ui` through an interface that changes with each release, so the compiler and the runtime must have the same version. The version `none` means that `@usevibejs/ui` is not installed in the project.

### Fix

- Install the same version of every `@usevibejs/*` package.

## VIBE4903: Dependency component is not opted in

> `{file}` is in node_modules, and its package does not set `vibejs.sfc` to true.

The bundler compiles `.vibe` files that belong to the application. It also compiles a `.vibe` file shipped by a dependency when that package's `package.json` contains `"vibejs": { "sfc": true }`. Every other `.vibe` file in `node_modules` is left uncompiled, so an import of one cannot load.

### Fix

- Set `vibejs.sfc` to true in the package.json of the package that ships {file}.
- Copy the component into the application when the package is yours to own.
