import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

/** One module each, which `entry-server.ts` imports. */
const cases: Record<string, string> = {
  'a ref that a function writes': `const /*!VIBE8710*/user = ref<User>(); export async function load() { user.value = await fetchUser(); }`,
  'other reactive state': `const /*!VIBE8710*/a = shallowRef(1); const /*!VIBE8710*/b = reactive({ user: '' }); const /*!VIBE8710*/c = shallowReactive<string[]>([]); export function set(name: string) { a.value++; b.user = name; c.push(name); }`,
  'a part of a ref': `const /*!VIBE8710*/cart = ref<{ items: User[] }>({ items: [] }); const /*!VIBE8710*/form = reactive({ name: '' }); export const add = (user: User) => { (cart.value!.items).push(user); Object.assign(form, user); };`,
  'a let': `let /*!VIBE8710*/current: User | undefined; export async function load() { current = await fetchUser(); }`,
  'a let that keeps what it is given': `let /*!VIBE8710*/current: User | undefined; export function login(user: User) { current = user; return current; }`,
  'a map, a set, an array and an object': `const /*!VIBE8710*/m = new Map<string, User>(); const /*!VIBE8710*/s = new Set<string>(); const /*!VIBE8710*/l: User[] = []; const /*!VIBE8710*/o: Record<string, User> = {}; const /*!VIBE8710*/p = { user: '' }; export function add(u: User) { m.set(u.name, u); s.add(u.name); l.push(u); o[u.name] = u; p.user = u.name; }`,
  'a long change': `const /*!VIBE8710*/long = ref(''); export function set(user: User) { long.value = [user.name, user.name, user.name, user.name].join(', '); }`,
  'a value inside a map': `const /*!VIBE8710*/m = new Map<string, User[]>(); export function add(u: User) { m.get('a')!.push(u); }`,
  'a cache of loaded data': `const /*!VIBE8710*/cache = new Map<string, User>(); export async function load(id: string) { const hit = cache.get(id); if (hit) return hit; const user = await fetchUser(); cache.set(id, user); return user; }`,
  'state in the result of a function': `function createCart() { const items = ref<string[]>([]); const add = (id: string) => { items.value.push(id); }; return { items, add }; } export const /*!VIBE8710*/cart = createCart();`,
  'state in the result of an arrow function': `const useSession = () => { let name = ''; return { login(to: string) { name = to; }, get: () => name }; }; export const /*!VIBE8710*/{ login, get } = useSession();`,
  'a write in another callback': `const /*!VIBE8710*/user = ref(''); export function later(name: string) { if (user.value === name) return; queueMicrotask(() => { user.value = name; }); }`,
  'state in a class': `class Store { items: string[] = []; #name?: string; constructor() { this.items.push('first'); } add(id: string) { this.items.push(id); } rename(to: string) { this.#name = to; return this.#name; } } export const /*!VIBE8710*/store = new Store();`,
  'things of one page': `export const /*!VIBE8710*/router = createRouter({ history: createWebHistory(), routes: [] }); export const used = { router }; export const /*!VIBE8710*/head = createHead();`,
  'a writer that a component calls': `const /*!VIBE8710*/user = ref(''); export function writtenBySetup(to: string) { user.value = to; }`,
  'a writer that a component takes from a composable': `const /*!VIBE8710*/open = ref(''); export function useOpen() { return { open, toggle: () => { open.value = 'a'; } }; }`,
  'state that a component writes': `export const /*!VIBE8710*/writtenInSetup = ref('');`,

  'state that nobody writes': `export const user = ref(''); export const names = { a: 'b' }; export const list = ['a']; export let last = 'a'; const size = new Map([['a', 1]]); export const get = () => [user.value.trim(), names.a, list.at(0), last, size.get('a'), size.size]; user.value; export const shown = () => String(user);`,
  'what the module fills itself': `const m = new Map<string, string>(); const user = ref(''); for (const a of ['a']) m.set(a, a); ['b'].forEach((b) => { m.set(b, b); }); function fill() { user.value = 'a'; fill(); } fill(); export { m, user }; export const { x } = { x: 1 }; function never() { user.value = 'b'; }`,
  'what the module fills with a function': `const make = () => { const items = ref<string[]>([]); items.value.push('a'); return items; }; export const made = make(); export const plain = (() => 1)(); const one = (n: number) => n; export const two = one(2); class Empty { size = 1; get() { return this.size; } } export const empty = new Empty();`,
  'a write that runs in the browser': `const width = ref(0); const user = ref(''); const seen: string[] = []; export function useWidth() { onMounted(() => { width.value = innerWidth; }); onMounted(read); window.addEventListener('resize', () => { width.value = innerWidth; }); if (typeof window !== 'undefined') user.value = 'a'; return width; } function read() { seen.push('a'); }`,
  'a write in a listener': `export const writtenInListener = ref(''); const isOpen = ref(false); export function toggleInListener() { isOpen.value = !isOpen.value; }`,
  'a writer that is handed on': `const /*!VIBE8710*/user = ref(''); function login(name: string) { user.value = name; } export const actions = { login };`,
  'a counter': `let id = 0; export const next = () => id++; let step = 0; export const more = () => { step += 2; }; let free: string | undefined; export const clear = () => { free = undefined; return free; };`,
  'kept results': `const texts = new Map<string, string>(); export function upper(a: string): string { const hit = texts.get(a); if (hit) return hit; const b = a.toUpperCase(); texts.set(a, b); return b; } let names: string[] | undefined; export const all = () => (names ??= ['a', 'b']); const formats = new Map<string, Intl.NumberFormat>(); export function format(l: string): void { formats.set(l, new Intl.NumberFormat(l)); } let api: { load(): void } | undefined; export function start(): void { api = { load() {} }; }`,
  'values of other kinds': `export const n = 1; export const t = String(1); export const w = new WeakMap<object, string>(); export function keep(o: object) { w.set(o, 'a'); void t.at(1); new Map().set('a', 1); } export const doubled = computed(() => n * 2);`,
};

