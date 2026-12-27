import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

const API = `
import { createClient, defineContract, get, post } from '@usevibejs/contract';
import { ref, useAsync } from '@usevibejs/ui';
import * as z from 'zod';
const todos = defineContract('/todos', {
  list: get('/', { response: z.array(z.string()) }),
  create: post('/', { invalidates: [], body: z.object({ title: z.string() }) }),
});
export const api = createClient({ todos }, { baseUrl: '/api' });
export const list = (signal?: AbortSignal) => api.todos.list(undefined, { signal });
export const problem = ref<string>();
/** Gives the whole object to its caller. */
export function useTodos() {
  return useAsync(list);
}
export async function fromServer(url: string): Promise<string[]> {
  const res = await fetch(url);
  return (await res.json()) as string[];
}
export const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
export interface Repo { all(): Promise<string[]>; some?(): Promise<string[]> }
`;
const imports = `import { computed, onMounted, reactive, ref, useAsync, watch } from '@usevibejs/ui';
import { api, fromServer, list, pause, problem, useTodos, type Repo } from './api.ts';
declare const repo: Repo;
`;

const script: Record<string, string> = {
  'only data': `() => { const { data } = /*!VIBE8702*/useAsync(list); return { data }; }`,
  'data, loading and refresh': `() => { const { data, loading, refresh } = /*!VIBE8702*/useAsync(list); onMounted(refresh); return [data, loading]; }`,
  'only data of the object': `() => { const todos = /*!VIBE8702*/useAsync(list); return computed(() => todos.data.value?.length); }`,
  'data in place': `() => /*!VIBE8702*/useAsync(list).data`,
  nothing: `() => { /*!VIBE8702*/useAsync(list); }`,
  'an error that nothing reads': `() => { const { data, error } = /*!VIBE8702*/useAsync(list); return data; }`,
  'an error that is only logged': `() => { const { data, error } = /*!VIBE8702*/useAsync(list); watch(data, () => { if (error.value) console.error(error.value.code); }); return data; }`,
  'a composable': `() => { const { data } = /*!VIBE8702*/useTodos(); return data; }`,
  'a composable of the file': `() => { const own = () => { const all = useAsync(list); return all; }; const { data } = /*!VIBE8702*/own(); return data; }`,
  'a reactive object': `() => { const todos = reactive(/*!VIBE8702*/useAsync(list)); return () => todos.data; }`,
  fetch: `() => { const { data } = /*!VIBE8702*/useAsync(async (signal) => (await fetch('/x', { signal })).json()); return data; }`,
  'an own loader': `() => { const { data } = /*!VIBE8702*/useAsync(() => fromServer('/x')); return data; }`,
  'an own loader by its name': `() => { const load = () => fromServer('/x'); const { data } = /*!VIBE8702*/useAsync(load); return data; }`,
  'a loader of another package': `() => { const { data } = /*!VIBE8702*/useAsync(() => repo.all()); const { data: b } = /*!VIBE8702*/useAsync(repo.all); const { data: c } = /*!VIBE8702*/useAsync(async () => { const all = repo.some?.(); return all ? await all : null; }); return [data, b, c]; }`,
  'a catch on the side': `() => { const { data } = /*!VIBE8702*/useAsync(() => { const all = repo.all(); all.catch(() => {}); return all; }); return data; }`,
  'a failure that is thrown': `() => { const { data } = /*!VIBE8702*/useAsync(async () => { const r = await list(); if (!r.ok) throw new Error(r.error.code); return r.data; }); return data; }`,
  'a throw in an own function': `() => { const check = (n: number) => { if (n > 1) throw new Error('x'); return n; }; const { data } = /*!VIBE8702*/useAsync(async () => { try { return check(2); } finally { check(1); } }); return data; }`,

  'the error, returned': `() => { const { data, error } = useAsync(list); return { data, error }; }`,
  'the error of the object': `() => { const todos = useAsync(list); return computed(() => todos.error.value?.code ?? todos.data.value); }`,
  'the error with another name': `() => { const { data, error: failed } = useAsync(list); watch(failed, (e) => { problem.value = e?.code; }); return data; }`,
  'the whole object': `() => { const todos = useAsync(list); return { todos }; }`,
  'the rest of the object': `() => { const { data, ...rest } = useAsync(list); return { ...rest, data }; }`,
  'the whole object of a composable': `() => useTodos()`,
  'the object as an argument': `() => { const show = (s: { error: unknown }) => { problem.value = String(s.error); }; show(useAsync(list)); structuredClone(useTodos().error); }`,
  'a function that catches': `() => { const { data } = useAsync(async () => { try { return await fromServer('/x'); } catch { return []; } }); const { data: b } = useAsync(() => fromServer('/x').catch(() => [])); return [data, b]; }`,
  'a function that reads its result': `() => { const { data } = useAsync(async () => { const r = await list(); if (!r.ok) { problem.value = r.error.code; return []; } return r.data; }); return data; }`,
  'a function that cannot fail': `() => { const { data } = useAsync(async () => 1); const { data: b } = useAsync(async () => { await pause(1); await pause(2); await Promise.all([pause(3)]); return 2; }); return [data, b]; }`,
  'a function without a type': `(load: any) => { const { data } = useAsync(load); return data; }`,
  'an object that only looks similar': `() => { const own = () => ({ data: 1, error: 2, loading: false, refresh() {} }); const { data } = own(); return data; }`,
};

