import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

/** The rest of the script, and the template. */
const list = '<li v-for="row in rows" :key="row.id">{{ row.done }}</li>';
const cases: Record<string, [script: string, template: string]> = {
  'an item': [
    `function finish() { /*!VIBE8711*/rows.value[0].done = true; } const more = () => { /*!VIBE8711*/rows.value.at(0)!.id++; /*!VIBE8711*/delete rows.value[0].note; /*!VIBE8711*/--rows.value[0].id; };`,
    `<a @click="finish" @focus="more"></a>${list}`,
  ],
  'the list': [
    `const add = (row: Row) => { /*!VIBE8711*/rows.value.push(row); /*!VIBE8711*/rows.value.length = 0; /*!VIBE8711*/rows.value[0] = row; /*!VIBE8711*/unref(rows).sort(); /*!VIBE8711*/(rows.value as Row[]).reverse(); /*!VIBE8711*/toValue(rows).pop(); };`,
    `<a @click="add({ id: 1, done: true })"></a>${list}`,
  ],
  'an object, a map and a set': [
    `const user = shallowRef({ name: 'a', tags: ['b'] }); const ids = shallowRef(new Set<number>()); const names = shallowRef(new Map<number, string>()); const change = () => { /*!VIBE8711*/user.value.name = 'b'; /*!VIBE8711*/user.value.tags.push('c'); /*!VIBE8711*/Object.assign(user.value, { name: 'c' }); /*!VIBE8711*/ids.value.add(1); /*!VIBE8711*/names.value.set(1, 'a'); };`,
    `<a @click="change">{{ user.name }}{{ ids.has(1) }}{{ names.get(1) }}</a>`,
  ],
  'a variable, a loop and a callback': [
    `function change() { const row = rows.value.find((r) => r.id === 1); if (row) /*!VIBE8711*/row.done = true; const all = rows.value; /*!VIBE8711*/all.push({ id: 2, done: false }); for (const r of rows.value) /*!VIBE8711*/r.done = true; rows.value.forEach((r, i) => { /*!VIBE8711*/r.id = i; }); }`,
    `<a @click="change"></a>${list}`,
  ],
  'a parameter': [
    `function toggle(row: Row) { /*!VIBE8711*/row.done = !row.done; } const rename = (id: number, row: Row) => { /*!VIBE8711*/row.note = String(id); };`,
    `<li v-for="row in rows" :key="row.id" @click="toggle(row)" @focus="rename(1, row)">{{ row.done }}</li>`,
  ],
  'a listener': [
    ``,
    `<li v-for="(row, i) in rows" :key="row.id" @click="/*!VIBE8711*/row.done = true" @focus="/*!VIBE8711*/rows[i].done = true">{{ row.done }}</li>`,
  ],
  'a copy of the list with the same items': [
    `function finish(row: Row) { /*!VIBE8711*/row.done = true; rows.value = [...rows.value]; } function first() { /*!VIBE8711*/rows.value[0].done = true; rows.value = rows.value.slice(); } function again() { /*!VIBE8711*/rows.value[0].done = true; rows.value = Array.from(rows.value); } function self() { /*!VIBE8711*/rows.value.push({ id: 1, done: true }); rows.value = rows.value; }`,
    `<li v-for="row in rows" :key="row.id" @click="finish(row)" @focus="first" @blur="again" @keyup="self">{{ row.done }}</li>`,
  ],
  'a computed list': [
    `const open = computed(() => rows.value.filter((row) => !row.done)); const all = computed(() => rows.value); const last = () => { /*!VIBE8711*/open.value[0].done = true; };`,
    `<li v-for="row in open" :key="row.id" @click="/*!VIBE8711*/row.done = true" @focus="last">{{ row.done }}{{ all }}</li>`,
  ],
  'the data of useAsync': [
    `const { data, error, refetch } = useAsync(() => load()); const same = useAsync(() => load()); const finish = () => { /*!VIBE8711*/data.value![0].done = true; /*!VIBE8711*/same.data.value![0].done = true; }; const again = () => { data.value![0].done = true; void refetch(); };`,
    `<a @click="finish" @focus="again">{{ data }}{{ error }}{{ same.data }}{{ same.error }}</a>`,
  ],
  'a plain object': [
    `const state = { open: false, list: ['a'] }; const names = ['a']; function toggle() { /*!VIBE8711*/state.open = !state.open; /*!VIBE8711*/state.list.push('b'); /*!VIBE8711*/names.push('b'); }`,
    `<a v-if="state.open" @click="toggle" @focus="/*!VIBE8711*/state.open = true">{{ state.list }}{{ names }}</a>`,
  ],

  'a new value': [
    `function finish(row: Row) { row.done = true; rows.value = rows.value.map((r) => ({ ...r })); } function add(row: Row) { rows.value.push(row); rows.value = [...rows.value]; } function more() { rows.value = [{ id: 1, done: true }]; rows.value[0].done = false; } function shown() { rows.value[0].done = true; triggerRef(rows); }`,
    `<li v-for="row in rows" :key="row.id" @click="finish(row)" @focus="more" @blur="shown" @keyup="add({ id: 1, done: true })" @input="row.done = true; rows = []">{{ row.done }}</li>`,
  ],
  'a new value in another function': [
    `const show = () => triggerRef(rows); function finish() { rows.value[0].done = true; show(); } function change() { rows.value[0].done = true; } function all() { change(); reload(); } function reload() { rows.value = []; } reload();`,
    `<a @click="finish" @focus="all">${list}</a>`,
  ],
  'a copy that is changed': [
    `function sorted() { const copy = [...rows.value]; copy.sort(); copy.push({ id: 1, done: true }); const some = rows.value.filter((r) => r.done); some.pop(); rows.value = copy; }`,
    `<a @click="sorted"></a>${list}`,
  ],
  'deep state': [
    `const deep = ref([{ id: 1, done: false }]); const state = reactive({ open: false }); const user = shallowRef({ name: ref({ first: 'a' }) }); function change(row: Row) { deep.value[0].done = true; state.open = true; user.value.name.value.first = 'b'; row.done = true; }`,
    `<li v-for="row in deep" :key="row.id" @click="change(row)">{{ row.done }}{{ state.open }}{{ user.name.value.first }}${list}</li>`,
  ],
  'before the first render': [
    `rows.value.push({ id: 1, done: true }); const state = { open: false }; state.open = true; let n = 0; const count = () => { n++; };`,
    `<a @click="count">{{ state.open }}</a>${list}`,
  ],
  'v-model': [`const form = { name: '' };`, `<input v-model="form.name"><p>{{ form.name }}</p>`],
  'a value that nobody sees': [
    `const seen = shallowRef<number[]>([]); const cache: Record<string, number> = {}; const add = () => { seen.value.push(1); cache.a = 1; };`,
    `<a @click="add"></a>${list}`,
  ],
  'an object that updates itself': [
    `const chart = shallowRef<{ width: number; update(): void }>(); const resize = () => { chart.value!.width = 1; chart.value!.update(); };`,
    `<a @click="resize">{{ chart }}</a>${list}`,
  ],
  'an object that other code gets': [
    `const state = { open: false }; const live = reactive(state); const box = { a: 1 }; const all = { box }; let later = { a: 1 }; const made = makeRow(); const change = () => { state.open = true; box.a = 2; later.a = 2; made.done = true; later = { a: 3 }; };`,
    `<a @click="change">{{ state.open }}{{ live }}{{ box.a }}{{ all }}{{ later.a }}{{ made.done }}</a>${list}`,
  ],
  'forms that are not followed': [
    `const pairs = shallowRef<[Row, Row][]>([]); const first = computed(function () { return rows.value[0]; }); function change() { useAll().rows.value[0].done = true; for (const [a, b] of pairs.value) { a.done = true; b.done = true; } first.value.done = true; pool.push(rows.value[0]); shared.value[0].done = true; useAll().rows.value.push(...rows.value); for (const a of rows.value) headers.set(a.note!, ''); Object.assign(change, { a: 1 }); rows.value.reduce((n, row) => { row.done = true; return n; }, 0); }`,
    `<a @click="change">{{ pairs }}{{ first }}</a>${list}`,
  ],
  'a parameter with other values': [
    `function toggle(row: Row) { row.done = !row.done; } function twice(row: Row) { twice(row); row.done = true; } function none(row: Row) { row.done = true; } const send = (row: Row, f: (r: Row) => void) => f(row); const one = (row?: Row) => { if (row) row.done = true; }; const pass = [none]; pick(rows.value, (row) => { row.done = true; });`,
    `<li v-for="{ id, done } in rows" :key="id" @click="toggle({ id, done })" @focus="one()" @blur="send(rows[0], toggle)">{{ pass }}</li>`,
  ],
};

