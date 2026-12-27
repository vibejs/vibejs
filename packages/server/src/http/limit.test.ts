// oxlint-disable typescript/no-extraneous-class -- modules are plain classes
import { Agent, request as send } from 'node:http';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { defineContract, files, get, post } from '@usevibejs/contract';
import * as v from 'valibot';
import { expect, it, vi } from 'vitest';
import { captureLog } from '../../test/log.ts';
import { Controller, Handle, Module, UseGuards } from '../module/decorators.ts';
import { VibeFactory, type AppOptions, type Middleware } from './app.ts';
import type { CanActivate, Ctx, RequestContext } from './context.ts';
import { HttpError } from './errors.ts';

const LIMIT = 256 * 1024;
const text = { kind: 'raw', contentType: 'text/plain' } as const;
const api = defineContract('/api', {
  json: post('/json', { access: 'public', invalidates: [], body: v.unknown(), response: text }),
  raw: post('/raw', { access: 'public', invalidates: [], response: text }),
  upload: post('/upload', {
    access: 'public',
    invalidates: [],
    body: files({ maxBytes: 4 * LIMIT, maxFiles: 1, types: ['text/plain'] }),
    response: text,
  }),
  secret: post('/secret', { access: 'public', invalidates: [], response: text }),
  who: get('/who', { access: 'public', response: text }),
  copy: get('/copy', { access: 'public', response: text }),
  wait: get('/wait', { access: 'public', response: text }),
  feed: post('/feed', { access: 'public', invalidates: [], response: text }),
});

class Deny implements CanActivate {
  canActivate(): boolean {
    throw new HttpError(401, 'UNAUTHORIZED');
  }
}

let aborted = 0;

@Controller(api)
class ApiController {
  @Handle(api.who)
  who(ctx: Ctx<typeof api.who>): string {
    return `${String(ctx.ip)} ${String(ctx.req.headers.get('x-user'))}`;
  }
  @Handle(api.copy)
  copy(ctx: Ctx<typeof api.copy>): string {
    return new Request(ctx.req).url;
  }
  @Handle(api.wait)
  wait(ctx: RequestContext): Response {
    ctx.signal.addEventListener('abort', () => aborted++);
    return new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(1)) }));
  }
  @Handle(api.feed)
  feed(ctx: RequestContext): Response {
    return this.wait(ctx);
  }
  @Handle(api.json)
  json(ctx: Ctx<typeof api.json>): Response {
    return new Response(`${String(ctx.ip)} ${JSON.stringify(ctx.body)}`);
  }
  @Handle(api.raw)
  async raw(ctx: Ctx<typeof api.raw>): Promise<Response> {
    return new Response(String((await ctx.req.text()).length));
  }
  @Handle(api.upload)
  upload(ctx: Ctx<typeof api.upload>): Response {
    return new Response(String(ctx.files[0].bytes.length));
  }
  @UseGuards(Deny)
  @Handle(api.secret)
  secret(): Response {
    return new Response('secret');
  }
}

@Module({ controllers: [ApiController] })
class AppModule {}

/** Reads the whole body before the router runs, as an auth or webhook middleware does. */
const reader: Middleware = async (req, next) =>
  new URL(req.url).pathname === '/hook' ? new Response(await req.text()) : next();

/** Cancels the body of a request to /drop, unread. */
const drop: Middleware = async (req, next) => {
  if (new URL(req.url).pathname !== '/drop') return next();
  await req.body?.cancel();
  return new Response('dropped');
};

const replace: Middleware = (req, next) => {
  const headers = new Headers(req.headers);
  headers.set('x-user', 'grace');
  return next(new Request(req, { headers }));
};

const rewrite: Middleware = (req, next) => next(new Request(req.url.replace('/v1/', '/api/'), req));

const readdress: Middleware = (req, next) =>
  next(Object.assign(new Request(req.url), { ip: '203.0.113.7' }));

/** Passes on an upload before the request itself. */
const twice: Middleware = async (req, next) => {
  await next(new Request('http://localhost/api/upload', { method: 'POST' }));
  return next();
};

async function listen(options: AppOptions = {}) {
  const { logger } = captureLog();
  const app = await VibeFactory.create(AppModule, {
    logger,
    bodyLimit: LIMIT,
    middleware: [reader],
    ...options,
  });
  const { url } = await app.listen(0, '127.0.0.1');
  return { app, url };
}

