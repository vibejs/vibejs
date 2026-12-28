import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

/** A component: its script, and its template after `---`. */
const component: Record<string, string> = {
  'a param of the route': `const id = /*!VIBE8704*/route.params.id; --- {{ id }}`,
  'a destructured param': `const { id } = /*!VIBE8704*/route.params; --- {{ id }}`,
  'a nested pattern': `const { params: { id } } = /*!VIBE8704*/route; --- {{ id }}`,
  'the params as an object': `const params = /*!VIBE8704*/route.params; --- {{ params.id }}`,
  'a prop': `const name = /*!VIBE8704*/props.user.name; --- {{ name }}`,
  'a destructured prop object': `const { name, id: key } = /*!VIBE8704*/props.user; --- {{ name }} {{ key }}`,
  'a pattern on the props': `const { title } = /*!VIBE8704*/props; --- {{ title }}`,
  'an item of a list': `const [head] = /*!VIBE8704*/props.items; const one = /*!VIBE8704*/props.items[0]; --- {{ head }} {{ one }}`,
  'a list': `const items = /*!VIBE8704*/props.items; --- <i v-for="item in items" :key="item">{{ item }}</i>`,
  'a ref': `const count = ref(0); const n = /*!VIBE8704*/count.value; function add() { count.value++; } --- <b @click="add">{{ n }}</b>`,
  'a nested value that changes': `const user = ref({ name: '', tags: ['a'] }); const name = /*!VIBE8704*/user.value.name; const n = /*!VIBE8704*/user.value.tags.length; function set() { user.value.name = 'b'; user.value.tags.push('b'); } --- <b @click="set">{{ name }} {{ n }}</b>`,
  'a ref that something else gets': `const n = ref(0); const value = /*!VIBE8704*/n.value; load(n); --- {{ value }}`,
  'a ref that the template writes': `const text = ref(''); const upper = /*!VIBE8704*/text.value.toUpperCase(); --- <input v-model="text" />{{ upper }}`,
  'a computed': `const n = computed(() => props.items.length); const label = \`\${/*!VIBE8704*/n.value} items\`; --- {{ label }}`,
  'a model': `const model = defineModel<string>(); const shown = /*!VIBE8704*/model.value ?? 'none'; --- {{ shown }}`,
  'the data of a request': `const { data, error } = useAsync(() => load(props.title)); const user = /*!VIBE8704*/data.value; --- {{ user?.name }} {{ error }}`,
  'a reactive object': `const state = reactive({ count: 0 }); const count = /*!VIBE8704*/state.count; const all = { .../*!VIBE8704*/state }; const { count: again } = /*!VIBE8704*/state; const doubled = twice(/*!VIBE8704*/state.count); --- <b @click="state.count++">{{ count }} {{ again }} {{ all.count }} {{ doubled }}</b>`,
  'a value made from it': `const isEdit = /*!VIBE8704*/props.title === 'edit'; const firstText = isEdit ? 'Edit' : 'New'; const label = (firstText + '!').trim(); --- {{ label }}`,
  'a value made by a function': `const day = format(/*!VIBE8704*/props.title); const time = new Date(/*!VIBE8704*/props.title).toLocaleDateString(); --- {{ day }} {{ time }}`,
  'a list made from it': `const long = /*!VIBE8704*/props.items.filter((item) => item.length > 3); --- {{ long.length }}`,
  'an object made from it': `const link = { name: 'todo', id: /*!VIBE8704*/props.title }; const all = { .../*!VIBE8704*/props.user, save: () => load('a') }; --- {{ link.id }} {{ all.name }}`,
  'a later function': `const id = /*!VIBE8704*/route.params.id; function save() { load(id); } --- <b @click="save">x</b>`,
  'a later arrow function': `const id = /*!VIBE8704*/route.params.id; const actions = { save: () => load(id), drop() { load(id); } }; --- <b @click="actions.save">x</b>`,
  'an event in the template': `const id = /*!VIBE8704*/route.params.id; --- <b @click="load(id)">x</b>`,
  'a request': `const id = /*!VIBE8704*/route.params.id; const { data, error } = useAsync(() => load(id)); --- {{ data?.name }} {{ error }}`,
  'a computed and a watch': `const id = /*!VIBE8704*/route.params.id; const title = computed(() => id + '!'); const n = /*!VIBE8704*/props.title; watch(() => props.items, () => load(n)); --- {{ title }}`,
  'an option that takes a ref': `useQuery({ key: ['user', /*!VIBE8704*/route.params.id] }); const id = /*!VIBE8704*/props.title; useQuery({ key: ['user', id] }); useUser(/*!VIBE8704*/props.title); useHead({ title: /*!VIBE8704*/props.title }); --- x`,
  provide: `provide('title', /*!VIBE8704*/props.title); provide('live', computed(() => props.title)); --- x`,
  'a let that nothing changes': `let id = /*!VIBE8704*/route.params.id; --- {{ id }}`,
  'an alias': `const r = route; const id = /*!VIBE8704*/r.params.id; --- {{ id }}`,

  'reads in functions': `const id = computed(() => route.params.id); const { data, error } = useAsync(() => load(route.params.id)); function save() { const { name } = props.user; const n = id.value; load(name + n); } watch(() => props.title, (title) => load(title)); --- <b @click="save">{{ data?.name }} {{ error }} {{ props.title }}</b>`,
  'values that are the first ones': `const draft = ref(props.title); const form = reactive({ ...props.user }); const copy = reactive({ name: props.user.name }); const initialTitle = props.title; const [state] = useState(props.title); useQuery({ key: ['a'], initial: props.title }); useForm({ defaultValues: { name: props.user.name } }); --- <input v-model="draft" /> {{ form.name }} {{ copy.name }} {{ initialTitle }} {{ state }}`,
  'the value of a ref in a pattern': `const user = ref({ name: '' }); const { value: one } = /*!VIBE8704*/user; const { value: { name } } = /*!VIBE8704*/user; const { length } = /*!VIBE8704*/props.title; for (const { at } of [{ at: 1 }]) load(at); const set = () => { user.value = { name: 'b' }; }; --- <b @click="set">{{ one.name }}{{ name }}{{ length }}</b>`,
  'a pattern on the call': `const { query, hash } = /*!VIBE8704*/useRoute(); const { open } = /*!VIBE8704*/reactive({ open: 1 }); --- {{ query.tab }}{{ hash }}{{ open }}`,
  'a ref that only copies': `const upper = ref(/*!VIBE8704*/props.title.toUpperCase()); const page = shallowRef(Number(/*!VIBE8704*/route.query.page)); const show = () => load(page.value); --- <b @click="show">{{ upper }}</b>`,
  'a ref that starts with a value': `const a = ref(props.title); const draft = ref(props.user); const clear = () => { draft.value!.name = ''; }; const b = ref(props.user); const c = ref(props.title); const d = ref(props.user.name); const initialSize = ref(props.title); const e = ref(props.items); const f = shallowRef(0); const g = ref(props.user.id); const { g: h } = { g }; const unused = ref(props.title); const change = () => { a.value = 'x'; b.value.name = 'x'; }; twice(c); --- <b @click="clear">{{ draft }}</b><b @click="change">{{ a }}{{ b.name }}{{ c }}</b><input v-model="d" />{{ initialSize }}<i @click="e.push('a')">{{ e }}</i>{{ f }}{{ h }}`,
  'a comparison with the current value': `const loaded = props.title; const changed = computed(() => props.title !== loaded); --- {{ changed }}`,
  'a let that changes': `let id = props.title; watch(() => props.title, (title) => { id = title; }); let n = props.items.length; n++; function log() { load(id + n); } --- <b @click="log">x</b>`,
  'a ref that never changes': `const limit = ref(3); const max = limit.value; const page = shallowRef({ size: 1 }); const size = page.value.size; const list = ref([1]); const items = list.value; items.push(1); list.value.push(2); const user = ref({ name: '' }); const same = user.value; function rename() { user.value.name = 'a'; } --- {{ max }} {{ size }} {{ items.length }} <b @click="rename">{{ same.name }} {{ limit }}</b>`,
  'a nested reactive object': `const state = reactive({ user: { name: '' } }); const user = state.user; --- <input v-model="user.name" />`,
  'a readonly constant': `const LIMITS = readonly({ max: 3 }); const max = LIMITS.max; --- {{ max }}`,
  'functions, refs and instances': `const save = props.save; const store = props.store; const all = { ...props }; const { count } = props.store; const other = props.other; const s = props.at; --- <b @click="save()">{{ store.count }} {{ all.title }} {{ count }} {{ other }} {{ s }}</b>`,
  'uses during setup': `const { length } = 'abc'; const { a } = { a: length }; load(a); const id = props.title; load(id); console.log(id); if (id) load('a'); onMounted(() => load(id)); onUnmounted(() => load(id)); type Id = typeof id; const cast: Id = 'a'; load('b').then(() => id); [1].map(() => id); /*!VIBE8718*/props.items.forEach((item) => load(item)); --- {{ cast }}`,
  'writes to a source': `const count = ref(0); count.value = props.title.length; count.value++; ++count.value; const other = ref(''); other.value += props.title; --- {{ count }} {{ other }}`,
};