/** The file of the case that has `name`. */
const fileOf = (name: string) =>
  `./case${Object.values(cases).findIndex((source) => source.includes(name))}.ts`;

const files = {
  'src/api.ts': `export interface User { name: string }\nexport declare function fetchUser(): Promise<User>;\n`,
  'src/Page.vibe': `<script setup lang="ts">
import { ref } from '@usevibejs/ui';
import * as all from '${fileOf('writtenBySetup')}';
import { writtenBySetup } from '${fileOf('writtenBySetup')}';
import { writtenInSetup } from '${fileOf('writtenInSetup')}';
import { writtenInListener, toggleInListener as toggle } from '${fileOf('writtenInListener')}';
import type { User } from './api.ts';

const user: User = { name: 'a' };
const own = ref(0);
own.value = 1;
writtenBySetup(user.name);
writtenInSetup.value = user.name;
const open = () => toggle();
</script>

<template>
  <button @click="writtenInListener = 'a'" @focus="toggle" @blur="toggle()" @keydown="open">{{ all }}{{ own }}</button>
  <input v-model="writtenInListener" />
</template>
`,
  'src/entry-server.ts': `import type { User } from './api.ts';
import './unknown-package';
export type { User };
export const page = () => import('./Page.vibe');
export const other = (name: string) => import(name);
${Object.keys(cases)
  .map((_, i) => `import './case${i}.ts';`)
  .join('\n')}
`,
};
const IMPORTS = `import { computed, createHead, onMounted, reactive, ref, shallowReactive, shallowRef } from '@usevibejs/ui';
import { createRouter, createWebHistory } from '@usevibejs/ui/router';
import { fetchUser, type User } from './api.ts';
`;

let result: Awaited<ReturnType<typeof runCases>>;
beforeAll(async () => {
  result = await runCases('.ts', cases, files, (source) => `${IMPORTS}${source}\n`);
}, 60_000);

describe('a module', () => {
  it.each(Object.keys(cases))('%s', (title) => {
    const { reported, marked } = result(title);
    expect(reported).toEqual(marked);
  });
});

const store = `import { ref } from '@usevibejs/ui';
export const user = ref('');
export const login = (name: string) => {
  user.value = name;
};
`;
const main = `import { login } from './store.ts';\nexport const start = () => login('a');\n`;

it('names the change', async () => {
  const { diagnostics } = await runOn({ 'src/store.ts': store, 'src/entry-server.ts': main });
  expect(diagnostics).toMatchObject([
    {
      code: 'VIBE8710',
      loc: 'src/store.ts:2:14',
      message:
        'The server creates `user` once for all visitors, and `user.value = name` in src/store.ts:4 changes it, so one visitor can see the data of another.',
    },
  ]);
}, 60_000);

it('reports nothing without server rendering, and in files that the server does not load', async () => {
  expect((await runOn({ 'src/store.ts': store, 'src/main.ts': main })).diagnostics).toEqual([]);
  const app = await runOn({
    'src/store.ts': store,
    'src/main.ts': main,
    'src/entry-server.ts': `import type { user } from './store.ts';\nexport type A = typeof user;\n`,
  });
  expect(app.diagnostics).toEqual([]);
}, 60_000);
