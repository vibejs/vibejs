import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, relative } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { isVibeError, type ErrorCode, type VibeError } from '@usevibejs/errors';
import type * as Server from '@usevibejs/server';
import type { NodeHttp1Handler } from 'srvx';
import { toNodeHandler } from 'srvx/node';
import {
  createServerModuleRunner,
  normalizePath,
  type LogErrorOptions,
  type Logger,
  type Plugin,
  type Rollup,
} from 'vite';
import { vibeError } from '../errors.gen.ts';
import { envelopeError } from '../output.ts';
import { APP_MODULE, loadAppModule, withoutStatic } from './app-module.ts';
import type { DevHealth } from './lock.ts';
import type { DevLog, LogEntry } from './log.ts';

const isCode = (value: unknown): value is ErrorCode =>
  typeof value === 'string' && /^VIBE\d{4}$/.test(value);

/** `file` (an absolute path or a Vite id) relative to `root`, with `/` separators. */
const rel = (root: string, file: string) =>
  relative(root, file.split('?', 1)[0]).replaceAll('\\', '/');

/** Messages Vite forwards from the browser console (`server.forwardConsole`). */
const BROWSER = /^\[(?:console\.\w+|Unhandled (?:error|rejection))\]/;

/** The code and location of a C2 error (a Vite error with a VIBE code and an `id`). */
function located(root: string, error?: Rollup.RollupError | null): Partial<LogEntry> {
  if (!error?.id || !isCode(error.code)) return {};
  const { code, id, loc } = error;
  return { code, file: rel(root, id), line: loc?.line, column: loc?.column };
}

/**
 * Prints through `base` and writes each message to the dev log: `source: 'browser'` for messages
 * forwarded from the browser, `'vite'` otherwise, with the location of a C2 error that has a VIBE code.
 */
export function viteLogger(root: string, log: DevLog, base: Logger): Logger {
  const tee =
    (level: LogEntry['level'], print: (msg: string, options?: LogErrorOptions) => void) =>
    (msg: string, options?: LogErrorOptions) => {
      print(msg, options);
      // oxlint-disable-next-line typescript/no-unnecessary-type-conversion -- a plugin in JavaScript can log an Error
      const text = stripVTControlCharacters(String(msg)).trim();
      const source = BROWSER.test(text) ? 'browser' : 'vite';
      log.write({ level, source, msg: text, ...located(root, options?.error) });
    };
  return {
    ...base,
    info: tee('info', (msg, options) => base.info(msg, options)),
    warn: tee('warn', (msg, options) => base.warn(msg, options)),
    warnOnce: tee('warn', (msg, options) => base.warnOnce(msg, options)),
    error: tee('error', (msg, options) => base.error(msg, options)),
  };
}

/** A logger of the project's `@usevibejs/server` that writes `source: 'server'` entries. */
export function serverLogger(
  Base: typeof Server.Logger,
  log: Pick<DevLog, 'write'>,
  fields: Server.LogFields = {},
): Server.Logger {
  const write = (level: LogEntry['level'], msg: string, more?: Server.LogFields) => {
    const all = { ...fields, ...more };
    const error = [all.error, all.cause].find((value) => value instanceof Error);
    const code = isCode(all.code) ? all.code : undefined;
    log.write({ level, source: 'server', msg, code, stack: error?.stack });
  };
  return new (class extends Base {
    debug(msg: string, more?: Server.LogFields) {
      write('debug', msg, more);
    }
    info(msg: string, more?: Server.LogFields) {
      write('info', msg, more);
    }
    warn(msg: string, more?: Server.LogFields) {
      write('warn', msg, more);
    }
    error(msg: string, more?: Server.LogFields) {
      write('error', msg, more);
    }
    child(more: Server.LogFields) {
      return serverLogger(Base, log, { ...fields, ...more });
    }
  })();
}

function sendProblem(res: ServerResponse, e: VibeError): void {
  const { code, docs } = e;
  const detail = envelopeError(e).message;
  const body = { type: docs, title: 'Service Unavailable', status: 503, code, detail };
  res.statusCode = 503;
  res.setHeader('content-type', 'application/problem+json');
  res.end(JSON.stringify({ ...body, requestId: randomUUID() }));
}

/** The UI's server entry, as `vibejs build` bundles it into ui/dist-server. */
const ENTRY_SERVER = 'ui/src/entry-server.ts';

/** True for a page navigation: a GET that accepts HTML, whose last segment has no extension or is `.html`. */
export function isPageRequest(req: IncomingMessage, path: string): boolean {
  if (req.method !== 'GET' || !(req.headers.accept ?? '').includes('text/html')) return false;
  const last = path.slice(path.lastIndexOf('/') + 1);
  return !last.includes('.') || last.toLowerCase().endsWith('.html');
}

