import { beforeAll, expect, it } from 'vitest';
import { runCases } from '../../test/rules.ts';

const SHARED = `
import { defineContract, get, post } from '@usevibejs/contract';
import { z } from 'zod';
export const items = defineContract('/items', {
  list: get('/', { access: 'public', query: z.object({ q: z.string() }), response: z.string() }),
  add: post('/', { access: 'user', invalidates: ['list'], body: z.object({ title: z.string(), size: z.number() }), response: z.string() }),
});
declare module '@usevibejs/server' { interface RequestState { userId?: string } }
`;

const cases: Record<string, string> = {
  'a field of a controller': `
    @Controller(items)
    class A {
      title = '';
      user: string | undefined;
      last: unknown;
      @Handle(items.add) add(ctx: Ctx<typeof items.add>) {
        const { title } = ctx.body;
        const text = title.trim();
        /*!VIBE8714*/this.title = text;
        /*!VIBE8714*/this.user ??= ctx.state.userId;
        /*!VIBE8714*/this.last = { at: 1, body: ctx.body };
        this.last = ctx.route;
        const { ip, route } = ctx;
        /*!VIBE8714*/this.last = ip;
        this.last = route;
        for (const letter of ctx.body.title) { /*!VIBE8714*/this.last = letter; }
        for (let i = 0; i < 1; i++) this.last = i;
        this.last = HttpError;
        return this.title;
      }
      @Handle(items.list) list({ query, log }: Ctx<typeof items.list>) {
        /*!VIBE8714*/this.title = query.q;
        this.last = log;
        this.last = this.last;
        return this.title;
      }
    }`,
  'a variable of the module, in a guard': `
    let current: string | undefined;
    export class Guard {
      canActivate(ctx: RequestContext) {
        const jar = ctx.cookies;
        /*!VIBE8714*/current = jar.get('session');
        return current !== undefined;
      }
    }`,
  'a service, through the functions of the project': `
    export class Service {
      private title = '';
      private readonly inner = inject(Inner);
      add(title: string, tags: string[]) {
        /*!VIBE8714*/this.title = title;
        this.inner.keep(title);
        tags.forEach((tag) => { /*!VIBE8714*/this.title = tag; });
        return this.title;
      }
    }
    class Inner {
      kept: string[] = [];
      last = '';
      keep(title: string, ...more: string[]) {
        this.kept = [...this.kept, title];
        /*!VIBE8714*/this.last = normalize(title) + more.length;
        if (more.length) this.keep(title);
      }
    }
    const normalize = (text: string) => text.trim();
    @Module({ providers: [Inner, { provide: Service, useClass: Service }] })
    class M {}
    @Controller(items)
    class B {
      service = inject(Service);
      @Handle(items.add) add({ body }: Ctx<typeof items.add>) {
        const { title: name } = body;
        return this.service.add(name, name.split(','));
      }
    }`,
  'the callback of a list of the request': `
    let last = '';
    export function read(req: Request) {
      new URL(req.url).searchParams.getAll('tag').forEach((tag) => { /*!VIBE8714*/last = tag; });
      return last;
    }`,
  'what is right': `
    let count = 0;
    let started: Date | undefined;
    class Query {
      text = '';
      set(text: string) { this.text = text; return this; }
    }
    @Controller(items)
    class C {
      private readonly byUser = new Map<string, string>();
      private entries: string[] = [];
      private ready = false;
      private readonly query = '';
      constructor() { this.ready = true; }
      onModuleInit() { this.ready = false; started = new Date(); }
      @Handle(items.add) add(ctx: Ctx<typeof items.add>) {
        const id = ctx.state.userId ?? '';
        this.byUser.set(id, ctx.body.title);
        this.entries = [...this.entries, ctx.body.title];
        count += ctx.body.size;
        let text = '';
        text = ctx.body.title;
        started = new Date();
        const cache: Record<string, string> = {};
        new Map;
        cache[id] = text;
        function helper(this: { x: string }) { this.x = text; }
        helper.call({ x: '' });
        return new Query().set(ctx.body.title).text + text + count + String(this.ready) + this.query;
      }
    }
    export const plain = (name: string) => { count = name.length; };`,
};

let run: Awaited<ReturnType<typeof runCases>>;
beforeAll(async () => {
  run = await runCases(
    '.ts',
    cases,
    { 'src/items.contract.ts': SHARED },
    (
      source,
    ) => `import { Controller, Handle, inject, Module, UseGuards, HttpError, type Ctx, type RequestContext } from '@usevibejs/server';
import { items } from './items.contract.ts';
export { Controller, Handle, inject, Module, UseGuards, HttpError, items };
export type Both = [Ctx<typeof items.add>, RequestContext];
${source}
`,
  );
}, 60_000);

it.each(Object.keys(cases))('VIBE8714: %s', (title) => {
  const { reported, marked } = run(title);
  expect(reported.filter((r) => r.startsWith('VIBE8714'))).toEqual(marked);
});
