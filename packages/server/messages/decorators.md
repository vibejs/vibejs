# Decorators

## VIBE9301: Legacy decorators required

> {decorator} was called with a standard decorator context, but the server decorators need `experimentalDecorators`.

The server decorators use the TypeScript legacy decorator signature. Without `experimentalDecorators`, the compiler passes a standard decorator context instead, and some build tools leave the `@` syntax in their output, where no runtime can execute it.

### Fix

- Set `"experimentalDecorators": true` in `compilerOptions` of the server `tsconfig.json`.

## VIBE9302: Missing @Controller

> {controller} is listed in `controllers` of {module}, but neither it nor a parent class has `@Controller()`.

A controller serves the routes of exactly one contract, which `@Controller(contract)` names.

### Fix

- Add `@Controller(contract)` to the class {controller}.
- Remove {controller} from `controllers` of {module}.

## VIBE9303: Route not handled

> The route {route} of the contract of {controller} has no handler.

A controller handles every route of its contract, so that no declared route is left without an answer.

### Fix

- Add a method to {controller} with `@Handle(contract.route)` for {route}.

## VIBE9304: Route handled twice

> The route {route} is handled by more than one method of {controller}: {methods}.

Each route has exactly one handler.

### Fix

- Keep one handler for {route} and remove `@Handle()` from the other methods.

## VIBE9305: Foreign route

> The method {controller}.{method} handles a route that is not part of the contract of {controller}.

`@Handle()` takes a route of the contract named in `@Controller()`. A route of another contract, or a route spec that `defineContract()` has not bound, cannot be served by this controller.

### Fix

- Pass a route of this controller's contract to `@Handle()` on {method}.
- Move {method} to the controller of the contract that declares its route.

## VIBE9306: Contract served twice

> More than one controller serves the same contract: {controllers}.

A contract belongs to exactly one controller, so each route has a single handler in the application.

### Fix

- Merge the controllers {controllers} into one.
- Split the contract into one contract per controller.

## VIBE9308: Route without access

> The route {route} of {controller}.{method} does not say who may call it.

Every route declares `access` in the contract: `'public'`, or a name such as `'user'`. It has no default, so that a route which should be protected is never open by accident. TypeScript reports a missing `access` too; this error is for code that was not type-checked.

### Fix

- Add `access: 'public'` to the definition of {route} when everyone may call it.
- Otherwise add the name that the guard of the route grants, such as `access: 'user'`.

## VIBE9309: Route without its guard

> The route {route} is for `{access}`, but no guard of {controller}.{method} grants `{access}`.

A route whose `access` is not `'public'` needs a guard that lets only those callers through. A guard class names what it grants with `static readonly access`. Guards of the method, of the controller and of `AppOptions.guards` count. A guard without that field, such as a rate limit, does not.

### Fix

- Add `@UseGuards()` with the guard for `{access}` to {method} or {controller}, or add the guard to `AppOptions.guards`.
- When the route has the right guard, add `static readonly access = '{access}'` to the guard class.
- When everyone may call the route, declare `access: 'public'` in the contract.
- In a test, pass the same options as the application, such as `...appOptions`.

## VIBE9313: Guard on a public route

> {controller}.{method} has the guard {guard}, which grants `{access}`, but its route {route} is public.

`access: 'public'` means that everyone may call the route. A guard that grants an access lets only some callers through, so one of the two is wrong. Nothing else would notice it: a guard that lets everyone pass on a public route, as the one of `@usevibejs/auth` does, leaves the route open although its code looks protected. This error is about the guards of the method, and about those of a controller whose routes are all public. A guard in `AppOptions.guards` may see public routes.

### Fix

- When only some callers may use {route}, declare their access in the contract, such as `access: 'user'`.
- When everyone may call it, remove {guard} from the `@UseGuards()` of {method} or {controller}.
- When {guard} does not decide who may call a route, remove `static readonly access` from its class.

## VIBE9310: Handler named after another route

> The method {controller}.{method} handles the route `{route}`, but `{method}` is another route of the contract.

A handler belongs to the route in its `@Handle()`, not to the route with its name. When a method has the name of one route and the decorator names another, two handlers were most likely swapped or a decorator was copied. If both routes return the same type, nothing else notices it: a request to one route runs the code of the other.

### Fix

- Change the decorator of {method} to `@Handle(contract.{method})`, and give `{route}` its own handler.
- When the decorator is right, rename the method to `{route}`.

## VIBE9307: Static method

> {decorator} is on the static method {controller}.{method}, but it needs an instance method.

Handlers run on the controller instance that the container creates, so they can use its injected fields. Method guards, interceptors, filters and metadata apply to those handlers.

### Fix

- Remove `static` from {controller}.{method}.
