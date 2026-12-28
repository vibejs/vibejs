import { beforeAll, describe, expect, it } from 'vitest';
import { runCases } from '../../test/rules.ts';

const SHARED = `
import { defineContract, get, post } from '@usevibejs/contract';
import { z } from 'zod';
export const links = defineContract('/links', {
  open: get('/:id', { access: 'public', params: z.object({ id: z.string() }), query: z.object({ to: z.string(), sort: z.enum(['name', 'created']) }), response: z.string() }),
  add: post('/', { access: 'user', invalidates: [], body: z.object({ url: z.string(), size: z.number() }), response: z.string() }),
});
export type Open = import('@usevibejs/server').Ctx<typeof links.open>;
export type Add = import('@usevibejs/server').Ctx<typeof links.add>;
export interface Db { exec(sql: string): void; prepare(sql: string): { get(...values: unknown[]): unknown } }
export declare const db: Db;
export declare const join: (list: string[]) => string;
export declare const quote: (name: string) => string;
export declare const allowed: Record<string, string>;
export const HOSTS = ['example.com'];
`;

const server: Record<string, string> = {
  'an SQL statement': `
    const TABLE = 'user';
    export function find(ids: string[], name: string, limit: number, order: 'name' | 'created') {
      db.exec(\`INSERT INTO entry VALUES ('\${/*!VIBE8715*/name}')\`);
      db.prepare('SELECT * FROM user WHERE name = "' + /*!VIBE8715*/name + '"');
      const sql = \`DELETE FROM user WHERE id IN (\${/*!VIBE8715*/ids.join()})\`;
      db.exec(sql);
      db.prepare(\`SELECT * FROM \${TABLE} WHERE id IN (\${ids.map(() => '?').join(', ')}) ORDER BY \${order} LIMIT \${limit}\`);
      db.prepare(\`SELECT * FROM \${quote(name)} WHERE \${limit > 1 ? 'a = 1' : 'b = 2'} AND c IN (\${Array(3).fill('?').join()})\`);
      db.prepare('SELECT ' + ['a', 'b'].join(', ') + ' FROM user');
      const TABLES = { user: 'app_users', team: 'teams' };
      db.prepare(\`SELECT * FROM \${TABLES[limit > 1 ? 'user' : 'team']} JOIN \${TABLES.team}\`);
      const MIXED = { user: 'app_users', own: name };
      db.prepare(\`SELECT * FROM \${/*!VIBE8715*/MIXED[limit > 1 ? 'user' : 'own']}\`);
      let more = 'SELECT * FROM user WHERE 1 = 1';
      more += \` AND name = '\${/*!VIBE8715*/name}'\`;
      more += /*!VIBE8715*/name;
      more += ' LIMIT 1';
      db.exec(more);
      let sum = 0;
      sum += limit;
      db.exec('SELECT * FROM a WHERE b = "$1"'.replace('$1', 'x').replaceAll(/x/g, 'y'));
      db.exec(\`SELECT \${'x'.replaceAll(/x/g, 'y')}\`);
      var loop: string = \`\${loop}\`;
      db.exec(\`SELECT \${loop}\`);
      const filled = /*!VIBE8715*/'SELECT "$1"'.replace('$1', name);
      db.exec(\`SELECT 1; \${filled}\`);
      db.exec(\`SELECT \${Array(3).fill('?')} \${/*!VIBE8715*/join(ids)}\`);
      db.exec(name);
      db.exec('Select');
      (db as unknown as { run(text: string): void }).run(\`hello \${name}\`);
    }`,
  'a shell command': `
    export function convert(ctx: Add, name: string, tool: string, options: SpawnOptions) {
      exec(\`convert \${/*!VIBE8715*/name}\`);
      child.execSync('convert ' + /*!VIBE8715*/name);
      exec(/*!VIBE8715*/ctx.body.url);
      spawn('convert', [/*!VIBE8715*/ctx.body.url, 'a'], { shell: true });
      spawn(\`convert \${/*!VIBE8715*/name}\`, { shell: '/bin/zsh' });
      spawn('convert', [name], { shell: false });
      spawn('convert', [name]);
      spawn(tool, [name], options);
      spawn('convert', { shell: true });
      spawn('convert', [name], { shell: true, ...options });
      execFile('convert', [ctx.body.url]);
      exec('ls -l');
      exec(tool);
      /x/.exec(\`a \${name}\`);
    }`,
  'a redirect': `
    export function redirect(ctx: Open, id: string) {
      const { to } = ctx.query;
      const next = ctx.query.to;
      const good = ctx.query.to;
      if (id === '1') return Response.redirect(/*!VIBE8715*/ctx.query.to);
      if (id === '2') return new Response(null, { status: 302, headers: { location: /*!VIBE8715*/to } });
      if (id === '3') return new Response(null, { headers: new Headers({ Location: \`https://\${/*!VIBE8715*/next}\` }) });
      if (id === '4') return Response.redirect(\`https://example.com/\${ctx.query.to}\`);
      if (id === '5') return Response.redirect('/todos/' + ctx.params.id);
      if (id === '6') return Response.redirect(/^\\/(?!\\/)/.test(good) ? good : '/');
      if (id === '7') return Response.redirect(allowed[ctx.query.to]);
      if (id === '8') return Response.redirect(ctx.query.sort);
      return { location: ctx.query.to };
    }`,
  'an address that the server asks': `
    export async function ping(ctx: Add) {
      const signal = AbortSignal.timeout(1);
      const url = new URL(ctx.body.url);
      const raw = String(ctx.body.url).trim();
      if (raw === undefined || typeof raw !== 'string') return;
      await fetch(/*!VIBE8715*/url, { signal });
      await fetch(/*!VIBE8715*/raw, { signal });
      await fetch('http://' + /*!VIBE8715*/ctx.body.url, { signal });
      await fetch(\`\${/*!VIBE8715*/ctx.body.url}/health\`, { signal });
      await fetch('https://example.com/' + ctx.body.url, { signal });
      await fetch(\`https://example.com/\${ctx.body.url}\`, { signal });
      await send(ctx.body.url);
      await fetch(ctx.headers === undefined ? 'https://a.example' : await lookup(ctx.body.url), { signal });
    }
    declare function lookup(id: string): Promise<string>;
    async function send(address: string) {
      await fetch(/*!VIBE8715*/address || 'https://example.com', { signal: AbortSignal.timeout(1) });
    }`,
  'an address that is checked first': `
    export async function ping(ctx: Add) {
      const signal = AbortSignal.timeout(1);
      const url = new URL(ctx.body.url);
      const options = { signal };
      if (url.protocol !== 'https:' || !HOSTS.includes(url.hostname)) throw new Error('no');
      await fetch(/*!VIBE8715*/url, { signal });
      await fetch(/*!VIBE8715*/url, options);
      await fetch(url, { signal, redirect: 'error' });
      await go(url, { signal });
    }
    async function go(target: URL, init: RequestInit) {
      await fetch(target, init);
      await fetch(/*!VIBE8715*/target.href, { signal: init.signal });
    }
    export async function strict(ctx: Add) {
      const { url } = ctx.body;
      assertAllowed(url);
      await fetch(url, { signal: ctx.signal, redirect: 'manual' });
    }
    declare function assertAllowed(url: string): void;`,
  'a pattern': `
    export const add = ({ body: { size } }: Add) => new RegExp(String(size));
    export const pick = (ctx: Open) => new RegExp(ctx.query.to === 'a' ? 'b' : ctx.query.to);
    function take({ to }: { to: string }) { return new RegExp(/*!VIBE8715*/to); }
    export function search(ctx: Open, words: string[]) {
      const found = ctx.query.to;
      new RegExp(/*!VIBE8715*/found, 'i');
      RegExp(\`^\${/*!VIBE8715*/ctx.query.to}\`);
      try { new RegExp(/*!VIBE8715*/ctx.query.to); } catch {}
      new RegExp(quote(ctx.query.to));
      new RegExp(quote);
      new RegExp(ctx.ip!);
      new RegExp(/*!VIBE8715*/ctx.query['to']);
      new RegExp(ctx.query.to && 'a');
      new RegExp(String(new Date));
      new RegExp(new Date(ctx.query.to) as never);
      const { query: { to: deep }, ip } = ctx;
      new RegExp(/*!VIBE8715*/deep);
      new RegExp(ip!);
      new RegExp(/*!VIBE8715*/ctx.url.searchParams.get('q')!);
      for (const word of ctx.query.to.split(' ')) new RegExp(/*!VIBE8715*/word);
      for (const word of words) new RegExp(word);
      var loop: string = loop || '';
      new RegExp(loop);
      take(ctx.query);
      new RegExp(words.join('|'));
      new RegExp(ctx.query.sort);
    }`,
};

