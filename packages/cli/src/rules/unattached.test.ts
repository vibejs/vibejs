import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

/** One file each, in which nothing is imported from outside of `lib.ts`. */
const cases: Record<string, string> = {
  'a bare call': `/*!VIBE8706*/cors({ origin: 'https://a.test' });`,
  'a bare call with void, await or new': `void /*!VIBE8706*/cors({ origin: '*' }); await /*!VIBE8706*/later(); /*!VIBE8706*/new AuthGuard();`,
  'a decorator without @': `/*!VIBE8706*/UseGuards(AuthGuard);`,
  'a dynamic module': `/*!VIBE8706*/ConfigModule.forRoot('a');`,
  'a guard class made by a call': `/*!VIBE8706*/roleGuard('admin');`,
  'an unused variable': `const /*!VIBE8706*/a = cors({ origin: '*' }); const /*!VIBE8706*/b = createPlug(); const /*!VIBE8706*/c = roleGuard('admin'); const /*!VIBE8706*/d = new AuthGuard(); void a; b; console.log(c); type D = typeof d; export let e: D;`,
  'an unused variable in a function': `export function /*!VIBE8706*/start(app: App) { const /*!VIBE8706*/router = createPlug(); app.mount('#app'); }`,
  'an unused list': `const /*!VIBE8706*/list: Middleware[] = [cors({ origin: '*' })]; const /*!VIBE8706*/pair = [cors({ origin: '*' }), log] as const;`,
  'an unused literal': `const /*!VIBE8706*/toast = { install(app: App) { app.provide('toast', 1); } }; const /*!VIBE8706*/Role = class { canActivate(ctx: RequestContext) { return !!ctx.ip; } };`,
  'an unused function': `const /*!VIBE8706*/mw: Middleware = async (req, next) => next(req); function /*!VIBE8706*/title(app: App) { app.provide('a', title); } const /*!VIBE8706*/auth: NavigationGuard = (to) => to.path !== '/a'; function /*!VIBE8706*/again(to: RouteLocation) { return to.path !== '/a' ; }`,
  'an unused factory': `const /*!VIBE8706*/makeCors = () => cors({ origin: '*' }); function /*!VIBE8706*/makePlugin(): Plugin { return () => {}; } async function /*!VIBE8706*/lazy() { return createPlug(); }`,
  'an unused class': `class /*!VIBE8706*/A implements CanActivate { canActivate() { return true; } } class /*!VIBE8706*/B { canActivate(ctx: RequestContext) { return !!ctx.ip; } } class /*!VIBE8706*/C implements Interceptor { intercept(_: RequestContext, next: () => Promise<unknown>) { return next(); } } class /*!VIBE8706*/D implements ExceptionFilter { catch(): undefined { D.name; } } @Module({}) class /*!VIBE8706*/E {}`,
  'an export that no file names': `export const /*!VIBE8706*/lonely = cors({ origin: '*' }); export class /*!VIBE8706*/LonelyGuard implements CanActivate { canActivate() { return true; } } @Module({ providers: [LonelyGuard] }) export class /*!VIBE8706*/LonelyModule {} const /*!VIBE8706*/lonelyToo = createPlug(); export { lonelyToo, lonelyToo as lonelyThree };`,
  'an export that a file only imports, comments on or tests': `export const /*!VIBE8706*/onlyImported = cors({ origin: '*' }); export const /*!VIBE8706*/onlyTested = cors({ origin: '*' }); export class /*!VIBE8706*/OnlyProvided implements CanActivate { canActivate() { return true; } }`,
  'a getter with a value of its own': `const { a } = { a: cors({ origin: '*' }) }; let b; export let c: Middleware; export const n = 1; const text = String(1); export { a, b, text };`,

  'attached things': `createApp({} as never).use(createHead()).use(plugin); const mw = cors({ origin: '*' }); export const appOptions: AppOptions = { middleware: [mw] }; const auth: NavigationGuard = () => true; router.beforeEach(auth); @UseGuards(AuthGuard) @Controller({} as never) class Todos {} export const t = Todos;`,
  'attached modules': `@Module({ imports: [ConfigModule.forRoot('a')], exports: [ConfigModule] }) class Inner {} @Module({ imports: [Inner] }) export class AppModule {}`,
  'a provider for a token': `class Mine implements CanActivate { canActivate() { return true; } } @Module({ providers: [{ provide: 'guard', useClass: Mine }] }) export class AppModule {}`,
  'an export that another file uses': `export const usedMiddleware = cors({ origin: '*' }); export const renamed = cors({ origin: '*' }); const local = cors({ origin: '*' }); export { local as exportedLocal }; @Module({}) export class UsedModule {} export class ProvidedGuard implements CanActivate { canActivate() { return true; } }`,
  'a default export': `export default cors({ origin: '*' });`,
  'a default function and a renamed default': `const x = cors({ origin: '*' }); export { x as default };`,
  'a default class': `export default class implements CanActivate { canActivate() { return true; } }`,
  'a default plugin': `export default function plug(app: App) { app.provide('a', 1); }`,
  'a base class': `abstract class Base implements CanActivate { abstract canActivate(): boolean; }`,
  'values that exist already': `useHeadClient(); createHead(); inject(AuthGuard); registry.get('a'); plugin.configure();`,
  'a call that attaches its result': `export function setup(app: App) { const head = createHead(); app.use(head); return head; } export function /*!VIBE8706*/boot(app: App) { setup(app); } function init() { const mw = cors({ origin: '*' }); all.push(mw); return mw; } init(); let last: Middleware; function keep() { last = cors({ origin: '*' }); return last; } keep(); export const l = [1, () => last];`,
  'a hook that the server does not know': `class Log implements OnModuleInit { onModuleInit() {} /*!VIBE8706*/onModuleStart() {} onApplicationShutdown() {} onApplicationReady() {} begin() { this.onApplicationReady(); } onChange() {} } export const logs = [Log];`,
  'other functions, objects and calls': `const path = (to: RouteLocation, n: number) => to.path + n; const isOn = (route: RouteLocation) => route.path === '/a'; const send = (req: Request) => fetch(req); const both = (req: Request, n: number) => [req, n]; const box = { install: () => 1, module: 1 }; declare function load(url: string): Promise<Response>; const promise = load('/a'); const mixed: [Middleware, number] = [log, 1]; const some: Middleware | { a: 1 } = log; load('/a'); declare function nothing(): Middleware; const none = () => {}; const loose: any = () => log; const either: Middleware | undefined = log; export const maybe: (() => void) | string = () => {}; class Plain { catch() {} } new Plain(); const same = (m: Middleware) => m; same(log); Object.assign(log, { a: 1 }); declare const wide: Middleware & { b: 1 }; Object.assign(wide, { a: 1 });`,
};

