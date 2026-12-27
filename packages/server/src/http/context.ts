import type {
  HttpMethod,
  Route,
  RouteBody,
  RouteDef,
  RouteErrorCode,
  RouteFiles,
  RouteHeaders,
  RouteParams,
  RouteQuery,
} from '@usevibejs/contract';
import type { Logger } from '../logger.ts';
import type { MetadataKey } from '../module/decorators.ts';
import type { RouteBinding } from '../module/graph.ts';
import { createCookies, type Cookies } from './cookies.ts';
import { HttpError } from './errors.ts';

/**
 * Per-request values that guards and interceptors share with handlers. Add fields by augmentation:
 * `declare module '@usevibejs/server' { interface RequestState { user?: User } }`.
 */
// oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type -- filled by declaration merging
export interface RequestState {}

/** What guards, interceptors and filters see of a request. */
export interface RequestContext {
  readonly req: Request;
  readonly url: URL;
  readonly route: Route<HttpMethod, string, RouteDef>;
  readonly requestId: string;
  readonly ip: string | undefined;
  readonly signal: AbortSignal;
  /** The application logger with the `requestId` of this request. */
  readonly log: Logger;
  readonly cookies: Cookies;
  readonly responseHeaders: Headers;
  readonly state: RequestState;
  readonly params: Readonly<Record<string, unknown>>;
  /** The value of `key` on the handler, else on its controller. */
  getMetadata<T>(key: MetadataKey<T>): T | undefined;
}

// A property that exists only when the route declares the matching schema.
type IfDeclared<K extends string, V> = [V] extends [never] ? {} : { readonly [P in K]: V };

/** The context of a handler for route `R`, with its validated params, query, headers and body. */
export type Ctx<R extends Route> = RequestContext & {
  readonly params: RouteParams<R>;
  /** Ends the request with a declared error code of the route. */
  fail(code: RouteErrorCode<R>, detail?: string): never;
} & IfDeclared<'query', RouteQuery<R>> &
  IfDeclared<'headers', RouteHeaders<R>> &
  IfDeclared<'body', RouteBody<R>> &
  IfDeclared<'files', RouteFiles<R>>;

/** Decides whether a request may reach its handler. */
export interface CanActivate {
  canActivate(ctx: RequestContext): boolean | Promise<boolean>;
}

/** A class of guards. */
export interface GuardClass {
  new (): CanActivate;
  /** The `access` of the routes that this guard protects, such as `'user'`. */
  readonly access?: string | readonly string[];
}

/** Wraps a handler: `next()` runs the rest of the chain and resolves to the handler's value. */
export interface Interceptor {
  intercept(ctx: RequestContext, next: () => Promise<unknown>): Promise<unknown>;
}

/**
 * Turns an error into a response, or into an `HttpError` that is answered as a problem;
 * `undefined` passes the error to the next filter.
 */
export interface ExceptionFilter {
  catch(
    error: unknown,
    ctx: RequestContext,
  ): Response | HttpError | undefined | Promise<Response | HttpError | undefined>;
}

/** What `createContext` needs besides the parsed request parts. */
interface ContextInit {
  readonly req: Request;
  readonly url: URL;
  readonly binding: RouteBinding;
  readonly params: Readonly<Record<string, unknown>>;
  readonly requestId: string;
  readonly log: Logger;
  readonly responseHeaders: Headers;
}

/** The context of a routed request with its raw params; the pipeline adds the validated parts. */
export function createContext(
  init: ContextInit,
): RequestContext & { fail(code: string, detail?: string): never } {
  const { binding, ...rest } = init;
  const { req, responseHeaders } = rest;
  const ip: unknown = Reflect.get(req, 'ip');
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every route def is a RouteDef
  const route = binding.route as RequestContext['route'];
  return {
    ...rest,
    route,
    ip: typeof ip === 'string' ? ip : undefined,
    signal: req.signal,
    cookies: createCookies(req, responseHeaders),
    state: {},
    getMetadata: <T>(key: MetadataKey<T>) =>
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a key holds values of its own type
      binding.metadata.get(key) as T | undefined,
    fail(code, detail) {
      throw new HttpError(Number(route.def.errors?.[code]), code, detail);
    },
  };
}
