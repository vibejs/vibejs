import { beforeAll, describe, expect, it } from 'vitest';
import { runCases } from '../../test/rules.ts';

const API = `
import { createClient, defineContract, del, get } from '@usevibejs/contract';
import { ref } from '@usevibejs/ui';
import * as z from 'zod';
const todos = defineContract('/todos', {
  list: get('/', { access: 'public', response: z.array(z.string()) }),
  remove: del('/:id', { access: 'public' }),
});
export const api = createClient({ todos }, { baseUrl: '/api' });
export const ids = ['a', 'b'];
export const error = ref<string>();
export const refresh = async (): Promise<void> => {};
export const remove = (id: string) => api.todos.remove({ params: { id } });
export async function removeAndShow(id: string) {
  const r = await api.todos.remove({ params: { id } });
  if (!r.ok) error.value = r.error.code;
  return r;
}
export interface Service {
  save(): ReturnType<typeof api.todos.list>;
  validate(): Promise<{ ok: true } | { ok: false; error: string }>;
}
`;

const script: Record<string, string> = {
  // A result that nothing reads.
  'a bare await': `async () => { await /*!VIBE8701*/api.todos.list(); }`,
  'no await': `() => { /*!VIBE8701*/api.todos.list(); }`,
  void: `() => { void /*!VIBE8701*/api.todos.list(); }`,
  'an ignored failure in try/catch': `async () => { try { await /*!VIBE8701*/api.todos.list(); } catch { error.value = 'x'; } }`,
  'a cast': `async () => { (await /*!VIBE8701*/api.todos.list()) as unknown; }`,
  'an unused variable': `async () => { const r = await /*!VIBE8701*/api.todos.list(); }`,
  'an unused variable, assigned later': `async () => { let r; r = await /*!VIBE8701*/api.todos.list(); }`,
  'a promise that is only awaited': `async () => { const p = /*!VIBE8701*/api.todos.list(); await p; }`,
  'a variable that is set to itself': `async () => { let p = /*!VIBE8701*/api.todos.list(); p = p.finally(() => {}); await p; }`,
  'an unused element of any number': `async () => { const [first] = await Promise.all(ids.map((id) => /*!VIBE8701*/remove(id))); }`,
  'an unused property': `async () => { const { ok } = await /*!VIBE8701*/api.todos.list(); }`,
  'a comma': `() => { /*!VIBE8701*/api.todos.list(), refresh(); }`,
  'a for header': `() => { for (/*!VIBE8701*/api.todos.list(); ; ) break; }`,
  'the branches of a condition': `(a: boolean) => { a ? /*!VIBE8701*/api.todos.list() : a && /*!VIBE8701*/remove('a'); }`,
  'a test for truthiness': `async () => {
    if (await /*!VIBE8701*/api.todos.list()) await refresh();
    const r = await /*!VIBE8701*/api.todos.list();
    if (!r) return;
    const text = (await /*!VIBE8701*/api.todos.list()) ? 'saved' : 'failed';
    (await /*!VIBE8701*/api.todos.list()) && refresh();
  }`,
  'then without a parameter': `() => { /*!VIBE8701*/api.todos.list().then(() => refresh()); }`,
  'then with a function that takes nothing': `() => /*!VIBE8701*/api.todos.list().then(refresh)`,
  'then with an unused parameter': `() => /*!VIBE8701*/api.todos.list().then((r) => refresh())`,
  'then without a callback': `() => { /*!VIBE8701*/api.todos.list().then(); }`,
  'catch and finally': `() => { /*!VIBE8701*/api.todos.list().catch(() => {}).finally(() => {}); }`,
  'then that returns the result unread': `() => { /*!VIBE8701*/api.todos.list().then((r) => r); }`,
  'Promise.all of a map': `async () => { await Promise.all(ids.map((id) => /*!VIBE8701*/api.todos.remove({ params: { id } }))); }`,
  'Promise.all of a list': `async () => { await Promise.all([/*!VIBE8701*/api.todos.list(), refresh(), ...[/*!VIBE8701*/remove('a')]]); }`,
  'Promise.allSettled': `async () => { await Promise.allSettled(ids.map((id) => /*!VIBE8701*/remove(id))); }`,
  'Promise.all of a map with a function name': `async () => { await Promise.all(ids.map(/*!VIBE8701*/remove)); }`,
  'one unread result of Promise.all': `async () => {
    const [a] = await Promise.all([api.todos.list(), /*!VIBE8701*/api.todos.list()]);
    const [, b] = await Promise.all([/*!VIBE8701*/api.todos.list(), api.todos.list()]);
    return [a.ok, b.ok];
  }`,
  'an array of calls': `async () => {
    const calls = [];
    for (const id of ids) calls.push(/*!VIBE8701*/remove(id));
    if (calls.length) await Promise.all(calls);
  }`,
  'a loop over promises': `async () => { for (const call of ids.map((id) => /*!VIBE8701*/remove(id))) await call; }`,
  'an unread result of for await': `async () => { for await (const r of [/*!VIBE8701*/api.todos.list()]); }`,
  'callbacks whose return value is ignored': `() => {
    ids.forEach((id) => /*!VIBE8701*/remove(id));
    ids.forEach(/*!VIBE8701*/remove);
    setTimeout(() => /*!VIBE8701*/remove('a'), 100);
    onMounted(() => /*!VIBE8701*/api.todos.list());
    onMounted(async () => { return /*!VIBE8701*/api.todos.list(); });
    watch(error, () => /*!VIBE8701*/api.todos.list());
    document.addEventListener('click', () => /*!VIBE8701*/api.todos.list());
    const handlers: { click: () => void } = { click: () => /*!VIBE8701*/api.todos.list() };
    return handlers;
  }`,
  'a function that returns the result unread': `async () => { await /*!VIBE8701*/remove('a'); }`,
  'a function that returns it through a variable': `() => {
    async function first() { const r = await api.todos.list(); return r; }
    const second = () => first();
    /*!VIBE8701*/second();
  }`,
  'an own wrapper that does not read it': `async () => {
    async function busy<T>(run: () => Promise<T>): Promise<T> { try { return await run(); } finally { await refresh(); } }
    await busy(() => /*!VIBE8701*/api.todos.list());
    const drop = (p: Promise<unknown>) => { p.finally(() => {}); };
    drop(/*!VIBE8701*/api.todos.list());
    const none = () => {};
    (none as (p: unknown) => void)(1);
  }`,
  'a function type of the project': `(s: Service, save: Service['save']) => { /*!VIBE8701*/s.save(); /*!VIBE8701*/save(); }`,

  // A result that something reads or can read.
  'a checked result': `async () => { const r = await api.todos.list(); error.value = r.ok ? undefined : r.error.code; }`,
  'a result checked in place': `async () => { if (!(await api.todos.list()).ok) error.value = 'x'; }`,
  'a destructured result': `async () => { const { ok } = await api.todos.list(); return ok; }`,
  'an assignment in a condition': `async () => { let r; if (!(r = await api.todos.list()).ok) return; }`,
  'an assignment to a property': `async (o: { r: unknown }) => { o.r = await api.todos.list(); }`,
  'a returned result': `async () => { return await api.todos.list(); }`,
  'a result in an object or as an argument': `async () => { console.log(await api.todos.list()); return { r: await api.todos.list() }; }`,
  'a comparison': `async () => 'error' in (await api.todos.list()) || (await api.todos.list()) === null`,
  'a call without a known signature': `async (f: any) => { f(await api.todos.list()); api.todos.list().then(f); }`,
  'a shorthand property': `async () => { const r = await api.todos.list(); return { r }; }`,
  'a fallback': `async (p?: Promise<string>) => (await (p ?? api.todos.list())) || api.todos.list()`,
  'then with a parameter': `() => { api.todos.list().then((r) => { error.value = r.ok ? undefined : 'x'; }); api.todos.list().then(console.log); api.todos.list().then(structuredClone); }`,
  'then that checks and returns': `() => { api.todos.list().then((r) => { if (!r.ok) error.value = 'x'; return r; }); }`,
  'then with a function of the project': `() => { const show = (r: { ok: boolean }) => { if (!r.ok) error.value = 'x'; }; api.todos.list().then(show); }`,
  'all results of Promise.all': `async () => {
    const results = await Promise.all(ids.map((id) => remove(id)));
    if (results.some((r) => !r.ok)) error.value = 'x';
    const [first, ...rest] = await Promise.all([api.todos.list(), remove('a'), remove('b')]);
    return [first.ok, rest.length, rest[0].ok];
  }`,
  'a check inside the map': `async () => { await Promise.all(ids.map(async (id) => { const r = await remove(id); if (!r.ok) error.value = id; return r; })); }`,
  'a loop over results': `async () => { for (const r of await Promise.all([remove('a')])) if (!r.ok) error.value = 'x'; let r; for (r of [await remove('a')]) if (!r.ok) return; }`,
  'an array of results': `async () => { const all = []; for (const id of ids) all.push(await remove(id)); return all.every((r) => r.ok); }`,
  'a function that checks and returns it': `async () => { await removeAndShow('a'); ids.forEach(removeAndShow); }`,
  'an own wrapper that checks it': `async () => {
    async function toast(call: ReturnType<typeof api.todos.list>) { const r = await call; if (!r.ok) error.value = 'x'; return r; }
    await toast(api.todos.list());
    const log = (n: number, ...all: unknown[]) => { console.log(n, all); };
    log(1, await api.todos.list());
  }`,
  useAsync: `() => useAsync((signal) => api.todos.list(undefined, { signal }))`,
  'a recursive function': `() => { const again = (): ReturnType<typeof remove> => again(); again(); let r: unknown; r = [r]; }`,
  'other promises and values': `async () => { await refresh(); await fetch('/x'); ids.reverse(); ids.map(String); const save = refresh; save(); }`,
  'a result of something else than the client': `async (s: Service) => { await s.validate(); }`,
  'an API function passed on': `() => { const handlers = { remove, list: api.todos.list }; return handlers; }`,
};
script['an exported result'] = `null;
export const loaded = await api.todos.list()`;

