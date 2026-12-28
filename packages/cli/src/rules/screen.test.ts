import { beforeAll, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

/** A component: its script, and its template after `---`. */
const cases: Record<string, string> = {
  'a plain variable': `let busy = false; let n = 0; let list = ['a']; async function save() { /*!VIBE8719*/busy = true; await load(''); busy = false; /*!VIBE8719*/n++; /*!VIBE8719*/list = [...list, 'b']; } --- <a v-if="busy" @click="save">{{ n }}{{ list }}</a>`,
  'a plain variable in a computed': `let n = 0; const twice = computed(() => n * 2); const add = () => { --/*!VIBE8719*/n; }; --- <a @click="add">{{ twice }}</a>`,
  'a variable that the page does not show': `let timer = 0; let total = 0; let first = 'a'; first = 'b'; const add = () => { timer = 1; total += timer; }; const show = () => load(String(total)); --- <a @click="add" @blur="show">{{ first }}</a>`,
  'a variable with a ref': `let row = shallowRef(1); const constant = 1; const f = () => { let n = 1; n = 2; return n; }; --- <a @click="f">{{ row }}{{ constant }}</a>`,

  'the clock': `const age = computed(() => /*!VIBE8719*/Date.now() - start); const late = computed({ get: () => /*!VIBE8719*/new Date() > day.value, set: () => { performance.now(); } }); const ms = computed(() => /*!VIBE8719*/performance.now()); --- {{ age }}{{ late }}{{ ms }}`,
  'the browser': `const theme = computed(() => /*!VIBE8719*/localStorage.getItem('theme') ?? 'light'); const online = computed(() => { const is = /*!VIBE8719*/navigator.onLine; return is; }); const wide = computed(() => /*!VIBE8719*/window.innerWidth > 800 && /*!VIBE8719*/matchMedia('(width > 1px)').matches); const path = computed(() => /*!VIBE8719*/location.pathname); const own = computed(() => /*!VIBE8719*/sessionStorage.theme); --- {{ theme }}{{ online }}{{ wide }}{{ path }}{{ own }}`,
  'the clock with a tick': `const now = ref(Date.now()); const age = computed(() => { void now.value; return Date.now() - start; }); const ago = computed(() => { now.value; return Date.now(); }); const real = computed(() => now.value - start); --- {{ age }}{{ ago }}{{ real }}`,
  'a time that stays': `const year = computed(() => new Date().getFullYear()); const at = computed(() => props.at ?? Number(new Date())); const day = computed(() => new Date(props.at ?? 0)); const theme = ref(localStorage.getItem('theme')); const save = () => Date.now(); const stored = computed({ get: () => theme.value, set: (v) => { localStorage.setItem('theme', v ?? ''); } }); --- {{ year }}{{ at }}{{ day }}{{ stored }}{{ save }}`,

  'a read after await': `const q = ref(''); const page = ref(1); const { data } = useAsync(async () => { await ready(); return load(/*!VIBE8719*/q.value + q.value + /*!VIBE8719*/page.value.toFixed()); }); const set = () => { q.value = 'b'; page.value = 2; }; --- {{ data }}<a @click="set"></a>`,
  'a prop after await': `const { id } = props2; const { data } = useAsync(async () => { const all = await load(''); return all + /*!VIBE8719*/props.id; }); watchEffect(async () => { await ready(); title.value = /*!VIBE8719*/props.id; }); --- {{ data }}{{ id }}`,
  'a destructured prop after await': `const { name } = defineProps<{ name: string }>(); const { data } = useAsync(async () => { await ready(); return load(/*!VIBE8719*/name); }); --- {{ data }}`,
  'the route after await': `const { data } = useAsync(async () => { await ready(); return load(/*!VIBE8719*/route.query.q as string); }); --- {{ data }}`,
  'a callback after await': `const kind = ref('a'); const get = async () => { const all = await list(); return all.filter((x) => x === /*!VIBE8719*/kind.value); }; const { data } = useAsync(get); const set = () => { kind.value = 'b'; }; --- {{ data }}<a @click="set"></a>`,
  'a read before await': `const q = ref(''); const { data } = useAsync(async () => { const text = q.value; await ready(); return load(text + q.value); }); const other = useAsync(async () => { const got = await load(q.value); return got; }); const plain = useAsync(() => load(q.value)); --- {{ data }}{{ other.data.value }}{{ plain.data.value }}`,
  'a wait in a branch that ends': `const q = ref(''); const { data } = useAsync(async () => { if (props.id) { await ready(); return ''; } return load(q.value); }); const more = useAsync(async () => { if (!props.id) return await load(''); if (props.at) { await ready(); throw new Error('x'); } return load(q.value); }); --- {{ data }}{{ more.data.value }}`,
  'a ref that the loader writes': `const seen = ref(0); const items = ref<string[]>([]); const { data } = useAsync(async () => { await ready(); seen.value++; items.value.push('a'); later(() => seen.value); return seen.value + items.value.length; }); const get = useAsync(later2); --- {{ data }}{{ get.data.value }}`,

  'a field and a watcher': `const form = ref({ name: '', tags: ['a'] }); /*!VIBE8719*/watch(form, () => save()); /*!VIBE8719*/watch(() => form.value, () => save()); const add = () => { form.value.tags.push('b'); }; const own = ref({ tags: ['a'] }); /*!VIBE8719*/watch(own, () => save()); --- <a @click="add" @blur="own.tags.push('b')">{{ form.name }}</a>`,
  'v-model on a field and a watcher': `const form = ref({ name: '' }); /*!VIBE8719*/watch(form, () => save()); --- <input v-model="form.name" />`,
  'a model and a watcher': `const form = defineModel<{ name: string; tags: string[] }>('form', { required: true }); /*!VIBE8719*/watch(form, () => save()); const add = () => { form.value = { ...form.value, tags: [] }; }; --- <input v-model="form.name" /><a @click="add">a</a>`,
  'a watcher that sees the change': `const form = ref({ name: '' }); watch(form, () => save(), { deep: true }); watch(() => form.value.name, () => save()); const text = ref(''); watch(text, () => save()); const user = ref({ name: '' }); watch(user, () => { user.value.name = 'x'; }); const set = () => { user.value = { name: 'b' }; }; const page = ref({ name: '' }); watch(page, () => save()); const open = () => { page.value = { name: 'c' }; page.value.name = 'd'; }; const child = ref({ name: '' }); watch(child, () => save()); const sent = ref({ name: '' }); watch(sent, () => save()); fill(sent); watch(() => [form.value], () => save()); watch([form], () => save()); watch(state, () => save()); const at = ref(0); watch(at, () => save()); const all = ['a']; const put = () => { all[at.value] = 'b'; }; put(); --- <input v-model="form.name" /><input v-model="text" /><a @click="set" @blur="open">{{ user.name }}</a><input v-model="page.name" /><input v-model="child.name" /><Child @x="child = { name: '' }" /><input v-model="sent.name" />`,

  'a ref that a watcher fills': `const label = ref(''); /*!VIBE8719*/watch(() => props.id, (id) => { label.value = id + '!'; }); const upper = shallowRef<string>(); /*!VIBE8719*/watch(() => props.id, (id) => (upper.value = id.toUpperCase())); --- {{ label }}{{ upper }}`,
  'a ref that a watcher keeps': `const last = ref('a'); watch(() => props.id, (id) => { last.value = id; }); const now = ref(''); watch(() => props.id, (id) => { now.value = id; }, { immediate: true }); const typed = ref(''); watch(() => props.id, (id) => { typed.value = id; }); const open = ref(false); watch(() => props.id, () => { open.value = false; }); const old = ref(''); watch(() => props.id, (id, before) => { old.value = before; }); const set = ref(''); watch(() => props.id, (id) => { set.value = id; }); const clear = () => { set.value = ''; }; const two = ref(''); watch(() => props.id, (id) => { two.value = id; save(); }); const given = ref(''); watch(() => props.id, (id) => { given.value = id; }); take(given); watch(() => props.id, (id) => { title.value = id; }); const all = ref<string[]>([]); watch(() => props.id, (id) => { all.value = [id]; }); const add = () => { all.value.push('a'); }; add(); watch(() => props.id, save); watch(() => props.id, (id) => { state.id = id; }); --- {{ last }}{{ now }}<input v-model="typed" />{{ open }}{{ old }}<a @click="clear">{{ set }}{{ two }}{{ given }}{{ state.id }}</a>`,

  'a text that the template writes': `const total = useTemplateRef('total'); const show = () => { /*!VIBE8719*/total.value!.textContent = '1'; /*!VIBE8719*/document.querySelector('.sum')!.innerHTML = '1'; /*!VIBE8719*/document.querySelector<HTMLElement>('#one')!.innerText = '1'; const e = document.getElementById('two')!; /*!VIBE8719*/e.textContent = '2'; }; --- <p ref="total"><p />Total {{ start }}</p><p class="big sum"><b v-if="start">a</b></p><p id="one"><p>x</p><Child /></p><p id="two" v-text="start"></p><a @click="show"></a>`,
  'a text that only the script writes': `const box = useTemplateRef('box'); const line = useTemplateRef('line'); const show = (e: HTMLElement) => { box.value!.textContent = '1'; line.value!.innerHTML = ''; e.textContent = '1'; document.querySelector('p')!.textContent = '1'; document.querySelector('.none')!.textContent = '1'; document.querySelector('.a .b')!.textContent = '1'; find('.a').textContent = '1'; box.value!.title = 'a'; document.title = 'a'; }; --- <p ref="box">Text <b>x</b></p><p>{{ start }}</p><img ref="line" /><p class="a"><i class="b">{{ start }}</i></p><a @click="show($event.target)"></a>`,
};

const wrap = (source: string) => {
  const [script, template] = source.split(' --- ');
  return `<script setup lang="ts">
import { computed, reactive, ref, shallowRef, useAsync, useTemplateRef, watch, watchEffect, type Ref } from '@usevibejs/ui';
import { useRoute } from '@usevibejs/ui/router';
import Child from './Child.vibe';
import { fill, find, later, later2, list, load, ready, save, take } from './api.ts';
${script.includes('defineProps') ? '' : 'const props = defineProps<{ id: string; at?: number }>();'}
const props2 = { id: 'a' };
const route = useRoute();
const start = 1;
const day = ref(new Date(0));
const title = defineModel<string>('title', { default: '' });
const state = reactive({ id: '' });
${script}
</script>

<template>
${template}
</template>
`;
};

let results: Awaited<ReturnType<typeof runCases>>;
beforeAll(async () => {
  results = await runCases(
    '.vibe',
    cases,
    {
      'src/Child.vibe': '<template>child</template>',
      'src/api.ts': `import type { Ref } from '@usevibejs/ui';
export const load = async (text: string) => text;
export const list = async () => ['a'];
export const ready = async () => {};
export const save = () => {};
export const later = (f: () => unknown) => f;
export const later2 = async () => 1;
export const fill = (r: Ref<{ name: string }>) => r;
export const take = (r: Ref<string>) => r;
export const find = (s: string) => document.querySelector(s)!;
`,
    },
    wrap,
  );
}, 60_000);

it.each(Object.keys(cases))('%s', (title) => {
  const { reported, marked } = results(title);
  expect(reported).toEqual(marked);
});

it('says what does not change and how to show it', async () => {
  const { diagnostics } = await runOn({
    'src/Page.vibe': `<script setup lang="ts">
import { ref, watch } from '@usevibejs/ui';
let busy = false;
const start = () => {
  busy = true;
};
const form = ref({ name: '' });
watch(form, () => start());
</script>

<template>
  <button v-if="!busy" @click="start">Save</button>
  <input v-model="form.name" aria-label="Name" />
</template>
`,
  });
  expect(diagnostics.map((d) => [d.loc, d.message, d.fixes?.[0]])).toEqual([
    [
      'src/Page.vibe:5:3',
      '`busy` is a plain variable, so nothing tells the page that it changes here.',
      'Hold it in a ref, `const busy = ref(…)`, and change `busy.value`.',
    ],
    [
      'src/Page.vibe:8:1',
      '`watch()` sees only a new object in `form`, and line 13 changes something inside of it, so the watcher does not run.',
      'Add `{ deep: true }` as the third argument, or watch the field, `() => form.value.field`.',
    ],
  ]);
}, 60_000);

it('checks a composable, and leaves the params of a page to the router', async () => {
  const load = 'const { data } = useAsync(async () => { await ready(); return route.params.id; });';
  const page = `<script setup lang="ts">
import { useAsync } from '@usevibejs/ui';
import { useRoute } from '@usevibejs/ui/router';
const ready = async () => {};
const route = useRoute();
${load}
</script>

<template>{{ data }}</template>
`;
  const { diagnostics } = await runOn({
    'ui/src/routes.ts': `import { defineRoutes } from '@usevibejs/ui/router';
export const routes = defineRoutes([{ path: '/a/:id', component: () => import('./A.vibe') }]);
`,
    'ui/src/A.vibe': page,
    'ui/src/B.vibe': page,
    'ui/src/useForm.ts': `import { ref, watch } from '@usevibejs/ui';
export function useForm(save: () => void) {
  const form = ref({ name: '' });
  watch(form, () => save());
  const clear = () => {
    form.value.name = '';
  };
  return { name: () => form.value.name, clear };
}
`,
    'tsconfig.json': '{ "extends": "./tsconfig.options.json", "include": ["ui"] }',
  });
  const found = diagnostics.filter((d) => d.code === 'VIBE8719');
  expect(found.map((d) => d.loc)).toEqual(['ui/src/B.vibe:6:63', 'ui/src/useForm.ts:4:3']);
  expect(found[1].message).toContain('line 6 changes something inside of it');
}, 60_000);
