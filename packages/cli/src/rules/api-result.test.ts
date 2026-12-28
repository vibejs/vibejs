import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

const API = `
import { createClient, defineContract, del, get } from '@usevibejs/contract';
import { reactive, ref } from '@usevibejs/ui';
import * as z from 'zod';
const todos = defineContract('/todos', {
  list: get('/', { access: 'public', response: z.array(z.string()) }),
  remove: del('/:id', { access: 'public', invalidates: [] }),
});
export const api = createClient({ todos }, { baseUrl: '/api' });
export const ids = ['a', 'b'];
export const error = ref<string>();
export const list = reactive<string[]>([]);
export const state: { open?: boolean; count: number } = reactive({ open: true, count: 0 });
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
  'unused parts': `async () => { const { ok, response } = await /*!VIBE8701*/api.todos.list(); }`,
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
  'an assignment in a condition that acts': `async () => { let r; if (!(r = await api.todos.list()).ok) error.value = 'x'; }`,
  'an assignment to a property': `async (o: { r: unknown }) => { o.r = await api.todos.list(); }`,
  'a returned result': `async () => { return await api.todos.list(); }`,
  'a result in an object or as an argument': `async () => { alert(await api.todos.list()); return { r: await api.todos.list() }; }`,
  'a comparison': `async () => 'error' in (await api.todos.list()) || (await api.todos.list()) === null`,
  'a call without a known signature': `async (f: any) => { f(await api.todos.list()); api.todos.list().then(f); }`,
  'a shorthand property': `async () => { const r = await api.todos.list(); return { r }; }`,
  'a fallback': `async (p?: Promise<string>) => (await (p ?? api.todos.list())) || api.todos.list()`,
  'then with a parameter': `() => { api.todos.list().then((r) => { error.value = r.ok ? undefined : 'x'; }); api.todos.list().then(structuredClone); }`,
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
    const log = (n: number, ...all: unknown[]) => { structuredClone([n, all]); };
    log(1, await api.todos.list());
  }`,
  useAsync: `() => useAsync((signal) => api.todos.list(undefined, { signal }))`,
  'a recursive function': `() => { const again = (): ReturnType<typeof remove> => again(); again(); let r: unknown; r = [r]; }`,
  'other promises and values': `async () => { await refresh(); await fetch('/x'); ids.reverse(); ids.map(String); const save = refresh; save(); }`,
  'a result of something else than the client': `async (s: Service) => { await s.validate(); }`,
  'an API function passed on': `() => { const handlers = { remove, list: api.todos.list }; return handlers; }`,
};

