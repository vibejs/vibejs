import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

const CONTRACT = `
import { defineContract, del, type RouteDef } from '@usevibejs/contract';
const access = 'public';
const status: number = 404;
export const errors = { GONE: 410 } as const;
const loose: RouteDef<'/loose'> = { access, errors: { GONE: 410 } };
export const items = defineContract('/items', {
  remove: del('/:id', { access, invalidates: [], errors: { GONE: 410 } }),
  two: del('/two/:id', { access, invalidates: [], errors: { GONE: 410, LOCKED: 423 } }),
  open: del('/open/:id', { access, invalidates: [], errors: { GONE: status } }),
  own: del('/own/:id', { access, invalidates: [], errors: { FORBIDDEN: 403, VALIDATION_FAILED: 400 } }),
  none: del('/none/:id', { access, invalidates: [] }),
  loose: del('/loose', loose),
});
`;

const SHARED = `
import { type RequestContext, HttpError, inject, token } from '@usevibejs/server';
export class GoneError extends Error {}
export class Gone extends HttpError {
  constructor() { super(410, 'GONE'); }
}
export class Failure extends HttpError {}
export class Items {
  readonly #all = new Set<string>();
  find(id: string) { return this.#all.has(id); }
  take(id: string): void { if (!this.#all.delete(id)) throw new GoneError(id); }
  drop(id: string): void { if (!this.#all.delete(id)) throw new Gone(); }
  state(id: string): 'GONE' | 'LOCKED' { return this.#all.has(id) ? 'GONE' : 'LOCKED'; }
  each(run: (id: string) => void): void { for (const id of this.#all) run(id); }
  get size() { return this.#all.size; }
}
export interface Repo { drop(id: string): void }
export const REPO = token<Repo>('Repo');
export const CLOCK = token<() => number>('Clock');
export abstract class Base { abstract drop(id: string): void; keep(id: string): string { return id; } }
export class Derived extends Base { drop(id: string): void { throw new HttpError(410, 'GONE', id); } }
export class Fake {
  read(id: string): string { return id; }
}
export const providers = [{ provide: Fake, useValue: { read: () => { throw new Gone(); } } }];
export class GoneFilter {
  catch(error: unknown) { return error instanceof GoneError ? new HttpError(410, 'GONE') : undefined; }
}
export class OtherFilter {
  catch(error: unknown) { return error instanceof RangeError ? new HttpError(400, 'RANGE') : undefined; }
}
export class CodeFilter {
  catch(error: unknown) { return error instanceof Error ? new HttpError(410, error.message) : undefined; }
}
export class LockGuard {
  readonly items = inject(Items);
  canActivate(ctx: RequestContext): boolean {
    if (this.items.find(ctx.requestId)) throw new HttpError(423, 'LOCKED');
    return true;
  }
}
export enum Code { Gone = 'GONE' }
export const codes = { gone: 'GONE' } as const;
export const missing = (): never => { throw new Gone(); };
export function overloaded(id: string): void;
export function overloaded(id: number): void;
export function overloaded(id: string | number): void { if (!id) throw new Gone(); }
export const quiet = (id: string): string => id.trim();
export declare function ambient(id: string): void;
export default missing;
`;

/** A class with the handler `remove`; `/*!*\/` marks the decorator that is reported. */
const found: Record<string, string> = {
  'a handler that does nothing about it': `/*!VIBE8705*/@Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { this.items.find(ctx.params.id); }`,
  'an error class that nothing turns into the code': `/*!VIBE8705*/@Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { this.items.take(ctx.params.id); }`,
  'a filter for other errors': `/*!VIBE8705*/@Handle(items.remove)
  @UseFilters(OtherFilter)
  remove(ctx: Ctx<typeof items.remove>) { this.items.take(ctx.params.id); }`,
  'another code': `/*!VIBE8705*/@Handle(items.remove)
  remove() { throw new HttpError(410, 'NOT_FOUND'); }`,
  'another status': `/*!VIBE8705*/@Handle(items.remove)
  remove() { throw new HttpError(404, 'GONE'); }`,
  'one of two codes': `/*!VIBE8705*/@Handle(items.two)
  two(ctx: Ctx<typeof items.two>) { ctx.fail('GONE'); }`,
  'calls of packages, of the language and of functions without the code': `/*!VIBE8705*/@Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) {
    z.string().parse(quiet(ctx.params.id));
    ctx.log.info(JSON.stringify([...new Map([['a', 1]]).keys()].map((x) => quiet(x))));
    this.items.each((id) => { quiet(id); });
    this.local(this.items.size);
    [1].forEach(this.arrow);
  }
  readonly arrow = (n: number) => n + 1;
  readonly typed: (id: string) => string = (id) => id;
  local(n: number, step = quiet) { this.typed('a'); const twice = (m: number) => m * 2; step('a'); return twice(n); }`,
  'an error class without a constructor': `/*!VIBE8705*/@Handle(items.remove)
  remove() { class Plain {} class More extends Plain { constructor() { super(); } } new Plain; throw new More(); }`,
};