const files = {
  'src/lib.ts': `import type { App as UiApp, Plugin } from '@usevibejs/ui';
import { cors, type CanActivate, type DynamicModule, type Middleware } from '@usevibejs/server';
export type { UiApp };
export declare const plugin: { install(app: UiApp): void; configure(): typeof plugin };
export declare const all: Middleware[];
export declare const registry: Map<string, Plugin>;
export declare function later(): Promise<Middleware>;
export declare function createPlug(): { tags(): string[] } & Plugin;
export declare function useHeadClient(): Plugin;
export declare function roleGuard(role: string): new () => CanActivate;
export class ConfigModule { static forRoot(a: string): DynamicModule { return { module: ConfigModule, providers: [{ provide: 'a', useValue: a }] }; } }
export class AuthGuard implements CanActivate { canActivate() { return true; } }
export const log: Middleware = (req, next) => next(req);
export const c = cors({ origin: '*' });
`,
  'src/user.ts': `import { usedMiddleware, renamed as other, exportedLocal, ProvidedGuard, UsedModule } from './case.ts';
import { onlyImported } from './case.ts';
// onlyImported onlyTested
/** onlyTested */
export const list = [usedMiddleware, other, exportedLocal, ProvidedGuard, UsedModule];
export const m = { providers: [OnlyProvided], exports: [OnlyProvided] };
`,
  'src/some.test.ts': `import { onlyTested } from './case.ts'; onlyTested;`,
};
const IMPORTS = `import { createApp, createHead, type App, type Plugin } from '@usevibejs/ui';
import type { NavigationGuard, RouteLocation, Router } from '@usevibejs/ui/router';
import { Controller, cors, inject, Module, UseGuards, type AppOptions, type CanActivate, type ExceptionFilter, type Interceptor, type Middleware, type OnModuleInit, type RequestContext } from '@usevibejs/server';
import { all, AuthGuard, ConfigModule, createPlug, later, log, plugin, registry, roleGuard, useHeadClient } from './lib.ts';
declare const router: Router;
`;

