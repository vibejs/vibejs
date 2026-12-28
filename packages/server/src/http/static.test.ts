// oxlint-disable typescript/no-extraneous-class -- modules are plain classes
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { defineContract, get } from '@usevibejs/contract';
import { isVibeError } from '@usevibejs/errors';
import * as v from 'valibot';
import { afterEach, describe, expect, it } from 'vitest';
import { captureLog } from '../../test/log.ts';
import { Controller, Handle, Module } from '../module/decorators.ts';
import type { OnModuleInit } from '../module/lifecycle.ts';
import { inspect, VibeFactory } from './app.ts';
import type { Ctx } from './context.ts';
import {
  errnoCode,
  inProcessFetch,
  isMissingPath,
  isPageRequest,
  isStaticPath,
  mediaType,
  openStatic,
  serveStatic,
  staysInside,
} from './static.ts';

const health = defineContract('/health', {
  get: get('/', { access: 'public', response: v.object({ status: v.literal('ok') }) }),
  refresh: get('/refresh', { access: 'public' }),
});

@Controller(health)
class HealthController {
  @Handle(health.get)
  get(): { status: 'ok' } {
    return { status: 'ok' };
  }
  @Handle(health.refresh)
  refresh(ctx: Ctx<typeof health.refresh>): void {
    ctx.cookies.set('sid', '2');
    ctx.cookies.set('seen', '1');
  }
}

const started: string[] = [];

@Module({ controllers: [HealthController] })
class AppModule implements OnModuleInit {
  onModuleInit(): void {
    started.push('init');
  }
}

const dirs: string[] = [];
afterEach(async () => {
  started.length = 0;
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'vibe-static-'));
  dirs.push(dir);
  return dir;
}

async function create(root: string, spa?: boolean, basePath = '/api') {
  const { lines, logger } = captureLog('debug');
  const created = await VibeFactory.create(AppModule, {
    logger,
    basePath,
    static: { root, ...(spa !== undefined && { spa }) },
  });
  return { app: created, lines };
}

describe('path checks', () => {
  it('reads a string code from an error object', () => {
    expect(errnoCode(1)).toBeUndefined();
    expect(errnoCode(null)).toBeUndefined();
    expect(errnoCode({})).toBeUndefined();
    expect(errnoCode({ code: 1 })).toBeUndefined();
    expect(errnoCode({ code: 'ENOENT' })).toBe('ENOENT');
    expect(isMissingPath(Object.assign(new Error('missing'), { code: 'ENOENT' }))).toBe(true);
    expect(isMissingPath(Object.assign(new Error('through a file'), { code: 'ENOTDIR' }))).toBe(
      true,
    );
    expect(isMissingPath(Object.assign(new Error('loop'), { code: 'ELOOP' }))).toBe(false);
  });

  it('serves only paths outside a non-empty base path', () => {
    expect(isStaticPath('/users', '')).toBe(false);
    expect(isStaticPath('/api', '/api')).toBe(false);
    expect(isStaticPath('/api/health', '/api')).toBe(false);
    expect(isStaticPath('/apples', '/api')).toBe(true);
    expect(isStaticPath('/', '/api')).toBe(true);
  });

  it('accepts a relative path inside the root and rejects an escape', () => {
    expect(staysInside('')).toBe(true);
    expect(staysInside('assets/app.js')).toBe(true);
    expect(staysInside('..')).toBe(false);
    expect(staysInside('../secret')).toBe(false);
    expect(staysInside('..\\secret')).toBe(false);
    expect(staysInside('/etc/passwd')).toBe(false);
    expect(staysInside('\\server\\share')).toBe(false);
    expect(staysInside('C:/Windows')).toBe(false);
    expect(staysInside('D:\\secret')).toBe(false);
  });

  it('maps extensions and falls back for an unknown or missing one', () => {
    expect(mediaType('app.JS')).toBe('text/javascript; charset=utf-8');
    expect(mediaType(join('dist', 'index.html'))).toBe('text/html; charset=utf-8');
    expect(mediaType(join('dist', 'app.css'))).toBe('text/css; charset=utf-8');
    expect(mediaType(join('dist', 'readme'))).toBe('application/octet-stream');
    expect(mediaType(join('dist', '.htaccess'))).toBe('application/octet-stream');
    expect(mediaType(join('dist', 'app.wasm'))).toBe('application/wasm');
  });
});

