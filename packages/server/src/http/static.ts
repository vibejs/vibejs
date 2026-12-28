import { realpath, readFile, stat } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { vibeError } from '../errors.gen.ts';
import type { Logger } from '../logger.ts';

/** What the UI's `entry-server.ts` receives for one request (`RenderContext` of `@usevibejs/ui/server`). */
interface RenderContext {
  readonly url: string;
  readonly request: Request;
  readonly fetch: typeof fetch;
  readonly template: string;
}

/** What `render` returns for one request (`RenderResult` of `@usevibejs/ui/server`). */
interface RenderResult {
  readonly html: string;
  readonly status?: number;
  readonly headers?: ConstructorParameters<typeof Headers>[0];
}

/** The `render` export of the UI's `entry-server.ts`. */
type RenderFunction = (ctx: RenderContext) => Promise<RenderResult>;

/** Server rendering of page requests from the UI's server entry. */
export interface RenderOptions {
  /** The built server entry, such as `ui/dist-server/entry-server.js`. Keep it outside `root`. */
  readonly entry: string;
  /** The HTML document passed to `render`; default `<root>/index.html`. */
  readonly template?: string;
}

/** Files served for GET and HEAD requests outside `basePath`. */
export interface StaticOptions {
  /** The directory of files, such as `ui/dist`. A relative path resolves from the process directory. */
  readonly root: string;
  /**
   * Serve `index.html` when the path misses a file. A path with an extension other than `.html` falls
   * back only for a request that accepts HTML, so a missing script or image is a 404.
   */
  readonly spa?: boolean;
  /** Render page requests with the UI's server entry instead of serving `index.html`. */
  readonly render?: RenderOptions;
}

/** A checked static root. `root` is absolute and real. */
export interface StaticRoot {
  readonly root: string;
  readonly spa: boolean;
  readonly render?: { readonly fn: RenderFunction; readonly template: string };
}

const TYPES: Readonly<Record<string, string>> = {
  css: 'text/css; charset=utf-8',
  gif: 'image/gif',
  html: 'text/html; charset=utf-8',
  ico: 'image/x-icon',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  map: 'application/json; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  png: 'image/png',
  svg: 'image/svg+xml',
  txt: 'text/plain; charset=utf-8',
  wasm: 'application/wasm',
  webmanifest: 'application/manifest+json',
  webp: 'image/webp',
  woff: 'font/woff',
  woff2: 'font/woff2',
};

/** The `code` of a filesystem error, when it has one. */
export function errnoCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

