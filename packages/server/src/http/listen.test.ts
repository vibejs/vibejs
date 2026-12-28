// oxlint-disable typescript/no-extraneous-class -- modules are plain classes
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { defineContract, get } from '@usevibejs/contract';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureLog } from '../../test/log.ts';
import { Controller, Handle, Module } from '../module/decorators.ts';
import type { OnApplicationShutdown, OnModuleDestroy } from '../module/lifecycle.ts';
import { VibeFactory, type AppOptions, type Middleware } from './app.ts';
import type { Ctx } from './context.ts';
import { cors } from './cors.ts';

const api = defineContract('/api', {
  shared: get('/shared', {
    access: 'public',
    response: { kind: 'raw', contentType: 'text/plain' },
  }),
  hello: get('/hello', { access: 'public', response: { kind: 'raw', contentType: 'text/plain' } }),
  ip: get('/ip', { access: 'public', response: { kind: 'raw', contentType: 'text/plain' } }),
  slow: get('/slow', { access: 'public' }),
  stream: get('/stream', {
    access: 'public',
    response: { kind: 'raw', contentType: 'text/plain' },
  }),
  broken: get('/broken/:as', {
    access: 'public',
    response: { kind: 'raw', contentType: 'text/plain' },
  }),
  follow: get('/follow', {
    access: 'public',
    response: { kind: 'raw', contentType: 'text/plain' },
  }),
  encoded: get('/encoded/:encoding', {
    access: 'public',
    response: { kind: 'raw', contentType: 'text/plain' },
  }),
  proxy: get('/proxy/:encoding', {
    access: 'public',
    response: { kind: 'raw', contentType: 'text/plain' },
  }),
});

let log: string[] = [];
let release: () => void = () => {};
let fail = false;
const greeting = 'hello '.repeat(100);
let upstream = '';
const shared = new Response('shared');

@Controller(api)
class ApiController implements OnModuleDestroy {
  @Handle(api.shared)
  shared(): Response {
    return shared;
  }
  @Handle(api.hello)
  hello(ctx: Ctx<typeof api.hello>): Response {
    return new Response(`hello ${String(ctx.ip !== undefined)}`);
  }
  @Handle(api.ip)
  ip(ctx: Ctx<typeof api.ip>): string {
    return `${String(ctx.ip)} ${ctx.url.origin}`;
  }
  @Handle(api.slow)
  async slow(): Promise<void> {
    log.push('slow start');
    await new Promise<void>((resolve) => (release = resolve));
    log.push('slow end');
  }
  @Handle(api.stream)
  stream(): Response {
    return new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(1)) }));
  }
  @Handle(api.broken)
  broken(ctx: Ctx<typeof api.broken>): Response | ReadableStream {
    let pulls = 0;
    const body = new ReadableStream({
      async pull(c) {
        if (pulls++ === 0) return c.enqueue(new Uint8Array(1));
        await new Promise((resolve) => setTimeout(resolve, 20));
        throw new Error('lost the database');
      },
    });
    return ctx.params.as === 'stream' ? body : new Response(body);
  }
  /** A stream that fails when its client goes away, as an aborted upstream `fetch` does. */
  @Handle(api.follow)
  follow(ctx: Ctx<typeof api.follow>): ReadableStream {
    return new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array(1));
        ctx.signal.addEventListener('abort', () => {
          log.push('aborted');
          c.error(ctx.signal.reason);
        });
      },
    });
  }
  @Handle(api.encoded)
  encoded({ params: { encoding } }: Ctx<typeof api.encoded>): Response {
    const body = encoding === 'gzip' ? gzipSync(greeting) : Buffer.from(greeting);
    const headers = { 'content-encoding': encoding, 'content-length': String(body.length) };
    return new Response(body, { headers });
  }
  @Handle(api.proxy)
  proxy(ctx: Ctx<typeof api.proxy>): Promise<Response> {
    return fetch(new URL(`api/encoded/${ctx.params.encoding}`, upstream));
  }
  onModuleDestroy(): void {
    log.push('onModuleDestroy');
    if (fail) throw new Error('destroy failed');
  }
}

@Module({ controllers: [ApiController] })
class AppModule implements OnApplicationShutdown {
  onApplicationShutdown(signal?: string): void {
    log.push(`onApplicationShutdown(${String(signal)})`);
  }
}

async function create(shutdownTimeout?: number) {
  log = [];
  fail = false;
  const { lines, logger } = captureLog();
  const app = await VibeFactory.create(AppModule, { logger, shutdownTimeout });
  return { app, lines };
}