const destructured: Record<string, string> = {
  'a destructured prop': `const url = \`/users/\${/*!VIBE8704*/title}\`; --- {{ url }}`,
  'a destructured prop with a default': `const next = /*!VIBE8704*/size + 1; useUser(/*!VIBE8704*/title); --- {{ next }}`,
  'destructured props where they are current': `const url = computed(() => title + size); const draft = ref(title); const height = initialSize * 2; --- {{ height }} {{ url }} {{ title }} {{ size }} <input v-model="draft" />`,
};

const composables: Record<string, string> = {
  'a returned value': `export function useName(user: Ref<{ name: string }>) { return { name: /*!VIBE8704*/user.value.name }; }`,
  'a returned primitive': `export const useName = (user: Ref<string>) => /*!VIBE8704*/user.value;`,
  'toValue and unref': `export function useUrl(id: MaybeRefOrGetter<string>, other: MaybeRef<string>) { const url = \`/users/\${/*!VIBE8704*/toValue(id)}\`; const b = /*!VIBE8704*/unref(other); return { url, go: () => load(b) }; }`,
  'a request': `export const useThing = (id: Ref<string>) => { const key = /*!VIBE8704*/id.value; return useAsync(() => load(key)); };`,
  'a returned function': `export function useSaver(id: Ref<string>) { const key = /*!VIBE8704*/id.value; return () => load(key); }`,
  'a cycle': `export function useSaver(id: Ref<string>) { const a: string = /*!VIBE8704*/id.value + (() => b)(); const b: string = a + id.value; return () => load(a); }`,

  'shared state': `export const total = ref(0); export function useTotal() { const n = /*!VIBE8704*/total.value; const m = /*!VIBE8704*/shared.count; return { n, m }; }`,

  'values that stay current': `export function useName(user: Ref<{ name: string }>, name: string) { const own = toValue(name); return { user, own, name: computed(() => user.value.name), read: () => user.value.name }; }`,
  'other functions': `export function nameOf(user: Ref<{ name: string }>) { const { name } = user.value; return { name, read: () => name }; } export function useAll() { function read(user: Ref<string>) { const a = user.value; return () => a; } return read; } export default function (a: Ref<string>) { const b = a.value; return () => b; }`,
  'a module': `export const route = useRoute(); export const id = route.params.id; export const read = () => id;`,
};

