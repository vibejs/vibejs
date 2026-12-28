// oxlint-disable typescript/no-extraneous-class -- modules are plain classes
import { isFilesBody, type HttpMethod, type Route, type RouteDef } from '@usevibejs/contract';
import {
  get,
  instantiate,
  providerRecord,
  verify,
  type InjectedTokens,
  type Injector,
  type Provider,
  type ProviderRecord,
} from '../di/injector.ts';
import { tokenName, type Token } from '../di/token.ts';
import { vibeError } from '../errors.gen.ts';
import { JsonLogger, Logger } from '../logger.ts';
import { Module } from '../module/decorators.ts';
import { scan, type DynamicModule, type ModuleImport, type RouteBinding } from '../module/graph.ts';
import { init, shutdown } from '../module/lifecycle.ts';
import { limitBody, replace, type BodyCap } from './body.ts';
import {
  createContext,
  type ExceptionFilter,
  type GuardClass,
  type Interceptor,
} from './context.ts';
import { copyResponse } from './copy.ts';
import { corsMiddleware } from './cors.ts';
import { HttpError, problem, renderError } from './errors.ts';
import { uploadCap } from './files.ts';
import { createPipeline } from './pipeline.ts';
import { createRouter, handlerName } from './router.ts';
import {
  isPageRequest,
  isStaticPath,
  openStatic,
  renderPage,
  serveStatic,
  type StaticOptions,
} from './static.ts';

export interface AppOptions {
  /** The path prefix of every route, such as `/api`; default `''`. */
  readonly basePath?: string;
  /** Fetch-level middleware around every request; the first one is the outermost. */
  readonly middleware?: readonly Middleware[];
  /** Global guards, built in the root module's scope. */
  readonly guards?: readonly GuardClass[];
  /** Global interceptors, built in the root module's scope. */
  readonly interceptors?: readonly (new () => Interceptor)[];
  /** Global exception filters, built in the root module's scope. */
  readonly filters?: readonly (new () => ExceptionFilter)[];
  /** The application logger, provided globally as `Logger`; default `new JsonLogger()`. */
  readonly logger?: Logger;
  /** The largest request body in bytes, also for middleware; default 1 MiB. `files()` has its own. */
  readonly bodyLimit?: number;
  /** How long `close()` waits for running requests, in ms; default 10 000. */
  readonly shutdownTimeout?: number;
  /**
   * Which peers of `listen()` may name the client in `X-Forwarded-For`, `-Proto` and `-Host`;
   * default `false`, none. `'loopback'` or a list of exact addresses takes the last address that is
   * not one of them. `true` trusts everyone and takes the first address, which a client can forge
   * unless the proxy overwrites the header.
   */
  readonly trustProxy?: boolean | 'loopback' | readonly string[];
  /** Validates handler results against the route's response schema; default `true`. */
  readonly validateResponses?: boolean;
  /**
   * Serves files for GET and HEAD requests outside `basePath`, and with `render` renders page requests from
   * the UI's server entry. `vibejs dev` serves the UI itself, but sends the pages through `middleware`.
   */
  readonly static?: StaticOptions;
}

/** Wraps request handling; `next(req?)` continues, optionally with a replacement request. */
export type Middleware = (
  req: Request,
  next: (req?: Request) => Promise<Response>,
) => Promise<Response>;

/** The routes and modules of an application, for tools. */
export interface AppInspection {
  readonly routes: readonly {
    readonly method: HttpMethod;
    /** The full path, base path included. */
    readonly path: string;
    /** `UsersController.get`. */
    readonly handler: string;
    /** `public`, or the name that a guard of the route grants. */
    readonly access: string;
    /** The routes whose data a successful call makes stale: `GET /api/users`. Empty for a GET. */
    readonly invalidates: readonly string[];
    /** In run order, globals included. */
    readonly guards: readonly string[];
    readonly interceptors: readonly string[];
    readonly filters: readonly string[];
  }[];
  /** Depth-first post-order. */
  readonly modules: readonly {
    readonly path: string;
    readonly global: boolean;
    readonly imports: readonly string[];
    readonly exports: readonly string[];
    readonly providers: readonly string[];
  }[];
}

