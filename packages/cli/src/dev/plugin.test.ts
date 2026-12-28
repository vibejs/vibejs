import type { IncomingMessage } from 'node:http';
import { Logger as ServerLogger } from '@usevibejs/server';
import { createLogger } from 'vite';
import { describe, expect, it, vi } from 'vitest';
import type { DevLog, LogEntry } from './log.ts';
import { allowViteStyles, isPageRequest, pageFetch, serverLogger, viteLogger } from './plugin.ts';

const ROOT = '/project';

function recorder() {
  const entries: Omit<LogEntry, 't'>[] = [];
  const log: DevLog = { write: (e) => entries.push(e), failed: new Set(), close: () => {} };
  return { log, entries };
}

function setup() {
  const base = createLogger('silent');
  const calls = vi.spyOn(base, 'error');
  const { log, entries } = recorder();
  return { logger: viteLogger(ROOT, log, base), entries, calls };
}

describe('viteLogger', () => {
  // As Vite 8's forwardConsole plugin formats them, colors included.
  const FORWARDED = {
    consoleError: '\u001b[2m[console.error] \u001b[22mfixture',
    consoleWarn: '\u001b[2m[console.warn] \u001b[22mcareful',
    rejection:
      '\u001b[31m[Unhandled rejection] \u001b[1mError\u001b[22m: fixture rejection\n\u001b[39m > src/main.ts:6:39\n',
    error: '\u001b[31m[Unhandled error] \u001b[1mTypeError\u001b[22m: x is undefined\n\u001b[39m',
  };

  it('maps messages forwarded from the browser to source browser, without colors', () => {
    const { logger, entries, calls } = setup();
    logger.error(FORWARDED.consoleError, { timestamp: true });
    logger.warn(FORWARDED.consoleWarn, { timestamp: true });
    logger.error(FORWARDED.rejection, { timestamp: true });
    logger.error(FORWARDED.error, { timestamp: true });
    expect(calls).toHaveBeenCalledTimes(3);
    expect(entries).toEqual([
      { level: 'error', source: 'browser', msg: '[console.error] fixture' },
      { level: 'warn', source: 'browser', msg: '[console.warn] careful' },
      {
        level: 'error',
        source: 'browser',
        msg: '[Unhandled rejection] Error: fixture rejection\n > src/main.ts:6:39',
      },
      { level: 'error', source: 'browser', msg: '[Unhandled error] TypeError: x is undefined' },
    ]);
  });

  it('maps other messages to source vite', () => {
    const { logger, entries } = setup();
    logger.info('page reload src/main.ts');
    logger.warnOnce('once');
    logger.error('Internal server error: boom', { error: new Error('boom') });
    expect(entries).toEqual([
      { level: 'info', source: 'vite', msg: 'page reload src/main.ts' },
      { level: 'warn', source: 'vite', msg: 'once' },
      { level: 'error', source: 'vite', msg: 'Internal server error: boom' },
    ]);
  });

  it('logs a message that is not a string', () => {
    const { logger, entries } = setup();
    // As a plugin written in JavaScript does.
    const untyped: { error(msg: unknown): void; warn(msg: unknown): void } = logger;
    untyped.error(new TypeError('boom'));
    untyped.warn(undefined);
    expect(entries).toEqual([
      { level: 'error', source: 'vite', msg: 'TypeError: boom' },
      { level: 'warn', source: 'vite', msg: 'undefined' },
    ]);
  });

  it('takes the code and location of a C2 error with a VIBE code', () => {
    const { logger, entries } = setup();
    const located = {
      code: 'VIBE1001',
      id: `${ROOT}/ui/src/A.vibe?vibe&type=style`,
      loc: { line: 2, column: 5 },
    };
    logger.error('x', { error: Object.assign(new Error('x'), located) });
    logger.error('y', {
      error: Object.assign(new Error('y'), { code: 'VIBE1002', id: `${ROOT}/ui/b.ts` }),
    });
    logger.error('z', {
      error: Object.assign(new Error('z'), { code: 'PARSE_ERROR', id: `${ROOT}/c.ts` }),
    });
    logger.error('w', { error: Object.assign(new Error('w'), { code: 'VIBE1003' }) });
    expect(entries).toEqual([
      {
        level: 'error',
        source: 'vite',
        msg: 'x',
        code: 'VIBE1001',
        file: 'ui/src/A.vibe',
        line: 2,
        column: 5,
      },
      {
        level: 'error',
        source: 'vite',
        msg: 'y',
        code: 'VIBE1002',
        file: 'ui/b.ts',
        line: undefined,
        column: undefined,
      },
      { level: 'error', source: 'vite', msg: 'z' },
      { level: 'error', source: 'vite', msg: 'w' },
    ]);
  });
});

describe('serverLogger', () => {
  it('writes source server entries with the VIBE code and the stack of an error field', () => {
    const { log, entries } = recorder();
    const logger = serverLogger(ServerLogger, log);
    expect(logger).toBeInstanceOf(ServerLogger);
    const cause = new Error('boom');
    const error = new Error('bad');
    logger.debug('request', { requestId: 'r1' });
    logger.info('listening');
    logger.warn('slow', { code: 'VIBE9402' });
    logger.error('failed', { code: 'VIBE9503', cause });
    logger.child({ requestId: 'r2', code: 'VIBE9101' }).child({ error }).error('nested');
    logger.error('not a code', { code: 'E_FAIL', cause: 'text' });
    expect(entries).toEqual([
      { level: 'debug', source: 'server', msg: 'request', code: undefined, stack: undefined },
      { level: 'info', source: 'server', msg: 'listening', code: undefined, stack: undefined },
      { level: 'warn', source: 'server', msg: 'slow', code: 'VIBE9402', stack: undefined },
      { level: 'error', source: 'server', msg: 'failed', code: 'VIBE9503', stack: cause.stack },
      { level: 'error', source: 'server', msg: 'nested', code: 'VIBE9101', stack: error.stack },
      { level: 'error', source: 'server', msg: 'not a code', code: undefined, stack: undefined },
    ]);
  });
});

