import { expect, it } from 'vitest';
import { reportedIn, runOn } from '../../test/rules.ts';

const SCRIPT = `
import { ref } from '@usevibejs/ui';
import Row from './Row.vibe';
import Plain from './Plain.vibe';
import Gone from './Gone.vibe';
import Bare from './Bare.vibe';
const todos = [{ id: 'a', title: 'A' }];
const text = ref('');
const sort = ref('date');
const size = ref(1);
const done = ref(false);
const save = () => {};
const attrs = {};
`;
const FILES = {
  'src/Row.vibe': `<script setup lang="ts">
import Field from './Field.vibe';
</script>
<template><li><Field /></li></template>`,
  'src/Field.vibe': `<script setup lang="ts">
import Row from './Row.vibe';
</script>
<template><Row v-if="false" /><input id="done" aria-label="Done" /></template>`,
  'src/Bare.vibe': '<script setup lang="ts">\nconst a = 1;\n</script>',
  'src/Plain.vibe': `<template><p :id="'a'"><svg><path id="b" /></svg></p></template>`,
};
const on = (body: string) => reportedIn('VIBE8723', SCRIPT, body, FILES);

it('reports a key that is new each time', async () => {
  expect(
    await on(`<p v-for="todo in todos" :key="Math.random()">{{ todo.title }}</p>
<p v-for="todo in todos" :key="crypto.randomUUID()">{{ todo.title }}</p>
<p v-for="todo in todos" :key="todo.id">{{ todo.title }}</p>`),
  ).toEqual([':key="Math.random()"', ':key="crypto.randomUUID()"']);
});

it('reports the same id in every row, also inside a component', async () => {
  expect(
    await on(`<div v-for="todo in todos" :key="todo.id"><p id="title">{{ todo.title }}</p></div>
<Row v-for="todo in todos" :key="todo.id" />
<Plain v-for="todo in todos" :key="todo.id" />
<Gone v-for="todo in todos" :key="todo.id" /><Bare v-for="todo in todos" :key="todo.id" />
<Row /><p v-for="todo in todos" :id="todo.id" :key="todo.id"><Missing /></p>`),
  ).toEqual(['id="title"', '<Row']);
});

it('reports an element that nothing defines', async () => {
  const files = {
    ...FILES,
    'src/define.ts': `customElements.define('app-note', class extends HTMLElement {});
declare global { interface HTMLElementTagNameMap { 'app-map': HTMLElement } }`,
  };
  const body = '<user-badge name="a" /><app-note /><app-map />';
  expect(await reportedIn('VIBE8723', SCRIPT, body, files)).toEqual(['<user-badge']);
});

it('reports a switch with the value "false" and a range without a value', async () => {
  expect(
    await on(`<button type="button" disabled="false">a</button>
<button type="button" :disabled="false" aria-disabled="false" draggable="false">a</button>
<input v-model="text" type="number" min="10" max="1" />
<input v-model="text" :minlength="9" :maxlength="8" />
<input v-model="text" type="number" min="1" :max="todos.length" step="2" />
<input v-model="text" type="number" min="1" /><input v-model="text" min :max="1" />`),
  ).toEqual(['disabled="false"', 'min="10"', ':minlength="9"']);
});

it('reports a field whose changes nothing reads', async () => {
  expect(
    await on(`<form @submit.prevent="save"><input :value="text" /></form>
<input type="checkbox" :checked="done" />
<select :value="sort"><option>date</option></select>
<textarea>{{ text }}</textarea>
<input :value="text" @input="save" /><input :value="text" readonly /><input v-model="text" />
<form @change="save"><input type="checkbox" :checked="done" /></form>
<input v-bind="attrs" :value="text" /><input :value="text" name="a" /><p @[text]="save"><input :value="text" /></p>
<input type="checkbox" :value="sort" /><input :type="text" :value="text" /><textarea>a</textarea>`),
  ).toEqual([':value="text"', ':checked="done"', ':value="sort"', '{{ text }}']);
});

it('reports a select that starts without an option', async () => {
  const options = '<option value="name">Name</option><option>size</option>';
  expect(
    await on(`<select v-model="sort">${options}</select><select v-model="text">${options}</select>
<select v-model="sort"><optgroup label="a">${options}</optgroup></select>
<select v-model="sort"><option value="date">Date</option></select>
<select v-model="sort"><option>date</option></select>
<select v-model="text" required>${options}</select>
<select v-model="text"><option value="">All</option>${options}</select>
<select v-model="save">${options}</select><select v-model="size">${options}</select>
<select v-model="other">${options}</select>
<select v-model="sort"><option v-for="t in todos" :key="t.id" :value="t.id">A</option></select>
<select v-model="sort"><option>{{ text }}</option></select>
<select v-model="sort"><option :value="text">A</option></select>
<select v-model="sort"><Row /></select><select v-model="sort" />`),
  ).toEqual(['v-model="sort"', 'v-model="text"', 'v-model="sort"']);
});

it('reports a button that also submits its form', async () => {
  expect(
    await on(`<form @submit.prevent="save">
  <button @click="save()">a</button>
  <button type="button" @click="save()">a</button><button @click.prevent="save()">a</button>
  <button @click="save">a</button><button>a</button><button @click>a</button><button v-bind="attrs" @click="save()">a</button>
</form>
<button @click="save()">a</button>`),
  ).toEqual(['<button']);
});

it('says what goes wrong and what to write', async () => {
  const { diagnostics } = await runOn({
    'src/A.vibe': '<template><user-badge /></template>',
  });
  expect(diagnostics).toMatchObject([
    {
      code: 'VIBE8723',
      message:
        'Nothing defines the element `<user-badge>`, so the page shows an empty element. Import the component and write `<UserBadge>`, or define the element with `customElements.define()`.',
    },
  ]);
});