/** `size` bytes in chunks, so the request has no content-length. */
function chunked(size: number): RequestInit {
  let left = size;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const length = Math.min(left, 64 * 1024);
      left -= length;
      if (length > 0) controller.enqueue(new Uint8Array(length).fill(120));
      else controller.close();
    },
  });
  return { method: 'POST', body, duplex: 'half' };
}

it.each(['api/json', 'api/raw', 'hook'])(
  'answers 413 to a body past the limit without a content-length on /%s',
  async (path) => {
    const { app, url } = await listen();
    const res = await fetch(new URL(path, url), {
      ...chunked(16 * LIMIT),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ code: 'BODY_TOO_LARGE' });
    await app.close();
  },
);

it('passes a body of exactly the limit, and keeps the client address', async () => {
  const { app, url } = await listen();
  const raw = await fetch(new URL('api/raw', url), chunked(LIMIT));
  expect(await raw.text()).toBe(String(LIMIT));
  const json = await fetch(new URL('api/json', url), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"a":1}',
  });
  expect(await json.text()).toBe('127.0.0.1 {"a":1}');
  await app.close();
});

it('leaves a files() route to its own limit, whatever other routes allow', async () => {
  const { app, url } = await listen();
  const upload = (path: string, size: number) => {
    const body = new FormData();
    body.set('doc', new File(['x'.repeat(size)], 'a.txt', { type: 'text/plain' }));
    return fetch(new URL(path, url), { method: 'POST', body });
  };
  expect(await (await upload('api/upload', 2 * LIMIT)).text()).toBe(String(2 * LIMIT));
  expect(await (await upload('api/upload', 5 * LIMIT)).json()).toMatchObject({ code: 'VIBE9506' });
  // A multipart content type does not lift the limit elsewhere.
  for (const path of ['api/raw', 'hook']) {
    expect((await upload(path, 2 * LIMIT)).status).toBe(413);
  }
  await app.close();
});

it('answers 400 to an upload with an 8 KB boundary, without a search for it', async () => {
  const { app, url } = await listen();
  const res = await fetch(new URL('api/upload', url), {
    method: 'POST',
    headers: { 'content-type': `multipart/form-data; boundary=${'-'.repeat(8000)}x` },
    body: '-'.repeat(400_000),
  });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({
    code: 'BAD_REQUEST',
    detail: 'The multipart boundary is longer than 70 characters.',
  });
  await app.close();
});

it('limits an upload by the route that serves it, after middleware changed the path', async () => {
  const { app, url } = await listen({ middleware: [rewrite] });
  const body = new FormData();
  body.set('doc', new File(['x'.repeat(2 * LIMIT)], 'a.txt', { type: 'text/plain' }));
  const res = await fetch(new URL('v1/upload', url), { method: 'POST', body });
  expect(await res.text()).toBe(String(2 * LIMIT));
  await app.close();
});

it('keeps the adapter fields of a request with a body, and no body as none', async () => {
  const seen: Request[] = [];
  const spy: Middleware = (req, next) => {
    seen.push(req);
    return next();
  };
  const { app, url } = await listen({ middleware: [spy] });
  await fetch(new URL('api/raw', url), { method: 'POST', body: 'abc' });
  expect(seen[0]).toMatchObject({ ip: '127.0.0.1', runtime: { name: 'node' } });
  await app.request('/api/raw', { method: 'POST' });
  expect(seen[1].body).toBeNull();
  await app.close();
});

it('aborts the signals of a request with a body and of its clone', async () => {
  const kept: Request[] = [];
  const keep: Middleware = async (req, next) => {
    kept.push(req, req.clone());
    return next();
  };
  const { logger } = captureLog();
  const app = await VibeFactory.create(AppModule, { logger, middleware: [keep] });
  const controller = new AbortController();
  const { signal } = controller;
  const sent = new Request('http://localhost/api/raw', { method: 'POST', body: 'abc', signal });
  await app.fetch(sent);
  controller.abort();
  expect(kept.map((req) => req.signal.aborted)).toEqual([true, true]);
});