const page: Record<string, string> = {
  'the address of the page': `
    const next = route.query.next;
    const q = computed(() => String(route.query.q ?? ''));
    const from = new URLSearchParams(location.search).get('from') ?? '/';
    function go() {
      if (typeof next === 'string') location.href = /*!VIBE8715*/next;
      window.location = /*!VIBE8715*/from as string & Location;
      location.assign(/*!VIBE8715*/from);
      location.assign(/*!VIBE8715*/from + '/a');
      location = /*!VIBE8715*/from as string & Location;
      other.value = from;
      window.open(/*!VIBE8715*/q.value);
      location.href = '/search?q=' + q.value;
      location.href = route.fullPath;
      location.replace(location.href);
      location.href = '/login';
    }`,
  'an address that is tested': `
    const next = route.query.next;
    function go() {
      if (typeof next === 'string' && next.startsWith('/')) location.href = next;
    }`,
  HTML: `
    const el = useTemplateRef<HTMLElement>('el');
    const q = computed(() => String(route.query.q ?? ''));
    function show(html: string) {
      const target = el.value!;
      target.innerHTML = \`Results for \${/*!VIBE8715*/q.value}\`;
      target.innerHTML = /*!VIBE8715*/comment.text;
      target.insertAdjacentHTML('beforeend', /*!VIBE8715*/comment.text);
      target.outerHTML = '<p>' + /*!VIBE8715*/text.value + '</p>';
      target.innerHTML = '';
      target.innerHTML = render(comment.text);
      target.innerHTML = \`<style>\${comment.text}</style>\`;
      target.innerHTML = html;
      target.innerHTML = target.innerHTML;
      target.innerHTML = trustHtml(comment.text);
      target.textContent = comment.text;
    }`,
  'a pattern': `
    const q = computed(() => route.query.q as string);
    const long = computed(() => { [1].map(() => { return 1; }); return route.query.q as string; });
    const tested = computed(() => route.query.t as string);
    const shown = computed(() => tested.value === 'a' || tested.value === '');
    const kind = ref<'a' | 'b'>('a');
    const hits = computed(() => new RegExp(/*!VIBE8715*/text.value, 'i'));
    const more = computed(() => [new RegExp(/*!VIBE8715*/q.value), new RegExp(kind.value), new RegExp(other.value), new RegExp(/*!VIBE8715*/long.value), new RegExp(/*!VIBE8715*/form.name), new RegExp(tested.value), new RegExp(form.mail), form.mail.startsWith('a') ? 1 : 2]);
    const own = computed(() => { try { return new RegExp(text.value); } catch { return undefined; } });
    const props = defineProps<{ pattern: string }>();
    const given = computed(() => new RegExp(props.pattern));`,
};