const files = {
  'src/rows.ts': `import type { ShallowRef } from '@usevibejs/ui';
export interface Row { id: number; done: boolean; note?: string }
export declare function load(): Promise<Row[]>;
export declare const shared: ShallowRef<Row[]>;
export declare const pool: { push(row: Row): void };
export declare const headers: Headers;
export declare function makeRow(): Row;
export declare function useAll(): { rows: ShallowRef<Row[]> };
export declare function pick(rows: Row[], f: (row: Row) => void): void;
`,
};

let result: Awaited<ReturnType<typeof runCases>>;
beforeAll(async () => {
  const sources = Object.fromEntries(
    Object.entries(cases).map(([title, [script, html]]) => [title, `${script}\0${html}`]),
  );
  result = await runCases('.vibe', sources, files, (source) => {
    const [script, html] = source.split('\0');
    return `<script setup lang="ts">
import { computed, reactive, ref, shallowRef, toValue, triggerRef, unref, useAsync } from '@usevibejs/ui';
import { headers, load, makeRow, pick, pool, shared, useAll, type Row } from './rows.ts';
const rows = shallowRef<Row[]>([]);
${script}
</script>

<template>
  <ul>${html}</ul>
</template>
`;
  });
}, 60_000);

describe('a component', () => {
  it.each(Object.keys(cases))('%s', (title) => {
    const { reported, marked } = result(title);
    expect(reported).toEqual(marked);
  });
});

it('reads a composable', async () => {
  const { diagnostics } = await runOn({
    ...files,
    'src/useRows.ts': `import { shallowRef } from '@usevibejs/ui';
import type { Row } from './rows.ts';
export function useRows() {
  const rows = shallowRef<Row[]>([]);
  const seen = shallowRef<Row[]>([]);
  const state = { open: false };
  rows.value.push({ id: 1, done: false });
  const finish = (row: Row) => {
    rows.value[0].done = true;
    seen.value.push(row);
    state.open = true;
  };
  return { rows, finish, state };
}
`,
  });
  expect(diagnostics).toMatchObject([
    {
      code: 'VIBE8711',
      loc: 'src/useRows.ts:9:5',
      message:
        'This changes `rows` in place, and nothing tracks that, so the screen keeps what it shows.',
    },
  ]);
  expect(diagnostics[0].fixes?.[0]).toMatch(/^Put a changed copy of the item into a new list/);
}, 60_000);