/** A created application. */
export interface App extends Injector {
  /** Handles one request; bound, so `export default { fetch: app.fetch }` works. */
  readonly fetch: (req: Request) => Promise<Response>;
  /** Sends a request in process; a string path resolves against `http://localhost`. */
  request(
    input: string | URL | Request,
    init?: RequestInit & { json?: unknown },
  ): Promise<Response>;
  /** Serves the app over HTTP; the port defaults to 3000. */
  listen(port?: number, hostname?: string): Promise<{ url: string }>;
  /** Closes the app on each signal, then re-raises it; default `SIGTERM` and `SIGINT`. */
  enableShutdownHooks(signals?: readonly string[]): App;
  /** Rejects new requests, drains running ones, stops the server and runs the shutdown hooks. */
  close(signal?: string): Promise<void>;
  inspect(): AppInspection;
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every route def is a RouteDef
const accessOf = (route: Route) => (route.def as RouteDef).access;

const REQUEST_ID = /^[\w.-]{1,128}$/;

/** A global module that provides `logger` as `Logger`. */
function loggerModule(logger: Logger): ModuleImport {
  class LoggerModule {}
  Module({ global: true, providers: [{ provide: Logger, useValue: logger }], exports: [Logger] })(
    LoggerModule,
  );
  return LoggerModule;
}

/** The names of records and classes, for `inspect()`. */
const names = (list: readonly (ProviderRecord | Token<unknown>)[]): string[] =>
  list.map((item) => tokenName('token' in item ? item.token : item));

/**
 * Throws unless every route says who may call it (VIBE9308) and, when that is not everyone, has a
 * guard that grants it (VIBE9309).
 */
function checkAccess(routes: readonly RouteBinding[], globals: readonly GuardClass[]): void {
  for (const { route, key, controller, guards } of routes) {
    const args = {
      controller: tokenName(controller.token),
      method: String(key),
      route: `${route.method} ${route.path}`,
    };
    const access = accessOf(route);
    if (typeof access !== 'string' || !access) throw vibeError('VIBE9308', args);
    const granted = [...globals, ...guards.map((guard) => guard.token)].flatMap((guard): unknown =>
      Reflect.get(guard, 'access'),
    );
    if (access !== 'public' && !granted.includes(access)) {
      throw vibeError('VIBE9309', { ...args, access });
    }
  }
}

/**
 * Validates the options, scans `root` with the generated logger module and routes it. Nothing is
 * constructed.
 */
function scanApp(
  root: ModuleImport,
  options: AppOptions,
  overrides?: ReadonlyMap<Token<unknown>, Provider>,
) {
  const { basePath = '', logger = new JsonLogger() } = options;
  if (!/^(?:\/[^/]+)*$/.test(basePath)) throw vibeError('VIBE9405', { basePath });
  const dynamic: DynamicModule = typeof root === 'function' ? { module: root } : root;
  const internal = loggerModule(logger);
  const graph = scan({ ...dynamic, imports: [internal, ...(dynamic.imports ?? [])] }, overrides);
  checkAccess(graph.routes, options.guards ?? []);
  return { graph, internal, router: createRouter(graph.routes, basePath) };
}

/** Describes a scanned application; the generated logger module is left out. */
function describeApp(
  { graph, internal }: ReturnType<typeof scanApp>,
  { basePath = '', guards = [], interceptors = [], filters = [] }: AppOptions,
): AppInspection {
  return {
    routes: graph.routes.map((binding) => ({
      method: binding.route.method,
      path: basePath + binding.route.path,
      handler: handlerName(binding),
      access: accessOf(binding.route),
      invalidates: binding.route.invalidates.map((r) => `${r.method} ${basePath}${r.path}`),
      guards: names([...guards, ...binding.guards]),
      interceptors: names([...interceptors, ...binding.interceptors]),
      filters: names([...binding.filters, ...filters]),
    })),
    modules: graph.modules
      .filter((node) => node.module !== internal)
      .map((node) => ({
        path: node.path,
        global: node.global,
        imports: node.imports
          .filter((child) => child.module !== internal)
          .map((child) => child.name),
        exports: node.exports,
        providers: node.providers,
      })),
  };
}

/**
 * Scans `root` and returns its routes and modules. Constructs nothing: no provider, controller,
 * enhancer or lifecycle hook runs. Throws the same scan errors as `VibeFactory.create`. With
 * `injected`, which tells what each class and factory passes to `inject()`, a missing provider
 * (VIBE9102) and a cycle (VIBE9103) are errors too.
 */
export function inspect(
  root: ModuleImport,
  options: AppOptions = {},
  injected?: InjectedTokens,
): AppInspection {
  const scanned = scanApp(root, options);
  if (injected) {
    const { records, root: node } = scanned.graph;
    const { guards = [], interceptors = [], filters = [] } = options;
    const globals = [...guards, ...interceptors, ...filters];
    verify([...records, ...globals.map((cls) => providerRecord(cls, node.scope))], injected);
  }
  return describeApp(scanned, options);
}

/** The route objects that the app serves, by method and full path: `GET /api/users`. */
export function servedRoutes(
  root: ModuleImport,
  options: AppOptions = {},
): Readonly<Record<string, Route>> {
  const { basePath = '' } = options;
  return Object.fromEntries(
    scanApp(root, options).graph.routes.map(({ route }) => [
      `${route.method} ${basePath}${route.path}`,
      route,
    ]),
  );
}

/** Turns a module graph into a running application. */
export const VibeFactory = {
  /** Scans, builds and initializes the application; it does not listen. */
  create: (root: ModuleImport, options: AppOptions = {}): Promise<App> => createApp(root, options),
};

/** `VibeFactory.create`, with providers replaced by token as `scan()` describes. */
export async function createApp(
  root: ModuleImport,
  options: AppOptions,
  overrides?: ReadonlyMap<Token<unknown>, Provider>,
): Promise<App> {
  const {
    basePath = '',
    middleware = [],
    guards = [],
    interceptors = [],
    filters = [],
    logger = new JsonLogger(),
    bodyLimit = 1_048_576,
    shutdownTimeout = 10_000,
    trustProxy = false,
    validateResponses = true,
    static: staticFiles,
  } = options;
  // Scanned before any provider runs, so a bad option or graph leaves nothing to shut down.
  const scanned = scanApp(root, { ...options, logger }, overrides);
  const files = staticFiles ? await openStatic(staticFiles) : undefined;
  const { graph, router } = scanned;
  const scope = graph.root.scope;
  const records = (classes: readonly (new () => object)[]) =>
    classes.map((cls) => providerRecord(cls, scope));
  const globals = {
    guards: records(guards),
    interceptors: records(interceptors),
    filters: records(filters),
  };
  const globalRecords = Object.values(globals).flat();
  await instantiate([...graph.records, ...globalRecords]);
  try {
    await init(graph, globalRecords);
  } catch (error) {
    // `vibejs dev` starts the app again in this process, so an open database must not stay open.
    await shutdown(graph, undefined, globalRecords).catch((failure: unknown) =>
      logger.error('shutdown failed', { error: failure }),
    );
    throw error;
  }
  const pipelines = new Map(
    graph.routes.map((binding) => [
      binding,
      createPipeline(binding, globals, { basePath, bodyLimit, validateResponses }),
    ]),
  );

  let inFlight = 0;
  let drained: (() => void) | undefined;
  let closing: Promise<void> | undefined;
  let listening = false;
  let server: { readonly url?: string; close(force?: boolean): Promise<void> } | undefined;
  const hooks = new Map<string, () => void>();

  const defaultCap: BodyCap = {
    limit: bodyLimit,
    tooLarge: () => new HttpError(413, 'BODY_TOO_LARGE'),
  };

  /** Routes a request and runs its pipeline; every error becomes a problem response. */
  async function dispatch(
    req: Request,
    requestId: string,
    headers: Headers,
    cap: BodyCap,
  ): Promise<Response> {
    const log = logger.child({ requestId });
    try {
      const url = new URL(req.url);
      // finish() drops the body of a HEAD.
      const reads = req.method === 'GET' || req.method === 'HEAD';
      if (files && reads && isStaticPath(url.pathname, basePath)) {
        if (files.render && isPageRequest(req, url.pathname))
          return await renderPage(files.render, req, fetch, log);
        const served = await serveStatic(files, req, url.pathname);
        if (served) return served;
      }
      // A files() upload is capped by its own maxBytes, not by bodyLimit.
      const multipart = /^multipart\/form-data\b/i.test(req.headers.get('content-type') ?? '');
      if (!multipart && Number(req.headers.get('content-length')) > bodyLimit) {
        throw new HttpError(413, 'BODY_TOO_LARGE');
      }
      const found = router.match(req.method, url.pathname);
      if ('allow' in found) return new Response(null, { status: 204, headers: found });
      const { binding, params } = found;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every route def is a RouteDef
      const { body } = binding.route.def as RouteDef;
      Object.assign(cap, isFilesBody(body) ? uploadCap(body) : defaultCap);
      const ctx = createContext({
        req,
        url,
        binding,
        params,
        requestId,
        log,
        responseHeaders: headers,
      });
      // oxlint-disable-next-line typescript/no-non-null-assertion -- every routed binding has a pipeline
      return await pipelines.get(binding)!(ctx);
    } catch (error) {
      return renderError(error, requestId, log);
    }
  }

  /** Adds the context headers and `x-request-id` to a copy of `res`, and logs a summary. */
  function finish(
    req: Request,
    res: Response,
    requestId: string,
    headers: Headers,
    started: number,
  ) {
    // A copy has mutable headers, even for `Response.redirect()`; HEAD drops the body and stops
    // its producer.
    const head = req.method === 'HEAD';
    if (head) res.body?.cancel().catch(() => {});
    const out = copyResponse(res, head ? null : res.body);
    for (const [name, value] of headers) {
      if (name === 'set-cookie') out.headers.append(name, value);
      else out.headers.set(name, value);
    }
    out.headers.set('x-request-id', requestId);
    const path = new URL(req.url).pathname;
    const ms = Math.round(performance.now() - started);
    logger.debug('request', { requestId, method: req.method, path, status: out.status, ms });
    return out;
  }

  const fetch = async (req: Request): Promise<Response> => {
    const started = performance.now();
    const header = req.headers.get('x-request-id') ?? '';
    const requestId = REQUEST_ID.test(header) ? header : crypto.randomUUID();
    const headers = new Headers();
    const failed = (error: unknown) => renderError(error, requestId, logger.child({ requestId }));
    if (closing) {
      // A browser hides a response without CORS headers from the page. No other middleware runs.
      const refuse = () =>
        Promise.resolve(problem(new HttpError(503, 'SERVICE_UNAVAILABLE'), requestId));
      const respond = middleware
        .filter((item) => corsMiddleware.has(item))
        .reduceRight<() => Promise<Response>>((next, item) => () => item(req, next), refuse);
      return finish(req, await respond().catch(failed), requestId, headers, started);
    }
    inFlight++;
    // Middleware has the default too; dispatch() sets the cap of the route.
    const cap: BodyCap = { ...defaultCap };
    const run = async (i: number, current: Request): Promise<Response> => {
      const next = middleware.at(i);
      return next
        ? next(current, (sent = current) =>
            run(i + 1, sent === current ? sent : replace(current, sent))
              // Outer middleware may copy the answer of a proxy, so its headers have to fit first.
              .then((res) => (res.url ? copyResponse(res) : res))
              // An error is a response here, so that outer middleware such as cors() can add to it.
              .catch(failed),
          )
        : dispatch(current, requestId, headers, cap);
    };
    try {
      // No route takes these methods, and a Request with them cannot be made, so not limited either.
      const res = await (/^(?:CONNECT|TRACE|TRACK)$/.test(req.method)
        ? dispatch(req, requestId, headers, cap)
        : run(0, limitBody(req, cap)));
      // Throws for a Response that was sent before.
      return finish(req, res, requestId, headers, started);
    } catch (error) {
      const res = renderError(error, requestId, logger.child({ requestId }));
      return finish(req, res, requestId, headers, started);
    } finally {
      if (--inFlight === 0) drained?.();
    }
  };

  const app: App = {
    fetch,
    get: <T>(token: Token<T>): T => {
      const found = [graph.root, ...graph.modules].find((m) => m.scope.find(token));
      return get((found ?? graph.root).scope, token);
    },
    request(input, requestInit = {}) {
      const { json, ...rest } = requestInit;
      const target = typeof input === 'string' ? new URL(input, 'http://localhost') : input;
      if (json === undefined) return fetch(new Request(target, rest));
      const headers = new Headers(rest.headers);
      if (!headers.has('content-type')) headers.set('content-type', 'application/json');
      return fetch(new Request(target, { ...rest, headers, body: JSON.stringify(json) }));
    },
    async listen(port = 3000, hostname) {
      if (listening || closing) throw vibeError('VIBE9403', { url: server?.url ?? 'none' });
      listening = true;
      let url: string;
      try {
        const { serve } = await import('srvx');
        // oxlint-disable-next-line typescript/no-unnecessary-condition -- close() may have started while srvx loaded
        if (closing) throw vibeError('VIBE9403', { url: 'none' });
        const started = serve({
          fetch,
          port,
          hostname,
          trustProxy: typeof trustProxy === 'object' ? [...trustProxy] : trustProxy,
          gracefulShutdown: false,
          silent: true,
        });
        server = started;
        await started.ready();
        url = String(started.url);
      } catch (error) {
        // A failed listen, such as EADDRINUSE, can be retried.
        listening = false;
        server = undefined;
        throw error;
      }
      logger.info('listening', { url });
      return { url };
    },
    enableShutdownHooks(signals = ['SIGTERM', 'SIGINT']) {
      const proc = globalThis.process as NodeJS.Process | undefined;
      if (!proc) return app;
      for (const signal of signals) {
        const hook = () => {
          void app
            .close(signal)
            .catch((error: unknown) => {
              logger.error('shutdown failed', { error });
              proc.exitCode = 1;
            })
            .finally(() => proc.kill(proc.pid, signal));
        };
        hooks.set(signal, hook);
        proc.once(signal, hook);
      }
      return app;
    },
    close(signal) {
      closing ??= (async () => {
        const finished = (async () => {
          if (inFlight > 0) await new Promise<void>((resolve) => (drained = resolve));
          // Also waits for connections that still send a body or receive a stream.
          await server?.close(false);
          return false;
        })();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<boolean>(
          (resolve) => (timer = setTimeout(resolve, shutdownTimeout, true)),
        );
        const timedOut = await Promise.race([finished, timeout]).finally(() => clearTimeout(timer));
        if (timedOut) {
          const { message, code } = vibeError('VIBE9402', { timeout: shutdownTimeout, inFlight });
          logger.warn(message, { code });
          await server?.close(true);
        }
        for (const [name, hook] of hooks) globalThis.process.off(name, hook);
        await shutdown(graph, signal, globalRecords);
      })();
      return closing;
    },
    inspect: () => describeApp(scanned, { basePath, guards, interceptors, filters }),
  };
  return app;
}