const fine: Record<string, string> = {
  'ctx.fail': `@Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { if (!this.items.find(ctx.params.id)) ctx.fail('GONE'); }`,
  'ctx.fail with a value that is one of the codes': `@Handle(items.two)
  two(ctx: Ctx<typeof items.two>) { ctx.fail(this.items.state(ctx.params.id)); }`,
  'a service that throws an HttpError': `@Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { this.items.drop(ctx.params.id); }`,
  'an HttpError class of the project': `@Handle(items.remove)
  remove() { throw new Failure(410, 'GONE'); }`,
  'a guard and a filter around the handler': `@Handle(items.two)
  @UseGuards(LockGuard)
  @UseFilters(GoneFilter)
  two(ctx: Ctx<typeof items.two>) { this.items.take(ctx.params.id); }`,
  'an imported function': `@Handle(items.remove)
  remove() { missing(); }`,
  'an overloaded function': `@Handle(items.remove)
  remove() { overloaded('a'); }`,
  'a function that is passed on': `@Handle(items.remove)
  remove() { [1].forEach(missing); }`,
  'a function in an object': `@Handle(items.remove)
  remove() { const all = { missing }; all.missing(); }`,
  'a default import': `@Handle(items.remove)
  remove() { fallback(); }`,
  'an enum': `@Handle(items.remove)
  remove() { throw new HttpError(410, Code.Gone); }`,
  'a constant': `@Handle(items.remove)
  remove() { return new Response(JSON.stringify({ code: codes.gone }), { status: 410 }) as unknown as void; }`,
  'a status that is not known': `@Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { throw new HttpError(Number(ctx.params.id), 'GONE'); }`,
  'a route whose status is not known': `@Handle(items.open)
  open() { throw new HttpError(404, 'GONE'); }`,
  'a code that the server answers itself': `@Handle(items.own)
  own() {}`,
  'a route without errors, or with ones that are not known': `@Handle(items.none)
  none() {}
  @Handle(items.loose)
  loose() {}`,
  'an unknown code': `@Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { throw new HttpError(410, ctx.params.id); }`,
  'a filter that takes the code from the error': `@Handle(items.remove)
  @UseFilters(CodeFilter)
  remove(ctx: Ctx<typeof items.remove>) { this.items.take(ctx.params.id); }`,
  'an interface': `readonly repo = inject(REPO);
  @Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { this.repo.drop(ctx.params.id); }`,
  'an injected function': `readonly now = inject(CLOCK);
  @Handle(items.remove)
  remove() { this.now(); }`,
  'an abstract class': `readonly base = inject<Base>(Derived);
  @Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { this.base.drop(ctx.params.id); }`,
  'a method that a subclass can replace': `readonly base = inject<Base>(Derived);
  @Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { this.base.keep(ctx.params.id); }`,
  'a class that a token stands for': `readonly shaped = inject(SHAPED);
  @Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { this.shaped.read(ctx.params.id); }`,
  'a class that a provider replaces': `readonly fake = inject(Fake);
  @Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { this.fake.read(ctx.params.id); }`,
  'a function without a body': `@Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { ambient(ctx.params.id); }`,
  'a value of any type': `@Handle(items.remove)
  remove() { JSON.parse('1').run(); }`,
  'a function of an injected object': `@Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { const { run } = inject(REPOS); run(ctx.params.id); }`,
  'an element of a list': `@Handle(items.remove)
  remove(ctx: Ctx<typeof items.remove>) { LIST[0]!(ctx.params.id); }`,
  'an instance that a package gets': `@Handle(items.remove)
  remove() { z.instanceof(Items).parse(this.items); }`,
  'a package that knows vibe.js': `@Handle(items.remove)
  @UseGuards(PackageGuard)
  remove() { packageCheck(); }`,
  'a package that has no name': `@Handle(items.remove)
  remove() { nameless(); }`,
  'something else than a handler': `@Other(items.remove)
  remove() {}
  @Handle
  two() {}`,
  'an exception': `// vibe-allow VIBE8705: the database answers it
  @Handle(items.remove)
  remove() {}`,
};