let ts: Awaited<ReturnType<typeof runCases>>;
let vibe: typeof ts;
beforeAll(async () => {
  const files = {
    'src/links.contract.ts': SHARED,
    'src/node.d.ts': `declare module 'node:child_process' {
  export interface SpawnOptions { shell?: boolean | string }
  export function exec(command: string): void;
  export function execSync(command: string): void;
  export function execFile(file: string, args: string[]): void;
  export function spawn(file: string, options?: SpawnOptions): void;
  export function spawn(file: string, args: string[], options?: SpawnOptions): void;
}`,
  };
  ts = await runCases(
    '.ts',
    server,
    files,
    (source) => `import * as child from 'node:child_process';
import { exec, execFile, spawn, type SpawnOptions } from 'node:child_process';
import type { RequestContext } from '@usevibejs/server';
import { allowed, db, HOSTS, join, quote, type Add, type Open } from './links.contract.ts';
export { allowed, child, db, exec, execFile, HOSTS, join, quote, spawn };
export type All = [Add, Open, RequestContext, SpawnOptions];
${source}
`,
  );
  vibe = await runCases(
    '.vibe',
    page,
    {},
    (source) => `<script setup lang="ts">
import { computed, ref, trustHtml, useTemplateRef } from '@usevibejs/ui';
import { useRoute } from '@usevibejs/ui/router';
const route = useRoute();
const text = ref('');
const other = ref('');
const form = ref({ name: '', mail: '' });
declare const comment: { text: string };
declare function render(markdown: string): string;
${source}
</script>

<template>
  <input v-model.trim="text" type="search">
  <input v-model="form.name"><input v-model="form.mail"><input v-model="kind">
  <select v-model="other"><option>a</option></select>
  <p ref="el">{{ other }}</p>
</template>
`,
  );
}, 60_000);

describe('VIBE8715', () => {
  it.each(Object.keys(server))('on the server: %s', (title) => {
    const { reported, marked } = ts(title);
    expect(reported.filter((r) => r.startsWith('VIBE8715'))).toEqual(marked);
  });

  it.each(Object.keys(page))('in a page: %s', (title) => {
    const { reported, marked } = vibe(title);
    expect(reported.filter((r) => r.startsWith('VIBE8715'))).toEqual(marked);
  });
});