describe('openStatic', () => {
  it('resolves a relative directory and remembers spa', async () => {
    const dir = await temp();
    const opened = await openStatic({ root: relative(process.cwd(), dir), spa: true });
    expect(opened.spa).toBe(true);
    expect(opened.root).toBe(await realpath(dir));
    expect((await openStatic({ root: dir })).spa).toBe(false);
  });

  it('throws VIBE9406 when the root is missing and does not start the app', async () => {
    const dir = await temp();
    const root = join(dir, 'missing');
    const error = await openStatic({ root }).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(isVibeError(error, 'VIBE9406')).toBe(true);
    expect(error).toMatchObject({ args: { root }, cause: { code: 'ENOENT' } });
    await expect(
      VibeFactory.create(AppModule, { static: { root }, logger: captureLog().logger }),
    ).rejects.toMatchObject({ code: 'VIBE9406' });
    expect(started).toEqual([]);
    expect(() => inspect(AppModule, { static: { root } })).not.toThrow();
  });

  it('throws VIBE9407 when the root is a file', async () => {
    const dir = await temp();
    const root = join(dir, 'file.txt');
    await writeFile(root, 'x');
    await expect(openStatic({ root })).rejects.toMatchObject({ code: 'VIBE9407', args: { root } });
  });

  it('rethrows a filesystem error that is not a missing path', async () => {
    const dir = await temp();
    const root = join(dir, 'loop');
    await symlink(root, root);
    await expect(openStatic({ root })).rejects.toMatchObject({ code: 'ELOOP' });
  });
});