describe('pageFetch', () => {
  it('calls the backend with the page credentials and refuses another origin', async () => {
    const seen: Request[] = [];
    const handle = async (req: Request) => {
      seen.push(req);
      return new Response(await req.text());
    };
    const page = Object.assign(
      new Request('http://localhost:5173/page', {
        headers: { cookie: 'sid=1', authorization: 'Bearer page' },
      }),
      { ip: '127.0.0.1' },
    );
    const { log, entries } = recorder();
    const call = pageFetch(page, handle, log, []);
    await call('/api/a', { headers: { authorization: 'Bearer own' } });
    const res = await call(
      new Request('http://localhost:5173/api/b', { method: 'POST', body: 'hi' }),
    );
    expect(await res.text()).toBe('hi');
    expect(
      seen.map((req) => [req.url, req.headers.get('cookie'), req.headers.get('authorization')]),
    ).toEqual([
      ['http://localhost:5173/api/a', 'sid=1', 'Bearer own'],
      ['http://localhost:5173/api/b', 'sid=1', 'Bearer page'],
    ]);
    expect(seen[0]).toMatchObject({ ip: '127.0.0.1' });
    await expect(call('https://elsewhere.test/')).rejects.toThrow("leaves the app's origin");
    // The page can handle the failed call, so the log is the only sign of the mistake.
    const refused = expect.stringContaining('https://elsewhere.test/');
    expect(entries).toEqual([{ level: 'error', source: 'vibejs', msg: refused, code: 'VIBE9413' }]);
    await pageFetch(new Request('http://localhost:5173/'), handle, log, [])('/api/c');
    expect(seen.at(-1)?.headers.has('cookie')).toBe(false);
  });
});

/** A request with only the fields `isPageRequest` reads. */
function nodeRequest(method: string, headers: IncomingMessage['headers'] = {}): IncomingMessage {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, typescript/no-unsafe-class-instance-assignment -- only method and headers are read
  return { method, headers } as IncomingMessage;
}

describe('isPageRequest', () => {
  it('takes a navigation and a tool that accepts everything, but no asset', () => {
    const html = { accept: 'text/html,*/*;q=0.8' };
    expect(isPageRequest(nodeRequest('GET', html), '/a/b')).toBe(true);
    expect(isPageRequest(nodeRequest('HEAD', html), '/a/B.HTML')).toBe(true);
    expect(isPageRequest(nodeRequest('GET'), '/')).toBe(true);
    expect(isPageRequest(nodeRequest('GET', { accept: '*/*' }), '/')).toBe(true);
    expect(isPageRequest(nodeRequest('GET', html), '/src/main.ts')).toBe(false);
    expect(isPageRequest(nodeRequest('POST', html), '/')).toBe(false);
    expect(isPageRequest(nodeRequest('GET', { accept: 'application/json' }), '/')).toBe(false);
    expect(isPageRequest(nodeRequest('GET'), '/@vite/client')).toBe(false);
    const script = { accept: '*/*', 'sec-fetch-dest': 'script' };
    expect(isPageRequest(nodeRequest('GET', script), '/chunk')).toBe(false);
  });
});

/** An HTML page with `headers`. */
const page = (headers: Record<string, string>) =>
  new Response('<head lang="en"><title>x</title></head>', {
    status: 201,
    headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
  });

describe('allowViteStyles', () => {
  it.each([
    ["default-src 'self'", "default-src 'self'; style-src-elem 'self' 'nonce-N'"],
    ["default-src 'none'; ", "default-src 'none'; style-src-elem 'nonce-N'"],
    [
      "Style-Src 'self' https://fonts.example; default-src 'none'",
      "Style-Src 'self' https://fonts.example; default-src 'none'; style-src-elem 'self' https://fonts.example 'nonce-N'",
    ],
    [
      "style-src-elem 'self'; style-src 'none'",
      "style-src 'none'; style-src-elem 'self' 'nonce-N'",
    ],
    // One header with two policies: both have to let a style pass.
    ["default-src 'self', style-src a.example", expect.stringMatching(/'nonce-N', .*'nonce-N'$/)],
    // A nonce would turn 'unsafe-inline' off, and without a rule every style passes.
    ["style-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'"],
    ["frame-ancestors 'none'", "frame-ancestors 'none'"],
  ])('lets the styles of Vite pass %s', async (policy, expected) => {
    for (const name of ['content-security-policy', 'content-security-policy-report-only']) {
      const res = await allowViteStyles(page({ [name]: policy, 'x-own': '1' }));
      expect([res.status, res.headers.get('x-own')]).toEqual([201, '1']);
      const nonce = /<head lang="en">\n    <meta property="csp-nonce" nonce="([\w-]{36})">/.exec(
        await res.text(),
      )![1];
      expect(res.headers.get(name)!.replaceAll(nonce, 'N')).toEqual(expected);
    }
  });

  it('leaves a page without a policy and everything else alone', async () => {
    const policy = { 'content-security-policy': "default-src 'self'" };
    for (const res of [page({}), Response.json({}, { headers: policy }), new Response(null)])
      expect(await allowViteStyles(res)).toBe(res);
  });
});