it('aborts a signal that outlives its request', async () => {
  const signals: AbortSignal[] = [];
  const keep: Middleware = async (req, next) => {
    signals.push(req.signal);
    return next();
  };
  const { logger } = captureLog();
  const app = await VibeFactory.create(AppModule, { logger, middleware: [keep] });
  const controller = new AbortController();
  const { signal } = controller;
  const sent = new Request('http://localhost/api/raw', { method: 'POST', body: 'abc', signal });
  await app.fetch(sent);
  setFlagsFromString('--expose-gc');
  for (let i = 0; i < 5; i++) {
    runInNewContext('gc()');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  controller.abort();
  expect(signals[0].aborted).toBe(true);
});

it('gives each next() of middleware the limit of the route it reaches', async () => {
  const { logger } = captureLog();
  const app = await VibeFactory.create(AppModule, { logger, bodyLimit: 4, middleware: [twice] });
  const res = await app.request('/api/raw', { method: 'POST', body: '12345' });
  expect(res.status).toBe(413);
});

it('answers a method that no Request can have', async () => {
  const { app, url } = await listen();
  const status = (path: string) =>
    new Promise<number | undefined>((resolve, reject) => {
      const req = send(new URL(path, url), { method: 'TRACE' }, (res) => {
        res.resume().on('end', () => resolve(res.statusCode));
      });
      req.on('error', reject).end();
    });
  expect(await status('api/raw')).toBe(405);
  expect(await status('hook')).toBe(404);
  await app.close();
});

it('serves the next request of a connection after a body that was refused or not read', async () => {
  const { app, url } = await listen({ middleware: [reader, drop] });
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const status = (path: string, size: number) =>
    new Promise<number | undefined>((resolve, reject) => {
      const headers = { 'transfer-encoding': 'chunked' };
      const req = send(new URL(path, url), { method: 'POST', agent, headers }, (res) => {
        res.resume().on('end', () => resolve(res.statusCode));
      });
      req.setTimeout(2000, () => req.destroy(new Error(`${path} timed out`)));
      req.on('error', reject).end('x'.repeat(size));
    });
  expect(await status('api/secret', LIMIT)).toBe(401);
  expect(await status('api/none', LIMIT)).toBe(404);
  expect(await status('drop', LIMIT)).toBe(200);
  expect(await status('api/raw', 8 * LIMIT)).toBe(413);
  expect(await status('hook', 8 * LIMIT)).toBe(413);
  expect(await status('api/raw', 3)).toBe(200);
  agent.destroy();
  await app.close();
});

it('lets middleware replace a request that has a body, over a real connection', async () => {
  const seen = vi.fn<(user: string | null) => void>();
  const check: Middleware = (req, next) => {
    seen(req.headers.get('x-user'));
    return next();
  };
  const { app, url } = await listen({ middleware: [replace, check] });
  const res = await fetch(new URL('api/raw', url), { method: 'POST', body: 'abc' });
  expect(await res.text()).toBe('3');
  expect(seen).toHaveBeenCalledWith('grace');
  await app.close();
});

it('cancels the body of an in-process request when middleware does', async () => {
  const { logger } = captureLog();
  const app = await VibeFactory.create(AppModule, { logger, middleware: [drop] });
  const cancel = vi.fn<() => void>();
  const body = new ReadableStream({ cancel });
  const init = { method: 'POST', body, duplex: 'half' as const };
  expect((await app.fetch(new Request('http://localhost/drop', init))).status).toBe(200);
  expect(cancel).toHaveBeenCalledOnce();
  expect(await (await app.request('/drop', { method: 'POST' })).text()).toBe('dropped');
});

it.each(['GET', 'HEAD', 'POST'])('serves a %s request that middleware replaced', async (method) => {
  const { app, url } = await listen({ middleware: [replace] });
  const res = await fetch(new URL(method === 'POST' ? 'api/raw' : 'api/who', url), { method });
  expect(res.status).toBe(200);
  expect(await res.text()).toBe({ GET: '127.0.0.1 grace', HEAD: '', POST: '0' }[method]);
  await app.close();
});

it('keeps the address of a replaced request, unless middleware sets one', async () => {
  const { app, url } = await listen({ middleware: [readdress, replace] });
  expect(await (await fetch(new URL('api/who', url))).text()).toBe('203.0.113.7 grace');
  await app.close();
});

it('gives handlers a request that new Request() accepts', async () => {
  const { app, url } = await listen();
  expect(await (await fetch(new URL('api/copy', url))).text()).toBe(
    String(new URL('api/copy', url)),
  );
  await app.close();
});

it.each([
  ['GET', 'api/wait', []],
  ['GET', 'api/wait', [replace]],
  ['POST', 'api/feed', []],
])('aborts the signal of a %s to /%s after a garbage collection', async (method, path, list) => {
  aborted = 0;
  const { app, url } = await listen({ middleware: list });
  const client = new AbortController();
  const res = await fetch(new URL(path, url), { method, signal: client.signal });
  await res.body!.getReader().read();
  setFlagsFromString('--expose-gc');
  for (let i = 0; i < 5; i++) {
    runInNewContext('gc()');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  client.abort();
  await vi.waitFor(() => expect(aborted).toBe(1));
  await app.close();
});