describe('serveStatic', () => {
  it('returns undefined for a bad percent escape', async () => {
    const dir = await temp();
    const root = await openStatic({ root: dir });
    expect(await serveStatic(root, new Request('http://x/'), '%')).toBeUndefined();
  });

  it('serves a file, a directory index and an SPA fallback, on fetch and listen', async () => {
    const dir = await temp();
    await writeFile(join(dir, 'index.html'), '<div id="app"></div>');
    await writeFile(join(dir, 'app.JS'), 'console.log(1)');
    await writeFile(join(dir, 'plain'), 'raw');
    await mkdir(join(dir, 'docs'));
    await writeFile(join(dir, 'docs/index.html'), 'docs');
    await symlink(join(dir, 'index.html'), join(dir, 'home.html'));
    const { app, lines } = await create(dir, true);

    const page = await app.request('/');
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(page.headers.get('x-request-id')).not.toBeNull();
    expect(await page.text()).toBe('<div id="app"></div>');
    expect(await (await app.request('/index.html?x=1')).text()).toBe('<div id="app"></div>');
    expect(await (await app.request('/app.JS')).text()).toBe('console.log(1)');
    expect((await app.request('/plain')).headers.get('content-type')).toBe(
      'application/octet-stream',
    );
    expect(await (await app.request('/docs')).text()).toBe('docs');
    expect(await (await app.request('/docs/')).text()).toBe('docs');
    expect(await (await app.request('/home.html')).text()).toBe('<div id="app"></div>');
    expect(await (await app.request('/users/1')).text()).toBe('<div id="app"></div>');

    const api = await app.request('/api/health');
    expect(await api.json()).toEqual({ status: 'ok' });
    const apiFile = await app.request('/api');
    expect(apiFile.status).toBe(404);
    expect(await app.request('/', { method: 'POST' })).toMatchObject({ status: 404 });

    const { url } = await app.listen(0, '127.0.0.1');
    const live = await fetch(new URL('/', url));
    expect(live.status).toBe(200);
    expect(await live.text()).toBe('<div id="app"></div>');
    await app.close();
    expect(lines.some((line) => line.msg === 'listening')).toBe(true);
  });

  it('falls through when the file and the SPA index are missing', async () => {
    const dir = await temp();
    await mkdir(join(dir, 'index.html'));
    const { app } = await create(dir, true);
    expect((await app.request('/missing')).status).toBe(404);
    expect((await app.request('/index.html')).status).toBe(404);
    expect((await app.request('/')).status).toBe(404);
  });

  it('answers 404 for a missing file that is not asked for as a page', async () => {
    const dir = await temp();
    await writeFile(join(dir, 'index.html'), 'home');
    const { app } = await create(dir, true);
    const load = (path: string, accept?: string) =>
      app.request(path, { headers: accept ? { accept } : {} });
    expect((await load('/assets/old.js', '*/*')).status).toBe(404);
    expect((await load('/logo.png')).status).toBe(404);
    // The address of a page may end like a file.
    for (const res of [await load('/files/a.pdf', 'text/html,*/*;q=0.8'), await load('/v1.x/docs')])
      expect(await res.text()).toBe('home');
    await app.close();
  });

  it('does not fall back when spa is off, and skips static for an empty base path', async () => {
    const dir = await temp();
    await writeFile(join(dir, 'index.html'), 'home');
    await writeFile(join(dir, 'plain.txt'), 'plain');
    const off = await create(dir, false);
    expect(await (await off.app.request('/plain.txt')).text()).toBe('plain');
    expect((await off.app.request('/missing')).status).toBe(404);
    await off.app.close();

    const rootApi = await create(dir, true, '');
    expect((await rootApi.app.request('/plain.txt')).status).toBe(404);
    await rootApi.app.close();
  });

  it('rejects a null byte, a .. segment and a link that leaves the root with VIBE9408', async () => {
    const dir = await temp();
    const outside = await temp();
    await writeFile(join(outside, 'secret.txt'), 'secret');
    await symlink(join(outside, 'secret.txt'), join(dir, 'secret.txt'));
    await symlink(outside, join(dir, 'linked'));
    await writeFile(join(dir, 'file.txt'), 'x');
    await symlink(join(dir, 'loop'), join(dir, 'loop'));
    const { app, lines } = await create(dir, true);

    const encoded = await app.fetch(new Request('http://localhost/foo%5c..%5csecret'));
    expect(encoded.status).toBe(500);
    expect(await encoded.json()).toMatchObject({ code: 'INTERNAL_ERROR' });
    const nul = await app.fetch(new Request('http://localhost/%00'));
    expect(nul.status).toBe(500);
    const link = await app.request('/secret.txt');
    expect(link.status).toBe(500);
    const linked = await app.request('/linked/secret.txt');
    expect(linked.status).toBe(500);
    expect((await app.request('/file.txt/extra')).status).toBe(404);
    const loop = await app.request('/loop');
    expect(loop.status).toBe(500);

    expect(lines.filter((line) => line.code === 'VIBE9408').length).toBeGreaterThanOrEqual(4);
    expect(lines.some((line) => line.code === 'VIBE9503')).toBe(true);
    expect(lines.find((line) => line.code === 'VIBE9408')?.msg).toContain(
      'escapes the static root',
    );
  });
});

/** A UI root with `index.html` and an asset, and a server entry outside it with `source`. */
async function renderApp(source: string) {
  const dir = await temp();
  const root = join(dir, 'dist');
  await mkdir(root);
  await writeFile(join(root, 'index.html'), '<div id="app"></div>');
  await writeFile(join(root, 'app.js'), 'asset');
  const entry = join(dir, 'entry-server.mjs');
  await writeFile(entry, source);
  const { lines, logger } = captureLog('debug');
  const app = await VibeFactory.create(AppModule, {
    logger,
    basePath: '/api',
    static: { root, spa: true, render: { entry } },
  });
  return { app, lines, dir };
}