const page = (setup: string, template: string) => `${setup}\n</script>\n<template>${template}`;
const vibe: Record<string, string> = {
  'only data in the template': page(
    `const { data } = /*!VIBE8702*/useAsync(list);`,
    `<p v-for="todo in data" :key="todo">{{ todo }}</p>`,
  ),
  'only data and loading of the object': page(
    `const todos = /*!VIBE8702*/useAsync(list);`,
    `<p v-if="todos.loading.value">…</p><p v-else>{{ todos.data.value }}</p>`,
  ),
  'an error that the template does not show': page(
    `const { data, error } = /*!VIBE8702*/useAsync(list);`,
    `<p>{{ data }}</p>`,
  ),
  'an error in v-if': page(
    `const { data, error } = useAsync(list);`,
    `<p v-if="error">Failed</p><p v-else>{{ data }}</p>`,
  ),
  'an error in v-show, a text, a prop and an event': page(
    `const a = useAsync(list).error; const { error: b } = useAsync(list); const { error: c } = useAsync(list); const { error: d } = useAsync(list); const show = (e: unknown) => { problem.value = String(e); };`,
    `<p v-show="a">Failed</p><p>{{ b }}</p><p :title="c?.code">x</p><button @click="show(d)">x</button>`,
  ),
  'an error of the object': page(
    `const todos = useAsync(list);`,
    `<p v-if="todos.error.value">Failed</p><p v-else>{{ todos.data.value }}</p>`,
  ),
  'the whole object for a component': page(
    `import List from './List.vibe';\nconst todos = useAsync(list);`,
    `<List :todos="todos" />`,
  ),
  'an event that ignores a result': page(
    `const { data, error, refresh } = useAsync(list);`,
    `<p v-if="error">Failed</p><button @click="refresh()">{{ data }}</button><button @click="/*!VIBE8701*/api.todos.list()">x</button>`,
  ),
};

let ts: Awaited<ReturnType<typeof runCases>>;
let sfc: typeof ts;
beforeAll(async () => {
  ts = await runCases('.ts', script, { 'src/api.ts': API }, (source) => {
    return `${imports}export const run = ${source};\n`;
  });
  const files = {
    'src/api.ts': API,
    'src/List.vibe': `<script setup lang="ts">\ndefineProps<{ todos: object }>();\n</script>\n<template><p /></template>\n`,
  };
  sfc = await runCases('.vibe', vibe, files, (source) => {
    return `<script setup lang="ts">\n${imports}${source}</template>\n`;
  });
}, 60_000);

describe('VIBE8702', () => {
  it.each(Object.keys(script))('in script: %s', (title) => {
    const { reported, marked } = ts(title);
    expect(reported.toSorted()).toEqual(marked.toSorted());
  });

  it.each(Object.keys(vibe))('in a component: %s', (title) => {
    const { reported, marked } = sfc(title);
    expect(reported).toEqual(marked);
  });

  it('names the composable that the code calls', async () => {
    const { diagnostics } = await runOn({
      'src/api.ts': API,
      'src/run.ts': `import { useTodos } from './api.ts';\nexport const useNames = () => useTodos().data;\n`,
    });
    expect(diagnostics).toMatchObject([
      { code: 'VIBE8702', loc: 'src/run.ts:2:31', message: expect.stringContaining('useTodos()') },
    ]);
  }, 60_000);
});
