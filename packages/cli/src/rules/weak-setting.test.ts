import { beforeAll, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

const SHARED = `
import { defineContract, del, get, post } from '@usevibejs/contract';
import { z } from 'zod';
export const items = defineContract('/items', {
  drop: get('/:id/drop', { access: 'user', params: z.object({ id: z.string() }) }),
  list: get('/', { access: 'user' }),
  remove: del('/:id', { access: 'user', invalidates: ['list'], params: z.object({ id: z.string() }), errors: { FAILED: 500 } }),
  login: post('/', { access: 'public', invalidates: [], body: z.object({ name: z.string(), password: z.string() }) }),
});
declare module '@usevibejs/server' { interface RequestState { userId?: string } }
export interface User { id: string; name: string; login: { passwordHash: string } }
export declare const user: User;
export class Store {
  items = new Map<string, string>();
  remove(id: string) { return this.items.delete(id); }
}
export class OwnError extends Error {}
`;

const cases: Record<string, string> = {
  'options of the app': `
    export const a: AppOptions = { basePath: '/api', /*!VIBE8717*/validateResponses: false, /*!VIBE8717*/trustProxy: true };
    export const b: AppOptions = { basePath: '/api', validateResponses: true, trustProxy: 'loopback' };
    export const c = { trustProxy: true, validateResponses: false };`,
  cookies: `
    export function set(ctx: RequestContext, seconds: number) {
      ctx.cookies.set('a', '1', { /*!VIBE8717*/httpOnly: false, /*!VIBE8717*/secure: false });
      ctx.cookies.set('a', '1', { /*!VIBE8717*/maxAge: seconds * 1000 });
      ctx.cookies.set('a', '1', { /*!VIBE8717*/maxAge: 24 * 60 * 60 * 1_000, httpOnly: true });
      ctx.cookies.set('a', '1', { maxAge: 24 * 60 * 60 });
      ctx.cookies.set('a', '1', { maxAge: (seconds * 1000) / 1000 });
      return { httpOnly: false, secure: false, maxAge: seconds * 1000 };
    }`,
  'a secret with a default': `
    export const Env = z.object({
      /*!VIBE8717*/SESSION_SECRET: z.string().min(8).default('change-me'),
      /*!VIBE8717*/'API_KEY': z.optional(z.string(), 'dev'),
      /*!VIBE8717*/DB_PASSWORD: z.pipe(z.string(), z.optional(z.string(), 'dev')),
      MAIL_TOKEN: z.string(),
      SMTP_PASSWORD: z.optional(z.string()),
      PORT: z.string().default('3000'),
      SIGNING_SECRET: 'a',
      JWT_SECRET: z.string().default(''),
    });
    export const secret = /*!VIBE8717*/process.env.SESSION_SECRET ?? 'change-me';
    export const key = /*!VIBE8717*/process.env['API_KEY'] || 'dev';
    export const host = process.env.HOST ?? 'localhost';
    export const none = process.env.API_KEY ?? '';
    export const sum = 1 + 2;
    export const computed = process.env[name()] ?? 'a';
    declare function name(): string;
    declare const process: { env: Record<string, string | undefined> };`,
  'a random value that somebody can guess': `
    export class Sessions {
      token = /*!VIBE8717*/Math.random();
      create() {
        const id = /*!VIBE8717*/Math.random().toString(36).slice(2);
        const code = String(Math.floor(/*!VIBE8717*/Math.random() * 1e6));
        let nonce = 0;
        nonce = /*!VIBE8717*/Math.random();
        const jitter = Math.random() * 100;
        const text = Math.random().toString();
        if (Math.random() > 0.5) return { id, code, sessionId: /*!VIBE8717*/Math.random() };
        setTimeout(() => {}, Math.random());
        [1].map(() => Math.random());
        return { jitter, nonce, text };
      }
    }`,
  'a secret in the log': `
    export class A {
      @Handle(items.login) login(ctx: Ctx<typeof items.login>) {
        const { password } = ctx.body;
        ctx.log.info('login', { body: /*!VIBE8717*/ctx.body });
        ctx.log.info('login', { /*!VIBE8717*/password });
        ctx.log.warn(\`login \${/*!VIBE8717*/ctx.body.password}\`);
        console.log(/*!VIBE8717*/user);
        console.log({ .../*!VIBE8717*/user });
        ctx.log.info('login', { name: ctx.body.name, id: user.id, size: password.length, at: new Date(), get no() { return 1; } });
        const hasPassword = password !== '';
        ctx.log.info('login', { hasPassword });
        ctx.log.info('login', { maybe: /*!VIBE8717*/maybe });
        ctx.log.info('login', { deep, list: [user], f: () => 1 });
        ctx.log.info('login', { req: ctx.req });
        ctx.log.info('login', { [user.id]: 1 });
        ctx.log.info(process.env.HOST ?? 'a');
        this.info(ctx.body);
        math.log(password);
      }
      info(value: unknown) { return value; }
    }
    declare const maybe: { token: string } | undefined;
    declare const deep: { a: { b: { c: { secret: string } } } };
    declare const process: { env: Record<string, string | undefined> };
    declare const math: { log(value: unknown): void };`,
  'who the client is': `
    export function read(ctx: RequestContext, headers: Map<string, string>) {
      cors({ origin: /*!VIBE8717*/() => true, credentials: true });
      cors({ origin: () => true });
      cors({ origin: ['https://a.example'], credentials: true });
      cors();
      headers.get('accept');
      return /*!VIBE8717*/ctx.req.headers.get('X-Forwarded-For') ?? /*!VIBE8717*/headers.get('x-real-ip') ?? ctx.ip;
    }`,
  'a GET route that removes': `
    @Controller(items)
    export class C {
      private readonly store = inject(Store);
      private readonly seen = new Map<string, number>();
      @Handle(items.drop) drop(ctx: Ctx<typeof items.drop>) {
        if (!/*!VIBE8717*/this.store.remove(ctx.params.id)) throw new HttpError(404, 'NOT_FOUND');
      }
      @Handle(items.list) list() {
        this.seen.delete('a');
        this.store.items.clear();
      }
      @Handle(items.remove) remove(ctx: Ctx<typeof items.remove>) {
        this.store.remove(ctx.params.id);
      }
      @Handle(undefined as never) nothing() {}
    }`,
  'a guard': `
    export class Open implements CanActivate {
      static readonly access = 'user';
      /*!VIBE8717*/canActivate(ctx: RequestContext) {
        if (!ctx.state.userId) { ctx.log.warn('no session'); console.log('no'); }
        return true;
      }
    }
    export class Loads implements CanActivate {
      canActivate(ctx: RequestContext) { ctx.state.userId = 'a'; return true; }
    }
    export class Throws implements CanActivate {
      static access = 'user';
      canActivate(ctx: RequestContext) { if (!ctx.state.userId) throw new HttpError(401, 'NO'); return true; }
    }
    export class Asks implements CanActivate {
      static access = 'user';
      canActivate(ctx: RequestContext) { return ctx.state.userId !== undefined; }
    }
    export class Calls implements CanActivate {
      static access = 'user';
      canActivate(ctx: RequestContext) { requireUser(ctx); return true; }
    }
    export class Nothing { canActivate = true; }
    export const guard = { canActivate() { return true; } };
    function requireUser(ctx: RequestContext) { if (!ctx.state.userId) throw new HttpError(401, 'NO'); }`,
  'the text of an internal error': `
    export function run(ctx: Ctx<typeof items.remove>, work: () => Promise<void>, given: Error) {
      try { void work(); } catch (error) {
        if (error instanceof OwnError) throw new HttpError(400, 'BAD', error.message);
        if (error instanceof Error) throw new HttpError(500, 'FAILED', /*!VIBE8717*/error.message);
        if (ctx.ip) ctx.fail('FAILED', /*!VIBE8717*/\`It failed: \${error}\`);
        if (ctx.ip) ctx.fail('FAILED', given.message);
        console.fail('FAILED', String(error));
        fail('FAILED', String(error));
        if (ctx.ip) ctx.fail('FAILED', given.cause!.message + ctx.url.href + missing.message);
        if (ctx.ip) ctx.fail('FAILED', /*!VIBE8717*/JSON.stringify(error));
        throw new HttpError(500, 'FAILED', 'Try again later', { cause: error });
      }
      return work().catch((error: unknown) => {
        throw new HttpError(500, 'FAILED', /*!VIBE8717*/error instanceof Error ? error.stack : String(error));
      });
    }
    declare function fail(code: string, detail: string): void;
    declare const console: { fail(code: string, detail: string): void };`,
};

const page: Record<string, string> = {
  'HTML that nobody made safe': `
    const all = [
      /*!VIBE8717*/trustHtml(comment.text),
      trustHtml(comment.html), trustHtml(comment.kind), trustHtml('<b>a</b>'), trustHtml(clean(comment.text)),
    ];
    declare const comment: { text: string; html: string; kind: '<b>' };
    declare function clean(text: string): string;`,
};
const mains: Record<string, string> = {
  'an app that ends at once': `
    const app = await VibeFactory.create(AppModule);
    await /*!VIBE8717*/app.listen(3000);
    declare const other: { listen(port: number): void };
    other.listen(1);
    listen();
    function listen() {}`,
  'an app that shuts down': `
    const app = await VibeFactory.create(AppModule);
    app.enableShutdownHooks();
    await app.listen(3000);`,
  'an app that somebody closes': `
    const app = await VibeFactory.create(AppModule);
    await app.listen(3000);
    await app.close();`,
};

let run: Awaited<ReturnType<typeof runCases>>;
beforeAll(async () => {
  run = await runCases(
    '.ts',
    cases,
    { 'src/items.contract.ts': SHARED },
    (
      source,
    ) => `import { Controller, cors, Handle, HttpError, inject, type AppOptions, type CanActivate, type Ctx, type RequestContext } from '@usevibejs/server';
import { z } from 'zod';
import { items, OwnError, Store, user } from './items.contract.ts';
export { Controller, cors, Handle, HttpError, inject, items, OwnError, Store, user, z };
export type All = [AppOptions, CanActivate, Ctx<typeof items.login>, RequestContext];
${source}
`,
  );
}, 60_000);

it('VIBE8717: HTML that nobody made safe', async () => {
  const [title] = Object.keys(page);
  const vibe = await runCases(
    '.vibe',
    page,
    {},
    (source) => `<script setup lang="ts">
import { trustHtml } from '@usevibejs/ui';
${source}
</script>

<template><p>{{ all.length }}</p></template>
`,
  );
  const { reported, marked } = vibe(title);
  expect(reported.filter((r) => r.startsWith('VIBE8717'))).toEqual(marked);
});

it('VIBE8717: an app that listens', async () => {
  const ts = await runCases(
    '.ts',
    mains,
    {},
    (source) => `import { Module, VibeFactory } from '@usevibejs/server';
@Module({}) class AppModule {}
${source}
`,
  );
  for (const title of Object.keys(mains)) {
    const { reported, marked } = ts(title);
    expect(reported.filter((r) => r.startsWith('VIBE8717'))).toEqual(marked);
  }
  const { diagnostics } = await runOn({
    'src/app.test.ts': `import { VibeFactory } from '@usevibejs/server';
class AppModule {}
await (await VibeFactory.create(AppModule)).listen(0);`,
  });
  expect(diagnostics.filter((d) => d.code === 'VIBE8717')).toEqual([]);
});

it.each(Object.keys(cases))('VIBE8717: %s', (title) => {
  const { reported, marked } = run(title);
  expect(reported.filter((r) => r.startsWith('VIBE8717'))).toEqual(marked);
});