const page = { headers: { accept: 'text/html,application/xhtml+xml' } };

/** The VIBE code a promise rejects with, or the error itself when it has none. */
const code = async (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (error: unknown) => (isVibeError(error) ? error.code : error),
  );

describe('render', () => {
  it('renders page requests with the entry and keeps assets and the API as they are', async () => {
    const { app } = await renderApp(`
      export async function render({ url, template, fetch, request }) {
        const health = await (await fetch('/api/health')).json();
        return {
          html: [template, url, health.status, request.method].join('|'),
          status: 201,
          headers: { 'x-rendered': '1' },
        };
      }`);
    const res = await app.request('/todos/1?x=1', page);
    expect(res.status).toBe(201);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('x-rendered')).toBe('1');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.text()).toBe('<div id="app"></div>|/todos/1?x=1|ok|GET');
    expect((await app.request('/index.html', page)).status).toBe(201);
    expect(await (await app.request('/app.js', page)).text()).toBe('asset');
    expect(await (await app.request('/')).text()).toBe('<div id="app"></div>');
    expect(await (await app.request('/api/health', page)).json()).toEqual({ status: 'ok' });
    await app.close();
  });

  it('answers the template and logs VIBE9412 when the render throws or returns no html', async () => {
    const { app, lines } = await renderApp(`
      export async function render({ url, fetch }) {
        if (url === '/empty') return { headers: { 'content-type': 'text/plain' } };
        if (url === '/away') await fetch('https://elsewhere.test/');
        throw new Error('boom');
      }`);
    for (const path of ['/boom', '/empty', '/away']) {
      const res = await app.request(path, page);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(await res.text()).toBe('<div id="app"></div>');
    }
    const failures = lines.filter((line) => line.code === 'VIBE9412');
    expect(failures.map((line) => String(line.msg).split('\n')[0])).toEqual(
      ['/boom', '/empty', '/away'].map(
        (path) =>
          `[VIBE9412] Rendering ${path} on the server failed, so the page was sent without server HTML.`,
      ),
    );
    await app.close();
  });

  it('keeps a content type and a cache-control the render sets', async () => {
    const { app } = await renderApp(`
      const headers = { 'content-type': 'text/html', 'cache-control': 'public, max-age=60' };
      export const render = async () => ({ html: 'x', headers });`);
    const res = await app.request('/', page);
    expect(res.headers.get('content-type')).toBe('text/html');
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    await app.close();
  });

  it('answers HEAD for pages and files as GET, without a body', async () => {
    const { app } = await renderApp(`
      export const render = async () => ({ html: 'page', headers: { 'x-rendered': '1' } });`);
    const { url } = await app.listen(0, '127.0.0.1');
    const head = (path: string, init: RequestInit = {}) =>
      fetch(new URL(path, url), { ...init, method: 'HEAD' });
    const rendered = await head('/', page);
    expect([rendered.status, rendered.headers.get('x-rendered')]).toEqual([200, '1']);
    expect(await rendered.text()).toBe('');
    const file = await head('/app.js');
    expect([file.status, file.headers.get('content-type')]).toEqual([
      200,
      'text/javascript; charset=utf-8',
    ]);
    await app.close();
  });

  it('sends the cookies that the API calls of a render set, and keeps such a page private', async () => {
    const { app } = await renderApp(`
      export async function render({ url, fetch }) {
        await fetch('/api/health/refresh');
        if (url === '/boom') throw new Error('boom');
        return { html: 'x', headers: { 'cache-control': 'public', 'set-cookie': 'own=1' } };
      }`);
    const cookies = [
      'sid=2; Path=/; HttpOnly; Secure; SameSite=Lax',
      'seen=1; Path=/; HttpOnly; Secure; SameSite=Lax',
    ];
    const res = await app.request('/', page);
    expect(res.headers.getSetCookie()).toEqual(['own=1', ...cookies]);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const failed = await app.request('/boom', page);
    expect(failed.headers.getSetCookie()).toEqual(cookies);
    expect(failed.headers.get('cache-control')).toBe('private, no-store');
    await app.close();
  });

  it('logs VIBE9413 for a call to another origin that the page handles', async () => {
    const { app, lines } = await renderApp(`
      export const render = async ({ fetch }) => ({
        html: await fetch('https://elsewhere.test/').then(() => 'ok', () => 'offline'),
      });`);
    expect(await (await app.request('/', page)).text()).toBe('offline');
    expect(lines.filter((line) => line.level === 'error')).toEqual([
      expect.objectContaining({ code: 'VIBE9413', requestId: expect.any(String) }),
    ]);
    await app.close();
  });

  it('throws VIBE9409, VIBE9410 and VIBE9411 for an entry or template it cannot use', async () => {
    const dir = await temp();
    await writeFile(join(dir, 'index.html'), 'x');
    await writeFile(join(dir, 'none.mjs'), 'export const other = 1;');
    await writeFile(join(dir, 'ok.mjs'), 'export const render = async () => ({ html: "" });');
    await writeFile(join(dir, 'broken.mjs'), 'export const = ;');
    await mkdir(join(dir, 'folder.html'));
    const open = (entry: string, template?: string) =>
      openStatic({ root: dir, render: { entry: join(dir, entry), ...(template && { template }) } });
    expect(await code(open('missing.mjs'))).toBe('VIBE9409');
    expect(await code(open('none.mjs'))).toBe('VIBE9410');
    expect(await code(open('ok.mjs', join(dir, 'missing.html')))).toBe('VIBE9411');
    // A module that does not load for another reason is rethrown as it is.
    expect(await code(open('broken.mjs'))).toBeInstanceOf(Error);
    expect(await code(open('ok.mjs', join(dir, 'folder.html')))).toMatchObject({ code: 'EISDIR' });
    const opened = await open('ok.mjs');
    expect(opened.render?.template).toBe('x');
  });

  it('detects page requests by Accept and extension', () => {
    const html = new Request('http://localhost/', page);
    expect(isPageRequest(html, '/')).toBe(true);
    expect(isPageRequest(html, '/a/b')).toBe(true);
    expect(isPageRequest(html, '/a/B.HTML')).toBe(true);
    expect(isPageRequest(html, '/a/app.js')).toBe(false);
    expect(isPageRequest(new Request('http://localhost/'), '/')).toBe(false);
  });

  it('fetches in process with the page credentials and refuses another origin with VIBE9413', async () => {
    const seen: Request[] = [];
    const handle = async (req: Request) => {
      seen.push(req);
      return new Response(await req.text());
    };
    const pageReq = new Request('https://app.test/page', {
      headers: { cookie: 'sid=1', authorization: 'Bearer page' },
    });
    const { lines, logger } = captureLog();
    const cookies: string[] = [];
    const call = inProcessFetch(pageReq, handle, logger, cookies);
    await call('/api/a');
    await call(new URL('https://app.test/api/b'), { headers: { authorization: 'Bearer own' } });
    const body = await call(new Request('https://app.test/api/c', { method: 'POST', body: 'hi' }));
    expect(await body.text()).toBe('hi');
    expect(
      seen.map((req) => [req.url, req.headers.get('cookie'), req.headers.get('authorization')]),
    ).toEqual([
      ['https://app.test/api/a', 'sid=1', 'Bearer page'],
      ['https://app.test/api/b', 'sid=1', 'Bearer own'],
      ['https://app.test/api/c', 'sid=1', 'Bearer page'],
    ]);
    await expect(call('https://evil.test/')).rejects.toMatchObject({ code: 'VIBE9413' });
    expect(lines).toMatchObject([{ level: 'error', code: 'VIBE9413' }]);
    const bare = inProcessFetch(new Request('https://app.test/'), handle, logger, cookies);
    await bare('/api/d');
    expect(seen.at(-1)?.headers.has('cookie')).toBe(false);
  });
});