const files = {
  'src/lib.ts': `import { reactive, ref, type MaybeRefOrGetter, type Ref } from '@usevibejs/ui';
export declare function load(id: unknown): Promise<{ name: string }>;
export declare function twice(n: number): number;
export declare function format(date: string): string;
export declare function useState<T>(first: T): [Ref<T>, (value: T) => void];
export declare function useUser(id: MaybeRefOrGetter<string>): void;
export declare function useQuery(options: { key: MaybeRefOrGetter<readonly unknown[]>; initial?: string }): void;
export declare function useForm(options: MaybeRefOrGetter<{ defaultValues: { name: string } }>): void;
export const shared = reactive({ count: 0 });
export class Store { count = ref(0); add() { this.count.value++; } }
`,
  'tsconfig.json': `{ "extends": "./tsconfig.options.json", "include": ["src"] }`,
};
const IMPORTS = `import { computed, onMounted, onUnmounted, provide, reactive, readonly, ref, shallowRef, toValue, unref, useAsync, useHead, watch, type MaybeRef, type MaybeRefOrGetter, type Ref } from '@usevibejs/ui';
import { useRoute } from '@usevibejs/ui/router';
import { format, load, twice, shared, Store, useForm, useQuery, useState, useUser } from './lib.ts';
`;

const vue = (props: string) => (source: string) => {
  const [script, html] = source.split(' --- ');
  return `<script setup lang="ts">\n${IMPORTS}${props}\n${script}\n</script>\n\n<template>\n  <div>${html}</div>\n</template>\n`;
};

