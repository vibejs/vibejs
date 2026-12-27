// oxlint-disable typescript/no-extraneous-class -- modules are plain classes
import { defineContract, get } from '@usevibejs/contract';
import { describe, expect, it, vi } from 'vitest';
import { captureLog } from '../../test/log.ts';
import { Controller, Handle, Module } from '../module/decorators.ts';
import { VibeFactory, type Middleware } from './app.ts';
import { cors, type CorsOptions } from './cors.ts';
import { HttpError } from './errors.ts';

const handler = vi.fn<() => Promise<Response>>(() =>
  Promise.resolve(new Response('ok', { headers: { vary: 'Accept' } })),
);

function call(options: CorsOptions, headers: Record<string, string>, method = 'GET') {
  handler.mockClear();
  return cors(options)(new Request('http://localhost/x', { method, headers }), handler);
}

const preflight = (origin: string, extra: Record<string, string> = {}) => ({
  origin,
  'access-control-request-method': 'POST',
  ...extra,
});

describe('cors', () => {
  it('answers an allowed preflight with 204 and the allow headers, without next', async () => {
    const res = await call(
      { origin: ['https://a.test'], credentials: true, maxAge: 600 },
      preflight('https://a.test', { 'access-control-request-headers': 'x-token' }),
      'OPTIONS',
    );
    expect(res.status).toBe(204);
    expect(handler).not.toHaveBeenCalled();
    expect(Object.fromEntries(res.headers)).toEqual({
      vary: 'Origin',
      'access-control-allow-origin': 'https://a.test',
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, HEAD, PUT, PATCH, POST, DELETE',
      'access-control-allow-headers': 'x-token',
      'access-control-max-age': '600',
    });
  });

  it('uses the configured preflight methods and headers', async () => {
    const res = await call(
      { origin: '*', methods: ['GET'], allowHeaders: ['a', 'b'] },
      preflight('https://b.test', { 'access-control-request-headers': 'c' }),
      'OPTIONS',
    );
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods')).toBe('GET');
    expect(res.headers.get('access-control-allow-headers')).toBe('a, b');
    const bare = await call({ origin: '*' }, preflight('https://b.test'), 'OPTIONS');
    expect(bare.headers.has('access-control-allow-headers')).toBe(false);
    expect(bare.headers.has('access-control-max-age')).toBe(false);
  });

  it('answers a disallowed preflight with 204 and no allow headers', async () => {
    const res = await call(
      { origin: ['https://a.test'] },
      preflight('https://evil.test'),
      'OPTIONS',
    );
    expect(res.status).toBe(204);
    expect(handler).not.toHaveBeenCalled();
    expect(Object.fromEntries(res.headers)).toEqual({ vary: 'Origin' });
  });

  it('passes an OPTIONS request without a CORS preflight on to next', async () => {
    await call({ origin: '*' }, { origin: 'https://a.test' }, 'OPTIONS');
    expect(handler).toHaveBeenCalled();
    await call({ origin: '*' }, { 'access-control-request-method': 'POST' }, 'OPTIONS');
    expect(handler).toHaveBeenCalled();
  });

  it('echoes an allowed origin on actual requests and appends Vary: Origin', async () => {
    const res = await call(
      {
        origin: (origin) => origin.endsWith('.a.test'),
        credentials: true,
        exposeHeaders: ['x-id', 'x-n'],
      },
      { origin: 'https://app.a.test' },
    );
    expect(await res.text()).toBe('ok');
    expect(Object.fromEntries(res.headers)).toMatchObject({
      vary: 'Accept, Origin',
      'access-control-allow-origin': 'https://app.a.test',
      'access-control-allow-credentials': 'true',
      'access-control-expose-headers': 'x-id, x-n',
    });
  });

  it('sends "*" for the wildcard origin, and nothing for a disallowed or missing origin', async () => {
    const any = await call({ origin: '*' }, { origin: 'https://b.test' });
    expect(any.headers.get('access-control-allow-origin')).toBe('*');
    expect(any.headers.has('access-control-allow-credentials')).toBe(false);
    const denied = await call({ origin: () => false }, { origin: 'https://b.test' });
    expect(denied.headers.has('access-control-allow-origin')).toBe(false);
    expect(denied.headers.get('vary')).toBe('Accept, Origin');
    const none = await call({ origin: ['https://a.test'] }, {});
    expect(none.headers.has('access-control-allow-origin')).toBe(false);
  });

  it('copies a response with immutable headers', async () => {
    const res = await cors({ origin: '*' })(new Request('http://localhost/'), () =>
      Promise.resolve(Response.redirect('http://localhost/a', 302)),
    );
    expect(res.headers.get('vary')).toBe('Origin');
    expect(res.headers.get('location')).toBe('http://localhost/a');
  });

  it("throws VIBE9404 for origin '*' with credentials", () => {
    expect(() => cors({ origin: '*', credentials: true })).toThrow(
      expect.objectContaining({ code: 'VIBE9404' }),
    );
  });
});

// Not async, so it throws before there is a promise.
const limit: Middleware = (req, next) => {
  if (req.headers.has('x-many')) throw new HttpError(429, 'TOO_MANY', 'Slow down.');
  return next();
};

describe('cors in a listening app', () => {
  const api = defineContract('/api', { slow: get('/slow', { access: 'public' }) });
  let release: (() => void) | undefined;
  const started = vi.fn<() => void>();

  @Controller(api)
  class ApiController {
    @Handle(api.slow)
    async slow(): Promise<void> {
      started();
      await new Promise<void>((resolve) => (release = resolve));
    }
  }
  @Module({ controllers: [ApiController] })
  class AppModule {}

  async function listen() {
    const { logger } = captureLog();
    const middleware = [cors({ origin: ['https://a.test'] }), limit];
    const app = await VibeFactory.create(AppModule, { logger, middleware });
    const { url } = await app.listen(0, '127.0.0.1');
    const send = (headers: Record<string, string> = {}) =>
      fetch(new URL('api/slow', url), { headers: { origin: 'https://a.test', ...headers } });
    return { app, send };
  }

  it('adds its headers to an error that a later middleware throws', async () => {
    const { app, send } = await listen();
    const res = await send({ 'x-many': '1' });
    expect(res.status).toBe(429);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://a.test');
    expect(await res.json()).toMatchObject({ code: 'TOO_MANY' });
    await app.close();
  });

  it('adds its headers to the 503 while the app closes, and runs no other middleware', async () => {
    const { app, send } = await listen();
    const slow = send();
    await vi.waitFor(() => expect(started).toHaveBeenCalled());
    const closed = app.close();
    const res = await send({ 'x-many': '1' });
    expect(res.status).toBe(503);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://a.test');
    expect(await res.json()).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    release?.();
    expect((await slow).status).toBe(204);
    await closed;
  });
});