const wrap = (source: string) => `
import { Handle, HttpError, inject, token, UseFilters, UseGuards, type Ctx } from '@usevibejs/server';
import { packageCheck, PackageGuard } from 'vibe-package';
import * as z from 'zod';
import { nameless } from 'nameless';
import { items } from './contract.ts';
import fallback, { ambient, type Base, CLOCK, Code, codes, CodeFilter, Derived, Failure, Fake, GoneFilter, Items, LockGuard, missing, OtherFilter, overloaded, quiet, REPO } from './shared.ts';
declare const Other: (route: unknown) => MethodDecorator;
class Shaped { read(id: string): string { return id; } }
const SHAPED = token<Shaped>('Shaped');
const REPOS = token<{ run: (id: string) => void }>('Repos');
declare const ANY = token('Any');
void ANY;
declare const LIST: ((id: string) => void)[];
export class ItemsController {
  readonly items = inject(Items);
  ${source}
}
`;

const PACKAGE = {
  'node_modules/nameless/index.d.ts': 'export declare function nameless(): void;',
  'node_modules/vibe-package/package.json':
    '{ "name": "vibe-package", "types": "index.d.ts", "peerDependencies": { "@usevibejs/server": "*" } }',
  'node_modules/vibe-package/index.d.ts':
    'export declare class PackageGuard { canActivate(): boolean }\nexport declare function packageCheck(): void;',
};

let result: Awaited<ReturnType<typeof runCases>>;
beforeAll(async () => {
  result = await runCases(
    '.ts',
    { ...found, ...fine },
    { 'src/contract.ts': CONTRACT, 'src/shared.ts': SHARED, 'src/app.module.ts': '', ...PACKAGE },
    wrap,
  );
});

const app = (options: string, body: string, file = 'src/app.module.ts') =>
  runOn({
    ...PACKAGE,
    'src/contract.ts': CONTRACT,
    'src/shared.ts': SHARED,
    [file]: `
import { Controller, Handle, HttpError, UseGuards, VibeFactory, type AppOptions } from '@usevibejs/server';
import { PackageGuard } from 'vibe-package';
import { items } from './contract.ts';
import { GoneError, GoneFilter } from './shared.ts';
const filters = [GoneFilter];
${options}
@Controller(items)
@UseGuards()
export class ItemsController {
  @Handle(items.remove)
  remove() { ${body} }
}`,
  });
const messages = async (options: string, body = 'throw new GoneError()', file?: string) =>
  (await app(options, body, file)).diagnostics
    .filter((d) => d.code === 'VIBE8705')
    .map((d) => d.message);
const never =
  'The route of ItemsController.remove declares the error `GONE`, but the handler never answers with it.';

describe('VIBE8705', () => {
  it.each(Object.keys(found))('reports %s', (title) => {
    const { reported, marked } = result(title);
    expect(marked).toHaveLength(1);
    expect(reported).toEqual(marked);
  });

  it.each(Object.keys(fine))('accepts %s', (title) => {
    expect(result(title).reported).toEqual([]);
  });

  it('knows the enhancers of the whole app', async () => {
    const none = 'export const appOptions: AppOptions = { filters: [] };';
    expect(await messages(none)).toEqual([never]);
    expect(await messages('export const appOptions: AppOptions = { filters };')).toEqual([]);
    expect(await messages('export const appOptions = { filters: [GoneFilter] };')).toEqual([]);
    expect(
      await messages('export const appOptions: AppOptions = { guards: [PackageGuard] };'),
    ).toEqual([]);
    const query = 'export const query: { filters: unknown[] } = { ...{}, filters: [GoneFilter] };';
    expect(await messages(query)).toEqual([never]);
  });

  it('names the status that the client gets', async () => {
    expect(await messages('', "throw new HttpError(404, 'GONE')")).toEqual([
      'The route of ItemsController.remove declares the error `GONE`, but the handler answers it with 404 instead of 410.',
    ]);
  });

  it('reads a controller without decorators and modifiers', async () => {
    const plain = '} } class Plain { @Handle(items.remove) remove() {';
    expect(await messages('', `throw new HttpError(410, 'GONE'); ${plain}`)).toEqual([
      never.replace('ItemsController', 'Plain'),
    ]);
  });

  it('reports nothing without the app module, which has the enhancers of the whole app', async () => {
    expect(await messages('', undefined, 'src/items.controller.ts')).toEqual([]);
  });

  it('leaves a controller alone that another class extends', async () => {
    const more = 'export class More extends ItemsController {}';
    expect(await messages('', `} } ${more} export class Rest { rest() {`)).toEqual([]);
  });
});
