# Modules

## VIBE9201: Not a module

> {module} is imported at {path}, but the class has no `@Module()` decorator.

Every entry of `imports`, and the `module` class of a dynamic module, must carry its own `@Module()`. The decorator is not inherited, so a subclass of a module class is not a module until it is decorated itself.

### Fix

- Add the `@Module()` decorator to the class {module}; an empty options object is enough.
- Import the module class itself instead of a class derived from it.

## VIBE9202: Module import cycle

> The modules import each other in a cycle: {cycle}.

Modules are scanned depth-first, and each module is set up after the modules it imports, so two modules cannot import each other.

### Fix

- Move the providers that both modules need into a third module and import it in both.

## VIBE9203: Invalid export

> {module} exports {export}, which is neither one of its providers nor one of its imports.

A module can export the tokens of its own providers and the modules it imports. Exporting an imported module makes that module's exports visible to the importer.

### Fix

- If {export} is a provider token, add its provider to `providers` of {module}.
- If {export} is a module, add it to `imports` of {module}.

## VIBE9204: Shutdown hooks failed

> {count} shutdown hooks failed: {hooks}.

Every `onModuleDestroy` and `onApplicationShutdown` hook runs even when an earlier one fails. The errors are collected in an `AggregateError`, which is the `cause` of this error.

### Fix

- Read `cause.errors` of this error and fix each hook that is listed.

## VIBE9311: Module imported without its settings

> {importer} imports {module} without `forRoot()`, so {module} has no settings.

A module that needs settings has a static `forRoot()` that adds its providers. Importing the class alone leaves them out. The module says that it needs the settings with `static readonly requiresForRoot = true`. A module that declares no imports, providers, controllers, exports or lifecycle hooks of its own needs `forRoot()` too, because importing the class alone does nothing; `static readonly requiresForRoot = false` allows it.

### Fix

- Import `{module}.forRoot(options)` in {importer}.

## VIBE9312: Global token provided twice

> The global modules {modules} both export {token}, and only the first one is used.

Every module sees the exports of a global module without an import. When two global modules export the same token, the one that is imported first wins, and the other provider is built but never injected. Calling `forRoot()` of a global module twice does this too, because each call makes a module of its own. A global module that provides `Logger` is not reported, because it replaces the logger of the framework.

### Fix

- Remove {token} from one of the modules, or import the module once.
- When both providers are needed, give one of them its own token, or drop `global` and import each module where it is used.