let results: Awaited<ReturnType<typeof runCases>>[];
beforeAll(async () => {
  results = [
    await runCases(
      '.vibe',
      component,
      files,
      vue(
        `const props = defineProps<{ title: string; items: string[]; user: { id: string; name: string }; save: () => void; store: Store; other: unknown; at: Date }>();\nconst route = useRoute();`,
      ),
    ),
    await runCases(
      '.vibe',
      destructured,
      files,
      vue(
        `const { title, size = 1, initialSize = 1 } = defineProps<{ title: string; size?: number; initialSize?: number }>();`,
      ),
    ),
    await runCases('.ts', composables, files, (source) => `${IMPORTS}${source}\n`),
  ];
}, 60_000);

describe('VIBE8704', () => {
  it.each([
    ...Object.keys(component).map((title) => [0, title] as const),
    ...Object.keys(destructured).map((title) => [1, title] as const),
    ...Object.keys(composables).map((title) => [2, title] as const),
  ])('%i: %s', (index, title) => {
    const { reported, marked } = results[index](title);
    expect(reported.toSorted()).toEqual(marked.toSorted());
  });
});

const page = (route: string) => `<script setup lang="ts">
import { useRoute } from '@usevibejs/ui/router';
const route = useRoute(${route});
const id = route.params.id;
const { params } = useRoute(${route});
const { tab } = route.query;
</script>

<template><p>{{ id }}{{ params }}{{ tab }}</p></template>
`;
it('allows a param in a page, because each path has a page of its own', async () => {
  const { diagnostics } = await runOn({
    'ui/src/routes.ts': `import { defineRoutes } from '@usevibejs/ui/router';
export const routes = defineRoutes([
  { path: '/users/:id', name: 'user', component: () => import('./UserPage.vibe') },
  { path: '/files/:id', name: 'file', component: () => import('./FilePage.vibe'), reuse: true },
  { path: '/about', component: () => import('./AboutPage.vibe') },
]);
declare module '@usevibejs/ui/router' {
  interface Register { routes: typeof routes }
}
`,
    'ui/src/UserPage.vibe': page(''),
    'ui/src/UserCard.vibe': page("'user'"),
    'ui/src/FilePage.vibe': page("'file'"),
    'ui/src/AboutPage.vibe': page(''),
    'ui/src/Menu.vibe': page(''),
    'tsconfig.json': '{ "extends": "./tsconfig.options.json", "include": ["ui"] }',
  });
  const lines = (name: string) =>
    diagnostics
      .filter((d) => d.file === `ui/src/${name}.vibe` && d.code === 'VIBE8704')
      .map((d) => d.range.start.line + 1);
  expect(lines('UserPage')).toEqual([6]);
  expect(lines('UserCard')).toEqual([6]);
  for (const name of ['FilePage', 'AboutPage', 'Menu']) expect(lines(name)).toEqual([4, 5, 6]);
}, 60_000);
