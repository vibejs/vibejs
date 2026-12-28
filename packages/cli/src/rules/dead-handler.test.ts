import { expect, it } from 'vitest';
import { reportedIn, runCases, runOn } from '../../test/rules.ts';

const SCRIPT = `
import { nextTick, onMounted, ref, useTemplateRef } from '@usevibejs/ui';
const open = ref(false);
const text = ref('');
const save = () => {};
const box = useTemplateRef<HTMLInputElement>('box');
const always = useTemplateRef<HTMLInputElement>('always');
`;
const BODY = `<div v-if="open"><input ref="box" v-model="text" /></div><input ref="always" v-model="text" />`;
const inTemplate = (body: string) => reportedIn('VIBE8723', SCRIPT, body);
const inScript = (code: string) => reportedIn('VIBE8723', SCRIPT + code, BODY);

it('reports a handler that calls nothing', async () => {
  expect(
    await inTemplate(`<button type="button" @click="() => save">a</button>
<p @click="open === true" /><p @click="open; text" /><p @click="(e) => () => save()" />
<p @click="save" /><p @click="save()" /><p @click="open = !open" /><p @click="text += 'a'" />
<p @click="open && save()" /><p @click="() => { if (open) save() }" /><p @click="() => {}" />
<p @click="() => void 0" /><p @click="async () => await save()" /><p :title="text" @click.stop />`),
  ).toEqual(['save', 'open === true', 'open;', '() => save()']);
});

it('reports a boolean as the value of a checkbox', async () => {
  expect(
    await inTemplate(`<input type="checkbox" name="a" :value="open" />
<input type="checkbox" name="a" :value="text" :checked="open" @change="save" />
<input type="checkbox" name="a" :value="text" /><input name="a" :value="text" />`),
  ).toEqual(['open']);
});

it('leaves out an event outside a function and a component without a template', async () => {
  const script = `
import { useTemplateRef } from '@usevibejs/ui';
declare const event: Event;
event.preventDefault();
const box = useTemplateRef('box');
const read = () => { box.value; };`;
  const { diagnostics } = await runOn({
    'src/A.vibe': `<script setup lang="ts">${script}\n</script>`,
  });
  expect(diagnostics).toEqual([]);
});

it('reports a template ref that is read before its element is there', async () => {
  expect(await inScript('always.value?.focus();')).toEqual(['always.value']);
  expect(
    await inScript(`
onMounted(() => always.value?.focus());
function show() { open.value = true; box.value?.focus(); }
async function wait() { open.value = true; await nextTick(); box.value?.focus(); }
function hide() { open.value = false; box.value?.blur(); }
function other() { text.value = 'a'; box.value?.focus(); always.value?.focus(); }
function after() { box.value?.focus(); open.value = true; }
const short = () => box.value?.focus();
function text2() { return text.value; }`),
  ).toEqual(['box.value']);
});

const cases: Record<string, string> = {
  'an event after an await': `async (event: Event, input: MouseEvent) => {
    await load();
    /*!VIBE8723*/event.preventDefault();
    /*!VIBE8723*/event.stopPropagation();
    return /*!VIBE8723*/input.currentTarget;
  }`,
  'an await that surely ran': `async (event: Event) => {
    if (await load()) /*!VIBE8723*/event.preventDefault();
    const ok = (await load()) ? /*!VIBE8723*/event.currentTarget : null;
  }`,
  'an event before the await': `async (event: Event) => {
    event.preventDefault();
    const element = event.currentTarget;
    await load();
    return [element, event.target, event.type];
  }`,
  'an await that ends the function': `async (event: Event, kind: string) => {
    if (kind === 'a') { await load(); return; }
    if (kind === 'b') return await load();
    if (kind === 'c') { await load(); throw new Error(kind); }
    event.preventDefault();
  }`,
  'an await in another branch': `(event: Event, kind: string) => [
    async () => { if (kind) { await load(); } else { event.preventDefault(); } },
    async () => (kind ? await load() : event.preventDefault()),
    async () => {
      switch (kind) { case 'd': await load(); break; default: event.preventDefault(); }
    },
  ]`,
  'an await in the same branch': `async (event: Event, kind: string) => {
    if (kind) { await load(); }
    /*!VIBE8723*/event.preventDefault();
    switch (kind) { case 'd': await load(); break; default: /*!VIBE8723*/event.preventDefault(); }
  }`,
  'another function, another object': `async (event: Event, other: { currentTarget: string; preventDefault(): void }) => {
    await load();
    addEventListener('click', (e) => { e.preventDefault(); });
    other.preventDefault();
    return [other.currentTarget, event.preventDefault];
  }`,
};

const ran = await runCases(
  '.ts',
  cases,
  {},
  (source) => `
declare function load(): Promise<boolean>;
export const run = ${source};
`,
);
it.each(Object.keys(cases))('%s', (title) => {
  const { reported, marked } = ran(title);
  expect(reported).toEqual(marked);
});
