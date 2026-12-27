---
title: Migrating to 0.2
description: The breaking changes of vibe.js 0.2 and how to update an app from 0.1.
---

# Migrating to 0.2

## Every route declares its access

A route definition has a new required field, `access`. It says who may call the route: `'public'`, or a name such as `'user'` that a guard grants. Without it, TypeScript reports the route and the server does not start ([VIBE9308](/errors/VIBE9308)).

1. Decide for each contract who may call its routes. The CLI package has a script that adds the field to every route without one. Its first argument is the access, then come the files:

   ```sh
   node node_modules/@usevibejs/cli/dist/codemods/route-access.js public contracts/src/health.contract.ts
   node node_modules/@usevibejs/cli/dist/codemods/route-access.js user contracts/src/todos.contract.ts contracts/src/users.contract.ts
   ```

   It changes calls of `get`, `post`, `put`, `patch` and `del` from `@usevibejs/contract`, also in tests, and never a route that has the field. Correct single routes by hand, and format the files afterwards. TypeScript reports what it could not change, such as a definition in a variable.

2. Add the name to the guard that protects those routes:

   ```ts
   import type { CanActivate, RequestContext } from '@usevibejs/server';
   // ---cut---
   export class SessionGuard implements CanActivate {
     static readonly access = 'user';

     canActivate(ctx: RequestContext): boolean {
       return ctx.cookies.get('session') !== undefined;
     }
   }
   ```

   A guard that grants more than one access has a list: `static readonly access = ['user', 'admin']`. A guard that does not check the caller, such as a rate limit, gets no field. For a guard class that a library returns, extend it: `class UserGuard extends createAuthGuard(auth) { static readonly access = 'user'; }`.

3. Run `vibejs check`. It reports every route that is not public and has no guard for its access ([VIBE9309](/errors/VIBE9309)). Add the name to its guard, add the missing guard, or declare the route `'public'` when everyone may call it.

A test that builds single modules needs the guards of the app too. Pass `...appOptions` to `Test.createTestingModule()`.

`vibejs generate resource` needs `--access` as well, for example `vibejs g resource users --access user`.

See [Access](../server/contracts.md#access) for the rules.