/** The Fetch API request of a Node request; the body is not read, as pages are GETs. */
function webRequest(req: IncomingMessage): Request {
  const headers = new Headers();
  for (let i = 0; i < req.rawHeaders.length; i += 2)
    headers.append(req.rawHeaders[i], req.rawHeaders[i + 1]);
  const request = new Request(new URL(req.url!, `http://${req.headers.host}`), { headers });
  return Object.assign(request, { ip: req.socket.remoteAddress });
}

/**
 * The render's `fetch`, as `@usevibejs/server` builds it in production: the page's origin and
 * client address, the page's `cookie` and `authorization` when the call has none, and no other
 * origin (VIBE9413 there), which is logged too. The `Set-Cookie` headers of the responses are added to `cookies`.
 */
export function pageFetch(
  page: Request,
  handle: (req: Request) => Promise<Response>,
  log: Pick<DevLog, 'write'>,
  cookies: string[],
): typeof fetch {
  const { origin } = new URL(page.url);
  return async (input, init) => {
    const first = new Request(input instanceof Request ? input : new URL(input, origin), init);
    if (new URL(first.url).origin !== origin) {
      const msg = `The render fetch to ${first.url} leaves the app's origin.`;
      log.write({ level: 'error', source: 'vibejs', msg, code: 'VIBE9413' });
      throw new Error(msg);
    }
    const headers = new Headers(first.headers);
    for (const name of ['cookie', 'authorization']) {
      const value = page.headers.get(name);
      if (value !== null && !headers.has(name)) headers.set(name, value);
    }
    const call = Object.assign(new Request(first, { headers }), { ip: Reflect.get(page, 'ip') });
    const res = await handle(call);
    cookies.push(...res.headers.getSetCookie());
    return res;
  };
}

export type DevPlugin = Plugin & {
  /** The API base path once the first start settles; `undefined` when it failed. */
  api(): Promise<string | undefined>;
};

/**
 * Serves `/__vibejs/health` and runs the backend of `server/src/app.module.ts` through Vite's SSR
 * module runner, mounted at its `appOptions.basePath`. It restarts the backend when a file it
 * loaded (or, after a failed start, any file under `server/` or `contracts/`) changes. When
 * `ui/src/entry-server.ts` exists, page navigations are rendered by its `render` export.
 */