/** Copies the answer, as the docs show it for a middleware that adds a header. */
const copies: Middleware = async (_req, next) => {
  const res = await next();
  return new Response(res.body, res);
};

/** What the handler sees of a request from 127.0.0.1 with these headers. */
async function seen(trustProxy: AppOptions['trustProxy'], headers: Record<string, string>) {
  const app = await VibeFactory.create(AppModule, { logger: captureLog().logger, trustProxy });
  const { url } = await app.listen(0, '127.0.0.1');
  const text = await (await fetch(new URL('api/ip', url), { headers })).text();
  await app.close();
  return text.replace(new URL(url).host, 'HOST');
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('listen', () => {
  it('serves real requests over loopback and logs listening', async () => {
    const { app, lines } = await create();
    const { url } = await app.listen(0, '127.0.0.1');
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(lines).toContainEqual(expect.objectContaining({ level: 'info', msg: 'listening', url }));
    const res = await fetch(new URL('api/hello', url));
    expect(await res.text()).toBe('hello true');
    expect(res.headers.get('x-request-id')).not.toBeNull();
    await expect(app.listen(0)).rejects.toMatchObject({ code: 'VIBE9403', args: { url } });
    await app.close();
    await expect(fetch(new URL('api/hello', url))).rejects.toThrow('fetch failed');
  });

  it.each(['stream', 'response'])('logs a %s body that breaks midway', async (as) => {
    const { app, lines } = await create();
    const { url } = await app.listen(0, '127.0.0.1');
    const res = await fetch(new URL(`api/broken/${as}`, url));
    expect(res.status).toBe(200);
    await expect(res.text()).rejects.toThrow('terminated');
    expect(lines.filter((line) => line.level === 'error')).toEqual([
      expect.objectContaining({
        code: 'VIBE9509',
        requestId: res.headers.get('x-request-id'),
        cause: expect.objectContaining({ message: 'lost the database' }),
      }),
    ]);
    await app.close();
  });

  it('passes on a fetched response, which fetch has decoded unless it does not know the encoding', async () => {
    // A middleware that answers with a fetched response, inside two that copy it.
    const proxy: Middleware = (req, next) =>
      req.url.endsWith('/direct')
        ? fetch(new URL('api/encoded/gzip', upstream))
        : req.url.endsWith('/plain')
          ? fetch(new URL('api/hello', upstream))
          : next();
    const app = await VibeFactory.create(AppModule, {
      logger: captureLog().logger,
      middleware: [cors({ origin: '*' }), copies, proxy],
    });
    const { url } = await app.listen(0, '127.0.0.1');
    upstream = url;
    for (const path of ['api/proxy/gzip', 'direct']) {
      const res = await fetch(new URL(path, url));
      expect(await res.text()).toBe(greeting);
      expect(res.headers.has('content-encoding')).toBe(false);
    }
    const head = await fetch(new URL('api/proxy/gzip', url), { method: 'HEAD' });
    expect(head.headers.has('content-encoding')).toBe(false);
    // An answer that was never encoded keeps its headers.
    expect(await (await fetch(new URL('plain', url))).text()).toBe('hello true');
    const unknown = await fetch(new URL('api/proxy/unknown', url));
    expect(await unknown.text()).toBe(greeting);
    expect(unknown.headers.get('content-encoding')).toBe('unknown');
    await app.close();
  });

  it('does not log a stream that ends because its client is gone', async () => {
    const { app, lines } = await create();
    const { url } = await app.listen(0, '127.0.0.1');
    const client = new AbortController();
    const res = await fetch(new URL('api/follow', url), { signal: client.signal });
    await res.body!.getReader().read();
    client.abort();
    await vi.waitFor(() => expect(log).toEqual(['aborted']));
    await app.close();
    expect(lines.filter((line) => line.level === 'error')).toEqual([]);
  });

  it('throws VIBE9403 after close started', async () => {
    const { app } = await create();
    void app.close();
    await expect(app.listen(0)).rejects.toMatchObject({ code: 'VIBE9403', args: { url: 'none' } });
  });

  it('throws VIBE9403 and serves nothing when close starts while srvx loads', async () => {
    const { app } = await create();
    const listening = app.listen(0, '127.0.0.1');
    await app.close();
    await expect(listening).rejects.toMatchObject({ code: 'VIBE9403', args: { url: 'none' } });
  });

  it('can listen again after a failed listen', async () => {
    const first = await create();
    const { url } = await first.app.listen(0, '127.0.0.1');
    const { app } = await create();
    await expect(app.listen(Number(new URL(url).port), '127.0.0.1')).rejects.toMatchObject({
      code: 'EADDRINUSE',
    });
    await expect(app.listen(0, '127.0.0.1')).resolves.toEqual({ url: expect.any(String) });
    await Promise.all([first.app.close(), app.close()]);
  });

  it('answers a Response that was already sent with a problem, and logs it', async () => {
    const { app, lines } = await create();
    const { url } = await app.listen(0, '127.0.0.1');
    expect(await (await fetch(new URL('api/shared', url))).text()).toBe('shared');
    const res = await fetch(new URL('api/shared', url));
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(res.headers.get('x-request-id')).not.toBeNull();
    expect(lines).toContainEqual(expect.objectContaining({ level: 'error', code: 'VIBE9503' }));
    await app.close();
  });

  it('listens on port 3000 by default', async () => {
    const close = vi.fn<(force: boolean) => Promise<void>>(async () => {});
    const serve = vi.fn<(options: { port: number }) => object>(() => ({
      url: 'http://localhost:3000/',
      ready: async () => {},
      close,
    }));
    vi.doMock('srvx', () => ({ serve }));
    try {
      const { app } = await create();
      await expect(app.listen()).resolves.toEqual({ url: 'http://localhost:3000/' });
      expect(serve).toHaveBeenCalledWith(expect.objectContaining({ port: 3000 }));
      await app.close();
      expect(close).toHaveBeenCalledWith(false);
    } finally {
      vi.doUnmock('srvx');
    }
  });
});

describe('trustProxy', () => {
  const forged = {
    'x-forwarded-for': '6.6.6.6, 203.0.113.7, 10.0.0.2',
    'x-forwarded-proto': 'https',
    'x-forwarded-host': 'app.test',
    forwarded: 'for=6.6.6.6',
    'x-real-ip': '6.6.6.6',
  };

  it('ignores every forwarded header by default', async () => {
    expect(await seen(undefined, forged)).toBe('127.0.0.1 http://HOST');
    expect(await seen(false, forged)).toBe('127.0.0.1 http://HOST');
  });

  it('ignores them when the peer is not a listed proxy', async () => {
    expect(await seen(['10.0.0.2'], forged)).toBe('127.0.0.1 http://HOST');
  });

  it('takes the last address that is not a trusted proxy, not one the client sent', async () => {
    expect(await seen(['127.0.0.1', '10.0.0.2'], forged)).toBe('203.0.113.7 https://app.test');
    const appended = { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' };
    expect(await seen('loopback', appended)).toBe('203.0.113.7 http://HOST');
    expect(await seen('loopback', {})).toBe('127.0.0.1 http://HOST');
  });

  it.each([
    ['203.0.113.7:51234', '203.0.113.7'],
    ['[2001:db8::7]:51234', '2001:db8::7'],
    ['2001:db8::7', '2001:db8::7'],
  ])('takes %s without the port that some proxies add', async (address, ip) => {
    expect(await seen('loopback', { 'x-forwarded-for': address })).toBe(`${ip} http://HOST`);
  });

  it('takes the first address with true', async () => {
    expect(await seen(true, forged)).toBe('6.6.6.6 https://app.test');
  });

  it('gives the in-process calls of a rendered page the address of the page request', async () => {
    const root = await mkdtemp(join(tmpdir(), 'vibe-ip-'));
    const entry = join(root, 'entry.mjs');
    await writeFile(join(root, 'index.html'), '');
    await writeFile(
      entry,
      `export const render = async ({ fetch }) => ({
        html: await (await fetch('/v1/api/ip', { headers: { 'x-forwarded-for': '6.6.6.6' } })).text(),
      });`,
    );
    const app = await VibeFactory.create(AppModule, {
      basePath: '/v1',
      logger: captureLog().logger,
      trustProxy: 'loopback',
      static: { root, render: { entry } },
    });
    const { url } = await app.listen(0, '127.0.0.1');
    const headers = { accept: 'text/html', 'x-forwarded-for': '203.0.113.7' };
    const res = await fetch(url, { headers });
    expect(await res.text()).toMatch(/^203\.0\.113\.7 /);
    await app.close();
    await rm(root, { recursive: true });
  });
});

describe('close', () => {
  it('drains a running request, answers new ones with 503, then runs the hooks', async () => {
    const { app } = await create();
    const slow = app.request('/api/slow');
    await vi.waitFor(() => expect(log).toEqual(['slow start']));
    const closed = app.close('SIGTERM');
    const rejected = await app.request('/api/hello');
    expect(rejected.status).toBe(503);
    expect(log).toEqual(['slow start']);
    release();
    expect((await slow).status).toBe(204);
    await closed;
    expect(log).toEqual([
      'slow start',
      'slow end',
      'onModuleDestroy',
      'onApplicationShutdown(SIGTERM)',
    ]);
  });

  it('force-closes after shutdownTimeout, logs VIBE9402 and still runs the hooks', async () => {
    vi.useFakeTimers();
    const { app, lines } = await create(500);
    await app.listen(0, '127.0.0.1');
    void app.request('/api/slow');
    await vi.waitFor(() => expect(log).toEqual(['slow start']));
    const closed = app.close();
    await vi.advanceTimersByTimeAsync(500);
    await closed;
    expect(lines).toContainEqual(expect.objectContaining({ level: 'warn', code: 'VIBE9402' }));
    expect(lines.find((line) => line.code === 'VIBE9402')?.msg).toContain('1 requests');
    expect(log).toEqual(['slow start', 'onModuleDestroy', 'onApplicationShutdown(undefined)']);
    release();
  });

  it('closes within shutdownTimeout while a client still receives a stream', async () => {
    const { app, lines } = await create(100);
    const { url } = await app.listen(0, '127.0.0.1');
    const reader = (await fetch(new URL('api/stream', url))).body!.getReader();
    await reader.read();
    await app.close();
    await expect(reader.read()).rejects.toThrow('terminated');
    expect(lines).toContainEqual(expect.objectContaining({ level: 'warn', code: 'VIBE9402' }));
    expect(log).toEqual(['onModuleDestroy', 'onApplicationShutdown(undefined)']);
  });

  it('closes within shutdownTimeout while a client still sends a refused body', async () => {
    const { app } = await create(100);
    const { url } = await app.listen(0, '127.0.0.1');
    const req = request(new URL('api/none', url), { method: 'POST' });
    const answered = new Promise<number | undefined>((resolve, reject) => {
      req.on('response', (res) => resolve(res.resume().statusCode)).on('error', reject);
    });
    req.write('x');
    expect(await answered).toBe(404);
    const closed = new Promise((resolve) => req.on('close', resolve));
    await app.close();
    await closed;
    expect(log).toEqual(['onModuleDestroy', 'onApplicationShutdown(undefined)']);
  });

  it('returns the same promise on every call and runs the hooks once', async () => {
    const { app } = await create();
    const first = app.close('SIGINT');
    expect(app.close()).toBe(first);
    await first;
    expect(log).toEqual(['onModuleDestroy', 'onApplicationShutdown(SIGINT)']);
  });
});

describe('enableShutdownHooks', () => {
  it('closes the app on SIGTERM, then re-raises the signal', async () => {
    const { app } = await create();
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    expect(app.enableShutdownHooks()).toBe(app);
    process.emit('SIGTERM');
    await vi.waitFor(() => expect(kill).toHaveBeenCalledWith(process.pid, 'SIGTERM'));
    expect(log).toEqual(['onModuleDestroy', 'onApplicationShutdown(SIGTERM)']);
    expect(process.listenerCount('SIGINT')).toBe(0);
  });

  it('logs a failed close and sets the exit code before re-raising', async () => {
    const { app, lines } = await create();
    fail = true;
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    const exitCode = process.exitCode;
    app.enableShutdownHooks(['SIGUSR2']);
    process.emit('SIGUSR2');
    await vi.waitFor(() => expect(kill).toHaveBeenCalledWith(process.pid, 'SIGUSR2'));
    expect(process.exitCode).toBe(1);
    process.exitCode = exitCode;
    expect(lines).toContainEqual(
      expect.objectContaining({
        level: 'error',
        msg: 'shutdown failed',
        error: expect.objectContaining({ code: 'VIBE9204' }),
      }),
    );
  });

  it('is a no-op without process', async () => {
    const { app } = await create();
    const once = vi.spyOn(process, 'once');
    vi.stubGlobal('process', undefined);
    expect(app.enableShutdownHooks()).toBe(app);
    vi.unstubAllGlobals();
    expect(once).not.toHaveBeenCalled();
    await app.close();
  });
});