/** The failure is known but reaches nobody: `r` is the result of the call. */
const failure: Record<string, string> = {
  'no else': `async () => { const r = await /*!VIBE8709*/api.todos.list(); if (r.ok) list.push(...r.data); }`,
  'no else, in place': `async () => { if ((await /*!VIBE8709*/remove('a')).ok) await refresh(); }`,
  'no else, code for both outcomes after it': `async () => { const r = await /*!VIBE8709*/api.todos.list(); if (r.ok) { list.push(...r.data); } await refresh(); }`,
  'an assignment in a condition': `async () => { let r; if (!(r = await /*!VIBE8709*/api.todos.list()).ok) return; list.push(...r.data); }`,
  'an empty else': `async () => { const r = await /*!VIBE8709*/api.todos.list(); if (r.ok) list.push(...r.data); else {} }`,
  'an empty branch': `async () => { const r = await /*!VIBE8709*/api.todos.list(); if (!r.ok) {} else list.push(...r.data); }`,
  'an early return': `async () => { const r = await /*!VIBE8709*/api.todos.list(); if (!r.ok) return; list.push(...r.data); }`,
  'an early return after the success': `async () => { const r = await /*!VIBE8709*/api.todos.list(); if (r.ok) { list.push(...r.data); return; } }`,
  'an early return of what a void function gives': `async () => { const r = await /*!VIBE8709*/remove('a'); if (r.ok) return refresh(); }`,
  'an early return in a switch': `async (kind: string) => { switch (kind) { case 'a': const r = await /*!VIBE8709*/remove('a'); if (!r.ok) return; list.push('a'); break; default: const s = await /*!VIBE8709*/remove('b'); if (!s.ok) return; } }`,
  'a log': `async () => { const r = await /*!VIBE8709*/api.todos.list(); if (r.ok) list.push(...r.data); else console.error('failed', r.error.code); }`,
  'a log and a return': `async () => { const r = await /*!VIBE8709*/api.todos.list(); if (!r.ok) { console.error(r.error); return; } list.push(...r.data); }`,
  'only a log': `async () => { console.log(await /*!VIBE8709*/api.todos.list()); /*!VIBE8709*/api.todos.list().then((r) => console.log(r)); }`,
  'a log through a variable': `async () => { const r = await /*!VIBE8709*/api.todos.list(); if (!r.ok) { const code = r.error.code; console.warn(code); return; } list.push(...r.data); }`,
  'a log for one code': `async () => { const r = await /*!VIBE8709*/api.todos.list(); if (!r.ok) { if (r.error.code === 'NETWORK_ERROR') console.warn('offline'); return; } list.push(...r.data); }`,
  'a throw that the catch logs': `async () => { try { const r = await /*!VIBE8709*/api.todos.list(); if (!r.ok) throw new Error(r.error.code); list.push(...r.data); } catch (e) { console.error(e); } }`,
  'a throw into an empty catch': `async () => { try { const r = await /*!VIBE8709*/api.todos.list(); if (!r.ok) { throw new Error('failed'); } } catch {} }`,
  destructured: `async () => { const { ok, data } = await /*!VIBE8709*/api.todos.list(); if (ok) list.push(...data); }`,
  'destructured with other names': `async () => { const { ok: saved, error: e } = await /*!VIBE8709*/api.todos.list(); if (!saved) console.error(e.code); }`,
  'ok in a variable': `async () => { const r = await /*!VIBE8709*/api.todos.list(); const failed = !r.ok; if (failed) return; list.push(...r.data); }`,
  '&& instead of if': `async () => { const r = await /*!VIBE8709*/api.todos.list(); r.ok && list.push(...r.data); }`,
  '|| instead of if': `async () => { const r = await /*!VIBE8709*/api.todos.list(); !r.ok || list.push(...r.data); }`,
  '?: instead of if': `async () => { const r = await /*!VIBE8709*/api.todos.list(); r.ok ? list.push(...r.data) : undefined; (!r.ok ? null : list.push(...r.data)); list.length ? r.ok && refresh() : undefined; }`,
  'one of several conditions': `async (open: boolean) => { const r = await /*!VIBE8709*/api.todos.list(); if (open && (r.ok && r.data.length)) list.push(...r.data); }`,
  'a comparison with true or false': `async () => {
    const a = await /*!VIBE8709*/api.todos.list(); if (a.ok === true) list.push(...a.data);
    const b = await /*!VIBE8709*/api.todos.list(); if (b.ok === false) return; list.push(...b.data);
    const c = await /*!VIBE8709*/api.todos.list(); if (true !== c.ok) return; list.push(...c.data);
    const d = await /*!VIBE8709*/api.todos.list(); if (d.ok !== false) list.push(...d.data);
  }`,
  'a then callback': `() => { /*!VIBE8709*/api.todos.list().then((r) => { if (r.ok) list.push(...r.data); }); }`,
  'a then callback with an expression': `() => { void /*!VIBE8709*/api.todos.list().then((r) => r.ok && list.push(...r.data)).catch(() => {}); }`,
  'a then callback with a pattern': `() => { /*!VIBE8709*/api.todos.list().then(({ ok, data }) => { if (ok) list.push(...data); }); }`,
  'a callback whose return value is ignored': `() => { /*!VIBE8718*/ids.forEach(async (id) => (await /*!VIBE8709*/remove(id)).ok && refresh()); }`,
  'a loop': `async () => { for (const id of ids) { const r = await /*!VIBE8709*/remove(id); if (!r.ok) continue; await refresh(); } }`,
  'a loop over results': `async () => { for (const r of await Promise.all(ids.map((id) => /*!VIBE8709*/remove(id)))) if (r.ok) await refresh(); }`,
  'forEach over results': `async () => { const all = await Promise.all(ids.map((id) => /*!VIBE8709*/remove(id))); all.forEach((r) => { if (r.ok) list.push('x'); }); }`,
  'an own function that handles only the success': `async () => { const add = (r: { ok: boolean }) => { if (r.ok) list.push('x'); }; add(await /*!VIBE8709*/remove('a')); }`,
  'a function that returns the result': `async () => { const r = await /*!VIBE8709*/remove('a'); if (r.ok) await refresh(); }`,
  'a write to the state on success': `async () => { const r = await /*!VIBE8709*/api.todos.list(); if (r.ok) { error.value = undefined; state.open = false; state.count++; } }`,

  // The failure reaches something.
  'an else': `async () => { const r = await api.todos.list(); if (r.ok) list.push(...r.data); else error.value = 'x'; }`,
  'an else if': `async () => { const r = await api.todos.list(); if (r.ok) list.push(...r.data); else if (r.error.code === 'NETWORK_ERROR') error.value = 'x'; }`,
  'an early return that did something': `async () => { const r = await api.todos.list(); if (!r.ok) { console.error(r.error); error.value = 'x'; return; } list.push(...r.data); }`,
  'code after an early return': `async () => { const r = await api.todos.list(); if (r.ok) { list.push(...r.data); return; } error.value = 'x'; }`,
  'code after a nested early return': `async () => { const r = await api.todos.list(); { if (r.ok) { list.push(...r.data); return; } } state.count--; }`,
  'a yield or a promise': `async function* (undo: Promise<void>) { const r = await api.todos.list(); if (!r.ok) yield 'x'; const s = await api.todos.list(); if (!s.ok) await undo; }`,
  'an undo': `async () => { const last = list.pop(); const r = await api.todos.list(); if (!r.ok) delete state.open; if (last) return; }`,
  'the error, read apart from the check': `async () => { const r = await api.todos.list(); if (r.ok) list.push(...r.data); if (!r.ok) error.value = r.error.code; }`,
  'the error through a variable': `async () => { const r = await api.todos.list(); if (r.ok) return; const e = r.error; const { code } = e; const shown = String(e.code); error.value = code + shown; }`,
  'the error, destructured': `async () => { const { error: e, response } = await api.todos.list(); return [e, response]; }`,
  'the error in a call and in a callback': `async () => { const all = [await api.todos.list()]; const r = await api.todos.list(); if (!r.ok) { const shown = String(r.error.code); } return all.map((x) => (x.ok ? '' : x.error.code)); }`,
  'a value': `async () => { const r = await api.todos.list(); error.value = r.ok ? undefined : 'x'; const s = await remove('a'); state.open = !s.ok; }`,
  'a value on the failure only': `async () => { const r = await api.todos.list(); r.ok || (error.value = 'x'); const s = await api.todos.list(); !s.ok && alert('x'); const t = await api.todos.list(); t.ok ? undefined : alert('x'); }`,
  'a returned status': `async () => { const r = await remove('a'); return r.ok; }`,
  'a returned code': `() => api.todos.list().then((r) => (r.ok ? '' : r.error.code))`,
  'the response': `async () => { const r = await api.todos.list(); if (r.ok) list.push(...r.data); state.open = r.response?.status === 200; }`,
  'an early return of a function with a value': `async () => { const r = await api.todos.list(); if (!r.ok) return; return r.data; }`,
  'the value of a function on success': `async () => { const r = await api.todos.list(); if (r.ok) return r.data; }`,
  'a throw': `async () => { const r = await api.todos.list(); if (!r.ok) throw new Error('x'); try { const s = await api.todos.list(); if (!s.ok) throw new Error(s.error.code); } catch (e) { error.value = String(e); } try { const t = await api.todos.list(); if (!t.ok) throw new Error('x'); } finally { await refresh(); } }`,
  'a throw that the catch throws again': `async () => { try { const r = await api.todos.list(); if (!r.ok) throw new Error('x'); } catch (e) { console.error(e); throw e; } }`,
  'a success that a variable notes': `async () => {
    let done = 0; let saved = false; const names: string[] = []; const seen = new Set(); const all = { ok: true, count: 0, by: [false] };
    for (const id of ids) {
      const a = await remove(id); if (a.ok) done++;
      const b = await remove(id); if (b.ok) saved = true;
      const c = await remove(id); if (c.ok) names.push(id);
      const d = await remove(id); if (!d.ok) continue;
      seen.add(id);
      const e = await remove(id); if (e.ok) all.ok = true;
      const f = await remove(id); if (f.ok) all.count++;
      const g = await remove(id); if (g.ok) all.by[0] = true;
    }
    error.value = [all.ok, done, saved, names.length, seen.size].join();
  }`,
  'another try': `async () => { for (;;) { const r = await remove('a'); if (r.ok) break; } while (!(await remove('b')).ok) await refresh(); }`,
  'other conditions': `async (o: { a?: string }) => { const r = await api.todos.list(); if (r.ok.toString() === o.a) return; const s = await api.todos.list(); if (s.ok === Boolean(o.a)) return; const t = await api.todos.list(); if (t.ok == true) return; }`,
};
Object.assign(script, failure);