export function vibejsDev(o: {
  root: string;
  log: DevLog;
  onRestart(ms: number, ok: boolean): void;
}): DevPlugin {
  let runner: ReturnType<typeof createServerModuleRunner>;
  /** Loads the UI's server entry; its cache is dropped on every file change. */
  let pages: ReturnType<typeof createServerModuleRunner>;
  let app: Server.App | undefined;
  let handler: NodeHttp1Handler;
  let failure: VibeError | undefined;
  // C7: the template's base path, until app.module.ts has loaded once.
  let basePath = '/api';
  /** Settles when the current start or restart has; requests wait for it. */
  let ready: Promise<unknown> = Promise.resolve();
  let changes = 0;

  /** Closes the running app, then loads the modules afresh and creates the app. */
  async function start(): Promise<boolean> {
    try {
      await app?.close();
      app = undefined;
      runner.clearCache();
      const { server, AppModule, appOptions } = await loadAppModule(runner, o.root);
      const logger = serverLogger(server.Logger, o.log);
      app = await server.VibeFactory.create(AppModule, { ...withoutStatic(appOptions), logger });
      ({ basePath } = appOptions);
      handler = toNodeHandler(app.fetch);
      failure = undefined;
      // Clears any earlier start failure.
      const started = { msg: 'The backend started.', resolved: APP_MODULE };
      o.log.write({ level: 'info', source: 'vibejs', ...started });
      return true;
    } catch (error) {
      const reason = String(error).split('\n', 1)[0];
      failure =
        isVibeError(error, 'VIBE8202') || isVibeError(error, 'VIBE8205')
          ? error
          : vibeError('VIBE8203', { reason }, { cause: error });
      o.log.write({
        level: 'error',
        source: 'vibejs',
        msg: envelopeError(failure).message,
        code: failure.code,
        file: APP_MODULE,
        stack: error instanceof Error ? error.stack : undefined,
      });
      return false;
    }
  }

  /** The running backend's `fetch`: it waits for a start and fails while the backend is broken. */
  async function backend(call: Request): Promise<Response> {
    await ready;
    if (!app) throw failure!;
    return app.fetch(call);
  }

  return {
    name: 'vibejs:dev',
    apply: 'serve',
    api: async () => {
      await ready;
      return app && basePath;
    },
    configureServer(server) {
      runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
      pages = createServerModuleRunner(server.environments.ssr, { hmr: false });

      /** Renders a page with the UI's server entry; a failure is logged and the SPA page is served. */
      async function renderPage(req: IncomingMessage, res: ServerResponse, next: () => void) {
        const request = webRequest(req);
        const cookies: string[] = [];
        /** The cookies of the page's API calls are one visitor's, so no cache may keep the page. */
        const sendCookies = () => {
          for (const cookie of cookies) res.appendHeader('set-cookie', cookie);
          if (cookies.length > 0) res.setHeader('cache-control', 'private, no-store');
        };
        try {
          const html = await readFile(join(o.root, 'ui/index.html'), 'utf8');
          const template = await server.transformIndexHtml(req.url!, html);
          const mod: { render?: unknown } = await pages.import(`/src/entry-server.ts`);
          if (typeof mod.render !== 'function') throw new TypeError('render is not exported');
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked to be a function above
          const render = mod.render as (ctx: object) => Promise<Partial<Record<string, unknown>>>;
          const result = await render({
            url: req.url!,
            request,
            fetch: pageFetch(request, backend, o.log, cookies),
            template,
          });
          // oxlint-disable-next-line typescript/no-unnecessary-condition -- the entry is untyped
          if (typeof result?.html !== 'string')
            throw new TypeError('render() returned no html string');
          res.statusCode = typeof result.status === 'number' ? result.status : 200;
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- passed to Headers, which validates it
          const headers = new Headers(result.headers as ConstructorParameters<typeof Headers>[0]);
          for (const [name, value] of headers) res.appendHeader(name, value);
          if (!res.hasHeader('content-type'))
            res.setHeader('content-type', 'text/html; charset=utf-8');
          if (!res.hasHeader('cache-control')) res.setHeader('cache-control', 'private, no-store');
          sendCookies();
          res.end(result.html);
        } catch (error) {
          const e = error instanceof Error ? error : new Error(String(error));
          server.ssrFixStacktrace(e);
          const path = req.url!.split('?', 1)[0];
          o.log.write({
            level: 'error',
            source: 'vibejs',
            msg: `Rendering ${path} on the server failed, so the page was sent without server HTML: ${e.message}`,
            code: 'VIBE9412',
            file: ENTRY_SERVER,
            stack: e.stack,
          });
          sendCookies();
          next();
        }
      }
      const env = join(o.root, 'server/.env');
      if (existsSync(env)) process.loadEnvFile(env);
      // Not before: the module runner never answers when listening fails.
      server.httpServer!.once('listening', () => {
        ready = start();
      });

      server.watcher.add([join(o.root, 'server'), join(o.root, 'contracts')]);
      server.watcher.on('all', (event, file) => {
        if (event !== 'add' && event !== 'change' && event !== 'unlink') return;
        // The next page render loads the UI afresh; the browser keeps its own hot updates.
        pages.clearCache();
        const loaded = server.environments.ssr.moduleGraph.getModulesByFile(normalizePath(file));
        if (!loaded && !(failure && /^(?:server|contracts)\//.test(rel(o.root, file)))) return;
        // Debounced: only the last change of a 50 ms burst restarts.
        const change = ++changes;
        ready = ready.then(async () => {
          await sleep(50);
          if (change !== changes) return;
          o.log.write({ level: 'info', source: 'vibejs', msg: `Restarting: ${rel(o.root, file)}` });
          const at = performance.now();
          const ok = await start();
          o.onRestart(Math.round(performance.now() - at), ok);
        });
      });

      // Added here, not in a returned hook, so they run before Vite's own middlewares.
      server.middlewares.use((req, res, next) => {
        const path = req.url!.split('?', 1)[0];
        if (path === '/__vibejs/health') {
          const health: DevHealth = { name: 'vibejs-dev', pid: process.pid };
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(health));
        } else if (path === basePath || path.startsWith(`${basePath}/`)) {
          // The full URL goes to the backend: its router expects the base path.
          void ready.then(() => (failure ? sendProblem(res, failure) : handler(req, res)));
        } else if (isPageRequest(req, path) && existsSync(join(o.root, ENTRY_SERVER))) {
          void renderPage(req, res, next);
        } else next();
      });
    },
    transform: {
      order: 'post',
      handler(_code, id) {
        const file = rel(o.root, id);
        if (!o.log.failed.has(file)) return;
        o.log.write({ level: 'info', source: 'vite', msg: `${file} compiles.`, resolved: file });
      },
    },
    async buildEnd() {
      changes++; // cancels a pending restart
      await ready;
      await app?.close();
      await runner.close();
      await pages.close();
    },
  };
}
