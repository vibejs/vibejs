import { vibeError } from './errors.gen.ts';
import { checkPath, isRouteSpec, type HttpMethod, type RouteSpec } from './route.ts';

/** A route bound to a contract: `path` is the full path and `name` its key in the contract. */
export interface Route<
  M extends HttpMethod = HttpMethod,
  P extends string = string,
  D = unknown,
> extends RouteSpec<M, P, D> {
  readonly name: string;
  /** The routes that `def.invalidates` names; empty for a GET route. */
  readonly invalidates: readonly Route<'GET'>[];
}

/** The bound routes of `defineContract(Pre, R)`; a route path `/` adds nothing to the prefix. */
export type Contract<Pre extends string, R> = {
  readonly [K in keyof R]: R[K] extends RouteSpec<infer M, infer P, infer D>
    ? Route<M, P extends '/' ? Pre : `${Pre}${P}`, D>
    : never;
};

type Reads<R> = { [K in keyof R]: R[K] extends RouteSpec<'GET'> ? K : never }[keyof R];
type Named<S> = S extends { readonly def: { readonly invalidates: readonly (infer I)[] } }
  ? Extract<I, string>
  : never;

// Requires that each name in `invalidates` is a GET route of `R`, with a type that says so; a plain
// `string` is left to the check at runtime.
type Checked<R, Names = Reads<R>> = {
  readonly [K in keyof R]: string extends Named<R[K]>
    ? unknown
    : [Exclude<Named<R[K]>, Names>] extends [never]
      ? unknown
      : `invalidates: "${Exclude<Named<R[K]>, Names>}" is not a GET route of this contract`;
};

// A registry symbol, so routes from duplicate copies of this package are still recognized.
const BRAND = Symbol.for('vibejs.route');

/** The routes that `def.invalidates` of `route` names, checked for code without types. */
function staleReads(
  { method, name, def }: Route,
  contract: Readonly<Record<string, Route>>,
): Route<'GET'>[] {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every route def is an object
  const { invalidates } = def as { readonly invalidates?: unknown };
  const wrong = (reason: string) => vibeError('VIBE9007', { key: name, reason });
  if (method === 'GET') {
    if (invalidates !== undefined) throw wrong('a GET route changes nothing');
    return [];
  }
  if (!Array.isArray(invalidates)) throw vibeError('VIBE9006', { key: name, method });
  return invalidates.map((entry: unknown) => {
    const read =
      typeof entry === 'string' && Object.hasOwn(contract, entry) ? contract[entry] : entry;
    if (!isRoute(read)) throw wrong(`"${String(entry)}" is not a route of this contract`);
    if (!isRead(read)) throw wrong(`"${read.name}" is not a GET route`);
    return read;
  });
}

const isRead = (route: Route): route is Route<'GET'> => route.method === 'GET';

/**
 * Binds route specs under a path prefix such as `/users`. Returns a frozen record of new frozen
 * routes; each keeps the spec's `def` object as is.
 */
export function defineContract<const Pre extends string, const R extends Record<string, RouteSpec>>(
  prefix: Pre,
  routes: R & Checked<R>,
): Contract<Pre, R>;
export function defineContract(
  prefix: string,
  routes: Record<string, unknown>,
): Readonly<Record<string, Route>> {
  checkPath(prefix, true);
  const bound = Object.entries(routes).map(([name, spec]) => {
    if (!isRouteSpec(spec)) throw vibeError('VIBE9003', { key: name });
    const path = spec.path === '/' ? prefix : prefix + spec.path;
    const params = checkPath(path, false);
    const param = params.find((p, i) => params.indexOf(p) !== i);
    if (param !== undefined) throw vibeError('VIBE9002', { path, param });
    const { method, def } = spec;
    const invalidates: Route<'GET'>[] = [];
    return Object.freeze({ method, path, def, name, invalidates, [BRAND]: true });
  });
  // fromEntries defines own properties, so a `__proto__` key stays a route.
  const contract: Record<string, Route> = Object.fromEntries(bound.map((r) => [r.name, r]));
  // After every route is bound, so a route can name one that is declared below it.
  for (const route of bound) {
    route.invalidates.push(...staleReads(route, contract));
    Object.freeze(route.invalidates);
  }
  return Object.freeze(contract);
}

/** True for a route bound by `defineContract`, including one from another copy of this package. */
export function isRoute(value: unknown): value is Route {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getOwnPropertyDescriptor(value, BRAND)?.value === true
  );
}
