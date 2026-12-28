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
  type ViteDevServer,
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

/** How long `ready` and a page wait for a backend that is slow to start. */
export const START_WAIT = 10_000;

/**
 * True for a request that a page answers: a GET or HEAD whose last segment has no extension or is
 * `.html`, and that accepts HTML or comes from a tool such as curl, which accepts everything. A browser
 * says with `sec-fetch-dest` that it loads a script. `/@` starts the paths of Vite's own modules.
 */
export function isPageRequest(req: IncomingMessage, path: string): boolean {
  if ((req.method !== 'GET' && req.method !== 'HEAD') || path.startsWith('/@')) return false;
  const last = path.slice(path.lastIndexOf('/') + 1);
  if (last.includes('.') && !last.toLowerCase().endsWith('.html')) return false;
  const { accept = '*/*', 'sec-fetch-dest': from } = req.headers;
  return accept.includes('text/html') || (accept === '*/*' && from === undefined);
}

const POLICIES = ['content-security-policy', 'content-security-policy-report-only'];

/** Adds `nonce` to what `policy` says about style elements. */
function allowStyles(policy: string, nonce: string): string {
  const directives = policy
    .split(';')
    .map((directive) => directive.trim().split(/\s+/))
    .filter(([name]) => name);
  const rule = ['style-src-elem', 'style-src', 'default-src']
    .map((name) => directives.find(([other]) => other.toLowerCase() === name))
    .find(Boolean);
  const sources = rule?.slice(1).filter((source) => source.toLowerCase() !== "'none'");
  // A nonce would turn 'unsafe-inline' off.
  if (!sources || sources.includes("'unsafe-inline'")) return policy;
  return [
    ...directives.filter(([name]) => name.toLowerCase() !== 'style-src-elem'),
    ['style-src-elem', ...sources, `'nonce-${nonce}'`],
  ]
    .map((directive) => directive.join(' '))
    .join('; ');
}

/**
 * Lets the styles of Vite pass the Content-Security-Policy of a page. Vite adds them as `<style>`
 * elements, in development only, with the nonce of a `<meta>`. Everything else stays blocked, as in the
 * built app.
 */
export async function allowViteStyles(res: Response): Promise<Response> {
  const names = POLICIES.filter((name) => res.headers.has(name));
  if (names.length === 0 || !res.headers.get('content-type')?.startsWith('text/html')) return res;
  const nonce = randomUUID();
  const headers = new Headers(res.headers);
  for (const name of names) {
    // One header can hold several policies.
    const policies = headers.get(name)!.split(',');
    headers.set(name, policies.map((policy) => allowStyles(policy, nonce)).join(', '));
  }
  const html = (await res.text()).replace(
    /<head\b[^>]*>/i,
    (head) => `${head}\n    <meta property="csp-nonce" nonce="${nonce}">`,
  );
  return new Response(html, { status: res.status, headers });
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
 * `ui/src/entry-server.ts` exists, page navigations are rendered by its `render` export. When the app
 * sends the pages in production, they go through its middleware here, too.
 */
export function vibejsDev(o: {
  root: string;
  log: DevLog;
  onRestart(ms: number, ok: boolean): void;
}): DevPlugin {
  let vite: ViteDevServer;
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

  const isApi = (path: string) => path === basePath || path.startsWith(`${basePath}/`);

  /** Closes the running app, then loads the modules afresh and creates the app. */
  async function start(): Promise<boolean> {
    try {
      await app?.close();
      app = undefined;
      runner.clearCache();
      const { server, AppModule, appOptions } = await loadAppModule(runner, o.root);
      app = await server.VibeFactory.create(AppModule, {
        ...withoutStatic(appOptions),
        logger: serverLogger(server.Logger, o.log),
        middleware: [
          ...(appOptions.middleware ?? []),
          (req, next) => (isApi(new URL(req.url).pathname) ? next() : page(req)),
        ],
      });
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

  /** A page of the UI's server entry; without one, or when it fails, which is logged, the SPA page. */
  async function page(request: Request): Promise<Response> {
    const { pathname, search } = new URL(request.url);
    const url = pathname + search;
    const index = await readFile(join(o.root, 'ui/index.html'), 'utf8');
    const template = await vite.transformIndexHtml(url, index);
    const cookies: string[] = [];
    const send = (body: string, status = 200, init?: ConstructorParameters<typeof Headers>[0]) => {
      const headers = new Headers(init);
      for (const cookie of cookies) headers.append('set-cookie', cookie);
      if (!headers.has('content-type')) headers.set('content-type', 'text/html; charset=utf-8');
      // The cookies of the page's API calls are one visitor's, so no cache may keep the page.
      if (cookies.length > 0 || !headers.has('cache-control'))
        headers.set('cache-control', 'private, no-store');
      return new Response(body, { status, headers });
    };
    const html = request.headers.get('accept')?.includes('text/html');
    if (!html || !existsSync(join(o.root, ENTRY_SERVER))) return send(template);
    try {
      const mod: { render?: unknown } = await pages.import('/src/entry-server.ts');
      if (typeof mod.render !== 'function') throw new TypeError('render is not exported');
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked to be a function above
      const render = mod.render as (ctx: object) => Promise<Partial<Record<string, unknown>>>;
      const fetch = pageFetch(request, backend, o.log, cookies);
      const result = await render({ url, request, fetch, template });
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- the entry is untyped
      if (typeof result?.html !== 'string') throw new TypeError('render() returned no html string');
      const status = typeof result.status === 'number' ? result.status : 200;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- passed to Headers, which validates it
      return send(result.html, status, result.headers as ConstructorParameters<typeof Headers>[0]);
    } catch (error) {
      const e = error instanceof Error ? error : new Error(String(error));
      vite.ssrFixStacktrace(e);
      o.log.write({
        level: 'error',
        source: 'vibejs',
        msg: `Rendering ${pathname} on the server failed, so the page was sent without server HTML: ${e.message}`,
        code: 'VIBE9412',
        file: ENTRY_SERVER,
        stack: e.stack,
      });
      return send(template);
    }
  }

  /** Whether the app sends the pages in production. The text answers, as main.ts does not run here. */
  const sendsPages = async () => {
    const files = [APP_MODULE, 'server/src/main.ts'];
    const texts = await Promise.all(files.map((file) => readFile(join(o.root, file), 'utf8')));
    return texts.some((text) => /\bstatic\s*:/.test(text));
  };

  async function sendPage(req: IncomingMessage, res: ServerResponse, next: () => void) {
    await Promise.race([ready, sleep(START_WAIT, undefined, { ref: false })]);
    const own = app;
    if (own && (await sendsPages()))
      await toNodeHandler(async (request) => allowViteStyles(await own.fetch(request)))(req, res);
    else if (existsSync(join(o.root, ENTRY_SERVER))) await toNodeHandler(page)(req, res);
    else next();
  }

  return {
    name: 'vibejs:dev',
    apply: 'serve',
    api: async () => {
      await ready;
      return app && basePath;
    },
    configureServer(server) {
      vite = server;
      runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
      pages = createServerModuleRunner(server.environments.ssr, { hmr: false });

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
        } else if (isApi(path)) {
          // The full URL goes to the backend: its router expects the base path.
          void ready.then(() => (failure ? sendProblem(res, failure) : handler(req, res)));
        } else if (isPageRequest(req, path)) sendPage(req, res, next).catch(next);
        else next();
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