const template: Record<string, string> = {
  'an event expression': `<button @click="/*!VIBE8701*/api.todos.list()">x</button>`,
  'statements of an event': `<button @click="open = true; /*!VIBE8701*/remove('a')">x</button>`,
  'an arrow function': `<button @click="() => /*!VIBE8701*/remove('a')">x</button>`,
  'a function name': `<button @click="/*!VIBE8701*/reload">x</button>`,
  'an event of an own function that ignores it': `<button @click="ignore">x</button>`,
  'an event that checks the result': `<button @click="removeAndShow('a')" @blur="async () => { const r = await remove('a'); open = r.ok; }">x</button>`,
  'a shown value': `<p>{{ api.todos.list() }}</p>`,
};

const imports = `import { onMounted, ref, useAsync, watch } from '@usevibejs/ui';
import { api, error, ids, refresh, remove, removeAndShow, type Service } from './api.ts';
`;

let ts: Awaited<ReturnType<typeof runCases>>;
let vibe: typeof ts;
beforeAll(async () => {
  const files = { 'src/api.ts': API };
  ts = await runCases(
    '.ts',
    script,
    files,
    (source) => `${imports}export const run = ${source};\n`,
  );
  vibe = await runCases('.vibe', template, files, (source) =>
    [
      `<script setup lang="ts">\n${imports}const open = ref(false);`,
      `const reload = () => api.todos.list();\nasync function ignore() { await refresh(); }`,
      `</script>\n\n<template>\n  ${source}\n</template>\n`,
    ].join('\n'),
  );
}, 60_000);

describe('VIBE8701 in script', () => {
  it.each(Object.keys(script))('%s', (title) => {
    const { reported, marked } = ts(title);
    expect(reported.toSorted()).toEqual(marked.toSorted());
  });
});

describe('VIBE8701 in a template', () => {
  it.each(Object.keys(template))('%s', (title) => {
    const { reported, marked } = vibe(title);
    expect(reported).toEqual(marked);
  });
});
