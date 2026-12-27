import type { StandardSchemaV1 } from '@standard-schema/spec';
import { isRoute, type Route } from './contract.ts';
import { vibeError } from './errors.gen.ts';
import { isFilesBody, type FilesBody } from './files.ts';
import type { ParamKeys, RouteDef } from './route.ts';
import type { BuiltinErrorCode, Declared, Problem, RouteData, RouteErrorCode } from './types.ts';

/** The `code` of the problems the client creates itself, with `status` 0 when nothing answered. */
export type ClientErrorCode = 'NETWORK_ERROR' | 'ABORTED' | 'UNEXPECTED_RESPONSE';

export interface ClientOptions {
  /** Prepended to every route path: `/api` or `https://api.example.com/v1`. */
  baseUrl: string;
  /** Sends the requests; default the global `fetch`. Tests pass `app.fetch`. */
  fetch?: (request: Request) => Promise<Response>;
  /** Sent with every request; a function is called per request. When it fails, so does the call. */
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
}

export interface CallOptions {
  signal?: AbortSignal;
  headers?: HeadersInit;
}

type Errors<R extends Route> = NonNullable<Declared<R, 'errors'>>;

type FilesProblem<R extends Route> =
  Declared<R, 'body'> extends FilesBody
    ? Problem<'VIBE9506', 413> | Problem<'VIBE9507', 400> | Problem<'VIBE9508', 415>
    : never;

/** A declared error with its status literal, a files() failure, or a builtin or client error. */
export type ApiError<R extends Route> =
  | {
      [C in RouteErrorCode<R>]: Problem<C, Extract<Errors<R>[C & keyof Errors<R>], number>>;
    }[RouteErrorCode<R>]
  | FilesProblem<R>
  | Problem<BuiltinErrorCode | ClientErrorCode>;

/** What a call resolves to; it never rejects for HTTP or network failures. */
export type ApiResult<R extends Route> =
  | { readonly ok: true; readonly data: RouteData<R>; readonly response: Response }
  | { readonly ok: false; readonly error: ApiError<R>; readonly response: Response | undefined };

type Flat<T> = { [K in keyof T]: T[K] };
type In<S> = S extends StandardSchemaV1 ? StandardSchemaV1.InferInput<S> : never;
type BodyIn<R extends Route> =
  Declared<R, 'body'> extends FilesBody ? FormData : In<Declared<R, 'body'>>;
// An absent part is `?: never`, so an unknown key is still an excess property.
type Part<K extends string, T, Optional = {} extends T ? true : false> = [T] extends [never]
  ? { readonly [P in K]?: never }
  : Optional extends true
    ? { readonly [P in K]?: T }
    : { readonly [P in K]: T };

/** The input of a call: `params` for path params, then the declared query, headers and body. */
export type CallInput<R extends Route> = Flat<
  Part<
    'params',
    [ParamKeys<R['path']>] extends [never] ? never : Record<ParamKeys<R['path']>, string | number>
  > &
    Part<'query', In<Declared<R, 'query'>>> &
    Part<'headers', In<Declared<R, 'headers'>>> &
    Part<'body', BodyIn<R>, false>
>;

/** A route's call; `input` is optional when nothing in it is required. */
// The rules of `vibejs check` find the calls of a client by the name of this type.
export type CallFn<R extends Route> = (
  ...args: {} extends CallInput<R>
    ? [input?: CallInput<R>, options?: CallOptions]
    : [input: CallInput<R>, options?: CallOptions]
) => Promise<ApiResult<R>>;

interface Read {
  /**
   * Runs `listener` after each successful call of this client whose route names this one in
   * `invalidates`, with the `signal` of that call. Returns a function that stops it.
   */
  onStale(listener: StaleListener): () => void;
}
export type StaleListener = (signal: AbortSignal | undefined) => void;

/** A call of a client, with its route; one of a GET route also tells when its data is stale. */
export type Call<R extends Route> = CallFn<R> & { readonly route: R } & (R['method'] extends 'GET'
    ? Read
    : unknown);

/** One call per route of a contract, a record of contracts or nested records. */
export type Client<C> = {
  readonly [K in keyof C]: C[K] extends Route ? Call<C[K]> : Client<C[K]>;
};

interface Input {
  readonly params?: Readonly<Record<string, string | number>>;
  readonly query?: Readonly<Record<string, unknown>>;
  readonly headers?: HeadersInit;
  readonly body?: unknown;
}

type Result =
  | { readonly ok: true; readonly data: unknown; readonly response: Response }
  | { readonly ok: false; readonly error: Problem; readonly response: Response | undefined };

const TITLES = {
  NETWORK_ERROR: 'Network error',
  ABORTED: 'Request aborted',
  UNEXPECTED_RESPONSE: 'Unexpected response',
} as const;

function fail(
  code: ClientErrorCode,
  status: number,
  response: Response | undefined,
  detail?: string,
): Result {
  const error = { type: 'about:blank', title: TITLES[code], status, code };
  return { ok: false, error: detail === undefined ? error : { ...error, detail }, response };
}

const isProblem = (value: unknown): value is Problem =>
  typeof value === 'object' && value !== null && 'code' in value && typeof value.code === 'string';

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const aborted = (error: unknown) =>
  error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');