/** True for a path that is not there, including a path through a file. */
export function isMissingPath(error: unknown): boolean {
  const code = errnoCode(error);
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/** True when `pathname` is outside the API prefix. An empty prefix owns every path. */
export function isStaticPath(pathname: string, basePath: string): boolean {
  if (basePath === '') return false;
  return pathname !== basePath && !pathname.startsWith(`${basePath}/`);
}

/** The media type of `file`, or `application/octet-stream` for an unknown extension. */
export function mediaType(file: string): string {
  const base = file.slice(file.lastIndexOf(sep) + 1);
  const dot = base.lastIndexOf('.');
  const name = dot <= 0 ? '' : base.slice(dot + 1).toLowerCase();
  return TYPES[name] ?? 'application/octet-stream';
}

/**
 * True when `from` is the output of `path.relative(root, file)` for a file inside `root`.
 * A drive path is a result on another Windows drive.
 */
export function staysInside(from: string): boolean {
  if (from === '') return true;
  if (from === '..' || from.startsWith('../') || from.startsWith('..\\')) return false;
  if (from.startsWith('/') || from.startsWith('\\') || /^[A-Za-z]:[\\/]/.test(from)) return false;
  return true;
}

/**
 * Checks `options.root` and returns it real and absolute. Throws VIBE9406 when it is missing and
 * VIBE9407 when it is not a directory.
 */
export async function openStatic(options: StaticOptions): Promise<StaticRoot> {
  const requested = options.root;
  let root: string;
  try {
    root = await realpath(requested);
  } catch (error) {
    // Anything other than a missing path is rethrown.
    if (errnoCode(error) === 'ENOENT')
      throw vibeError('VIBE9406', { root: requested }, { cause: error });
    throw error;
  }
  if (!(await stat(root)).isDirectory()) throw vibeError('VIBE9407', { root: requested });
  const spa = options.spa === true;
  return options.render
    ? { root, spa, render: await openRender(root, options.render) }
    : { root, spa };
}

/** Imports the server entry and reads the template once. Throws VIBE9409, VIBE9410 or VIBE9411. */
async function openRender(root: string, options: RenderOptions): Promise<StaticRoot['render']> {
  const { entry } = options;
  let mod: { readonly render?: unknown };
  try {
    mod = await import(/* @vite-ignore */ pathToFileURL(resolve(entry)).href);
  } catch (error) {
    if (errnoCode(error) === 'ERR_MODULE_NOT_FOUND')
      throw vibeError('VIBE9409', { entry }, { cause: error });
    throw error;
  }
  if (typeof mod.render !== 'function') throw vibeError('VIBE9410', { entry });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the entry's export is checked to be a function
  const fn = mod.render as RenderFunction;
  const file = options.template ?? join(root, 'index.html');
  try {
    return { fn, template: await readFile(file, 'utf8') };
  } catch (error) {
    if (isMissingPath(error)) throw vibeError('VIBE9411', { template: file }, { cause: error });
    throw error;
  }
}

/**
 * True for a page request the render answers: it accepts HTML and its last segment has no
 * extension or ends in `.html`. Assets such as `/assets/app.js` stay files.
 */
export function isPageRequest(req: Request, pathname: string): boolean {
  return acceptsHtml(req) && !namesFile(pathname);
}

const acceptsHtml = (req: Request) => req.headers.get('accept')?.includes('text/html') === true;

/** True when the last segment has an extension other than `.html`. */
function namesFile(pathname: string): boolean {
  const last = pathname.slice(pathname.lastIndexOf('/') + 1);
  return last.includes('.') && !last.toLowerCase().endsWith('.html');
}

/**
 * A `fetch` for the server entry that calls the app in process. A relative URL resolves against
 * the page's origin, the call has the page's client address, the page's `cookie` and
 * `authorization` headers are added when the call has none, and another origin is refused with
 * VIBE9413 so credentials never leave the app. The refusal is logged too, because a page can
 * handle it as a failed call. The `Set-Cookie` headers of the responses are added to `cookies`.
 */
export function inProcessFetch(
  page: Request,
  handle: (req: Request) => Promise<Response>,
  log: Logger,
  cookies: string[],
): typeof fetch {
  const { origin } = new URL(page.url);
  return async (input, init) => {
    const first = new Request(input instanceof Request ? input : new URL(input, origin), init);
    if (new URL(first.url).origin !== origin) {
      const error = vibeError('VIBE9413', { url: first.url });
      log.error(error.message, { code: error.code });
      throw error;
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

/**
 * The rendered page. A render that throws or returns no `html` string is logged as VIBE9412 and
 * answered with the template, which the browser renders as a SPA.
 */
export async function renderPage(
  render: NonNullable<StaticRoot['render']>,
  req: Request,
  handle: (req: Request) => Promise<Response>,
  log: Logger,
): Promise<Response> {
  const url = new URL(req.url);
  const cookies: string[] = [];
  /** The page with the cookies of its API calls; those are one visitor's, so no cache may keep it. */
  const send = (html: string, headers: Headers, status = 200) => {
    for (const cookie of cookies) headers.append('set-cookie', cookie);
    if (cookies.length > 0) headers.set('cache-control', 'private, no-store');
    return new Response(html, { status, headers });
  };
  try {
    const result = await render.fn({
      url: url.pathname + url.search,
      request: req,
      fetch: inProcessFetch(req, handle, log, cookies),
      template: render.template,
    });
    // oxlint-disable-next-line typescript/no-unnecessary-condition -- the entry is untyped JavaScript
    if (typeof result?.html !== 'string') throw new TypeError('render() returned no html string');
    const headers = new Headers(result.headers);
    if (!headers.has('content-type')) headers.set('content-type', TYPES.html);
    // A page can hold one visitor's data, so no cache keeps it unless the app says so.
    if (!headers.has('cache-control')) headers.set('cache-control', 'private, no-store');
    return send(result.html, headers, result.status);
  } catch (error) {
    const { message, code } = vibeError('VIBE9412', { path: url.pathname });
    log.error(message, { code, cause: error });
    return send(render.template, new Headers({ 'content-type': TYPES.html }));
  }
}

/**
 * The relative path of a URL pathname. `undefined` for a bad percent escape, which the router
 * answers as 400. Throws VIBE9408 when a segment is `..` or the path contains a null byte.
 */
function relativePath(pathname: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
  if (decoded.includes('\0')) throw vibeError('VIBE9408', { path: pathname });
  const segments = decoded.split(/[\\/]+/).filter((segment) => segment !== '');
  if (segments.includes('..')) throw vibeError('VIBE9408', { path: pathname });
  return segments.join('/');
}

/** The file `candidate` names inside `root`, following one directory to its `index.html`. */
async function locate(root: string, candidate: string, depth: number): Promise<string | undefined> {
  if (depth > 1) return undefined;
  let real: string;
  try {
    real = await realpath(candidate);
  } catch (error) {
    if (isMissingPath(error)) return undefined;
    throw error;
  }
  if (!staysInside(relative(root, real))) throw vibeError('VIBE9408', { path: candidate });
  if ((await stat(real)).isDirectory()) return locate(root, join(real, 'index.html'), depth + 1);
  return real;
}

/**
 * The response for a GET or HEAD of `pathname`, or `undefined` when the file is missing and there is no
 * SPA fallback. A script or an image never falls back: a page in its place, with status 200, would hide
 * that the file is missing. Throws VIBE9408 when the path leaves the root, including through a symbolic link.
 */
export async function serveStatic(
  root: StaticRoot,
  req: Request,
  pathname: string,
): Promise<Response | undefined> {
  const rel = relativePath(pathname);
  if (rel === undefined) return undefined;
  const file = await locate(root.root, join(root.root, rel), 0);
  const fallback =
    file === undefined &&
    root.spa &&
    rel !== 'index.html' &&
    (acceptsHtml(req) || !namesFile(pathname))
      ? await locate(root.root, join(root.root, 'index.html'), 0)
      : undefined;
  const target = file ?? fallback;
  if (target === undefined) return undefined;
  return new Response(await readFile(target), { headers: { 'content-type': mediaType(target) } });
}