let result: Awaited<ReturnType<typeof runCases>>;
beforeAll(async () => {
  result = await runCases('.ts', cases, files, (source) => `${IMPORTS}${source}\n`);
}, 60_000);

describe('a file', () => {
  it.each(Object.keys(cases))('%s', (title) => {
    const { reported, marked } = result(title);
    expect(reported).toEqual(marked);
  });
});

const CORS = `import { cors } from '@usevibejs/server';\n`;
const unused = (name: string) => `${CORS}export const ${name} = cors({ origin: '*' });\n`;
/** A tsconfig project in `dir`. */
const project = (dir: string) => ({
  [`${dir}/tsconfig.json`]: `{ "extends": "../tsconfig.options.json", "compilerOptions": { "composite": true }, "include": ["."] }`,
});
/** The files in which something is reported. */
const reportedIn = async (more: Record<string, string>) =>
  (await runOn(more)).diagnostics.map((d) => `${d.code} ${d.loc}`);

it('reads the variables of a component', async () => {
  const { diagnostics } = await runOn({
    'src/A.vibe': `<script setup lang="ts">
import { createPlug } from './plug.ts';
const head = createPlug();
const shown = createPlug();
</script>

<template><p>{{ shown }}</p></template>
`,
    'src/plug.ts': `import type { Plugin } from '@usevibejs/ui';\nexport declare function createPlug(): Plugin;\n`,
  });
  expect(diagnostics).toMatchObject([
    {
      code: 'VIBE8706',
      loc: 'src/A.vibe:3:7',
      message: 'The plugin `head` is created but never attached, so the app runs without it.',
      fixes: expect.arrayContaining(['Attach it: `app.use(head)` before `app.mount()`.']),
    },
  ]);
}, 60_000);

it('reports no export of a package, or of a file that is imported as a whole', async () => {
  const found = await reportedIn({
    'src/alone.ts': unused('alone'),
    'src/star.ts': unused('starred'),
    'src/lazy.ts': unused('lazy'),
    'src/barrel.ts': `export * from './behind.ts'; export * from './barrel.ts';`,
    'src/behind.ts': unused('behind'),
    'src/other.ts': `export * from './dropped.ts';`,
    'src/dropped.ts': unused('dropped'),
    'src/lib/package.json': '{ "exports": "./index.ts" }',
    'src/lib/index.ts': `export * from '../public.ts';\n${unused('own')}`,
    'src/public.ts': unused('offered'),
    'src/main.ts': `import * as star from './star.ts'; import * as barrel from './barrel.ts'; export const all = [star, barrel, import('./lazy.ts')];`,
  });
  expect(found).toEqual(['VIBE8706 src/alone.ts:2:14', 'VIBE8706 src/dropped.ts:2:14']);
}, 60_000);

it('looks for the export in the files of every tsconfig project', async () => {
  const found = await reportedIn({
    'tsconfig.json': '{ "files": [], "references": [{ "path": "./a" }, { "path": "./b" }] }',
    ...project('a'),
    ...project('b'),
    'a/one.ts': `${CORS}export const one = cors({ origin: '*' });\nexport const two = cors({ origin: '*' });\n`,
    'b/main.ts': `import { one } from '../a/one.ts';\nexport const options = { list: [one] };\n`,
  });
  expect(found).toEqual(['VIBE8706 a/one.ts:3:14']);
}, 60_000);

it('reports nothing exported in a project with import.meta.glob()', async () => {
  const found = await reportedIn({
    'src/one.ts': `${CORS}export const one = cors({ origin: '*' });\n`,
    'src/main.ts': `export const all = import.meta.glob('./*.ts');\n`,
  });
  expect(found).toEqual([]);
}, 60_000);