/** The result of a call that got no response. */
const unsent = (error: unknown) =>
  fail(aborted(error) ? 'ABORTED' : 'NETWORK_ERROR', 0, undefined, message(error));

// A signal with a function under this key gets each call that the signal is passed to.
const CALL = Symbol.for('vibejs.call');

type Listeners = Set<{ readonly route: Route; readonly listener: StaleListener }>;

/** The call of `route`; it tells the `listeners` of its client which reads a success makes stale. */
function callFn(route: Route, options: ClientOptions, listeners: Listeners) {
  const send = sender(route, options);
  const call = async (input?: Input, callOptions: CallOptions = {}): Promise<Result> => {
    const { signal } = callOptions;
    const hook: unknown = signal && Reflect.get(signal, CALL);
    if (typeof hook === 'function') hook(call);
    const result = await send(input, callOptions);
    // Also when the body of a success is unreadable: the server has made the change.
    if (result.response?.ok) {
      const reads = [...listeners].filter((read) =>
        route.invalidates.some((r) => r === read.route),
      );
      for (const { listener } of reads) listener(signal);
    }
    return result;
  };
  const onStale = (listener: StaleListener) => {
    const read = { route, listener };
    listeners.add(read);
    return () => void listeners.delete(read);
  };
  return Object.freeze(Object.assign(call, { route, onStale }));
}

function sender(route: Route, options: ClientOptions) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a bound route's def comes from a route builder
  const def = route.def as RouteDef;
  return async (input: Input = {}, call: CallOptions): Promise<Result> => {
    const path = route.path.replace(/:(\w+)/g, (_, param: string) => {
      const params = input.params ?? {};
      const value = Object.hasOwn(params, param) ? params[param] : undefined;
      const text = value === undefined ? '' : String(value);
      // `''`, `.` and `..` would build the URL of another route
      if (['', '.', '..'].includes(text)) throw vibeError('VIBE9091', { param, path: route.path });
      return encodeURIComponent(text);
    });
    const { location } = globalThis as { location?: Location };
    const url = new URL(
      options.baseUrl.replace(/\/$/, '') + path,
      location?.href ?? 'http://localhost',
    );
    for (const [key, value] of Object.entries(input.query ?? {})) {
      for (const item of [value].flat()) {
        if (item === undefined) continue;
        // oxlint-disable-next-line typescript/no-base-to-string -- query inputs are scalars or dates
        url.searchParams.append(key, item instanceof Date ? item.toISOString() : String(item));
      }
    }
    let body: BodyInit | undefined;
    const headers = new Headers();
    if (isFilesBody(def.body)) {
      if (!(input.body instanceof FormData)) throw vibeError('VIBE9092', { path: route.path });
      body = input.body;
    } else if (input.body !== undefined) {
      body = JSON.stringify(input.body);
      headers.set('content-type', 'application/json');
    }
    let base = options.headers;
    if (typeof base === 'function') {
      try {
        base = new Headers(await base());
      } catch (error) {
        return unsent(error);
      }
    }
    for (const init of [base, input.headers, call.headers]) {
      new Headers(init).forEach((value, name) => headers.set(name, value));
    }
    const request = new Request(url, { method: route.method, headers, body, signal: call.signal });

    let response: Response;
    try {
      response = await (options.fetch ? options.fetch(request) : fetch(request));
    } catch (error) {
      return unsent(error);
    }

    if (!response.ok) {
      if (/^application\/problem\+json\b/i.test(response.headers.get('content-type') ?? '')) {
        // A JSON body is never an Error, so a read failure stays distinguishable from the problem.
        const problem: unknown = await response.json().catch((error: unknown) => error);
        if (aborted(problem)) return fail('ABORTED', 0, response, message(problem));
        if (isProblem(problem)) return { ok: false, error: problem, response };
      }
      return fail('UNEXPECTED_RESPONSE', response.status, response);
    }
    if (def.response && !('~standard' in def.response))
      return { ok: true, data: response, response };
    if (!def.response || response.status === 204) return { ok: true, data: undefined, response };
    try {
      return { ok: true, data: await response.json(), response };
    } catch (error) {
      if (aborted(error)) return fail('ABORTED', 0, response, message(error));
      return fail('UNEXPECTED_RESPONSE', response.status, response, message(error));
    }
  };
}

function build(node: object, options: ClientOptions, listeners: Listeners): object {
  const entries = Object.entries(node).flatMap(([key, value]: [string, unknown]) => {
    if (isRoute(value)) return [[key, callFn(value, options, listeners)]];
    return typeof value === 'object' && value !== null
      ? [[key, build(value, options, listeners)]]
      : [];
  });
  return Object.freeze(Object.fromEntries(entries));
}

/**
 * Builds one call per route of a contract, a record of contracts or nested records. A call
 * resolves to an `ApiResult` and never rejects for HTTP or network failures.
 */
export function createClient<const C extends object>(
  contracts: C,
  options: ClientOptions,
): Client<C> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- build() mirrors Client<C> key by key
  return build(contracts, options, new Set()) as Client<C>;
}