script['an exported result'] = `null;
export const loaded = await api.todos.list()`;
script['the top level of a module'] = `null;
for (const id of ids) { const r = await /*!VIBE8709*/remove(id); if (!r.ok) continue; list.push(id); }`;

const template: Record<string, string> = {
  'an event expression': `<button @click="/*!VIBE8701*/api.todos.list()">x</button>`,
  'statements of an event': `<button @click="open = true; /*!VIBE8701*/remove('a')">x</button>`,
  'an arrow function': `<button @click="() => /*!VIBE8701*/remove('a')">x</button>`,
  'a function name': `<button @click="/*!VIBE8701*/reload">x</button>`,
  'an event of an own function that ignores it': `<button @click="ignore">x</button>`,
  'an event that checks the result': `<button @click="removeAndShow('a')" @blur="async () => { const r = await remove('a'); open = r.ok; }">x</button>`,
  'an event that handles only the success': `<button @click="async () => { const r = await /*!VIBE8709*/remove('a'); if (r.ok) open = false; }">x</button>`,
  'an event that handles both': `<button @click="async () => { if ((await remove('a')).ok) open = false; else error = 'x'; }">x</button>`,
  'a shown value': `<p>{{ api.todos.list() }}</p>`,
};

const imports = `import { onMounted, ref, useAsync, watch } from '@usevibejs/ui';
import { api, error, ids, list, refresh, remove, removeAndShow, state, type Service } from './api.ts';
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

describe('API results in script', () => {
  it.each(Object.keys(script))('%s', (title) => {
    const { reported, marked } = ts(title);
    expect(reported.toSorted()).toEqual(marked.toSorted());
  });
});

describe('API results in a template', () => {
  it.each(Object.keys(template))('%s', (title) => {
    const { reported, marked } = vibe(title);
    expect(reported).toEqual(marked);
  });
});

describe('VIBE8709 on a server', () => {
  it('accepts a log, which is read there', async () => {
    const code = `import { api } from '../src/api.ts';
export async function run() {
  const r = await api.todos.list();
  if (!r.ok) console.error(r.error);
  console.log(await api.todos.remove({ params: { id: 'a' } }));
}
`;
    const { diagnostics } = await runOn({
      'src/api.ts': API,
      'src/run.ts': code,
      'tsconfig.json': `{ "files": [], "references": [{ "path": "src" }, { "path": "server" }] }`,
      'src/tsconfig.json': `{ "extends": "../tsconfig.options.json" }`,
      'server/tsconfig.json': `{ "extends": "../tsconfig.options.json", "compilerOptions": { "lib": ["es2024"] } }`,
      'server/console.d.ts': `declare const console: Record<'log' | 'error', (value: unknown) => void>;`,
      'server/run.ts': code,
    });
    expect(diagnostics.map((d) => [d.code, d.loc])).toEqual([
      ['VIBE8709', 'src/run.ts:3:19'],
      ['VIBE8709', 'src/run.ts:5:21'],
    ]);
  }, 60_000);
});
