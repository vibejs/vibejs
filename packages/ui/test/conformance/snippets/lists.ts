import { click, snippet } from '../snippet.ts';

/** `v-if` chains and `v-for`. */
export const lists = {
  'v-if, v-else-if and v-else': snippet(
    `
const type = ref('A');
---
<div v-if="type === 'A'">A</div>
<div v-else-if="type === 'B'">B</div>
<div v-else>Not A/B</div>
<button @click="type = type === 'A' ? 'B' : 'C'">b</button>`,
    {},
    [click('button'), click('button')],
  ),
  'v-if on a template': snippet(
    `
const ok = ref(true);
---
<template v-if="ok"><h1>Title</h1><p>one</p>text</template>
<template v-else>nothing</template>
<button @click="ok = !ok">b</button>`,
    {},
    [click('button'), click('button')],
  ),
  'nested v-if': snippet(
    `
const a = ref(true);
const b = ref(false);
---
<div><p v-if="a">a<i v-if="b">ab</i><b v-else>a only</b></p><p v-else-if="b">b</p></div>
<button class="a" @click="a = !a">a</button><button class="b" @click="b = !b">b</button>`,
    {},
    [click('.b'), click('.a'), click('.b')],
  ),
  'v-if keeps what the user typed in a shared input': snippet(
    `
const login = ref('user');
---
<template v-if="login === 'user'"><label>User</label><input placeholder="user"></template>
<template v-else><label>Email</label><input placeholder="email"></template>
<button @click="login = 'email'">b</button>`,
    {},
    [(p) => p.type('input', 'typed'), click('button')],
  ),
  'v-if and v-show of a component': snippet(
    `
const on = ref(true);
---
<Child v-if="on" /><Child v-show="on" />
<button @click="on = !on">b</button>`,
    {
      Child: `
onMounted(() => log('mounted'));
onUnmounted(() => log('unmounted'));
---
<p>child</p>`,
    },
    [click('button'), click('button')],
  ),
  'v-for with an index, over a parent scope': snippet(
    `
const parent = ref('Parent');
const items = ref([{ message: 'Foo' }, { message: 'Bar' }]);
---
<li v-for="(item, index) in items" :key="item.message">{{ parent }} - {{ index }} - {{ item.message }}</li>
<button @click="parent = 'P'; items.unshift({ message: 'New' })">b</button>`,
    {},
    [click('button')],
  ),
  'v-for with destructuring': snippet(
    `
const items = ref([{ id: 1, tags: ['a', 'b'], size: 'x' }, { id: 2, tags: ['c'] }] as { id: number; tags: string[]; size?: string }[]);
---
<li v-for="({ id, tags: [first, second = 'none'], size = 'm', ...rest }, i) of items" :key="id">{{ id }} {{ first }} {{ second }} {{ size }} {{ rest }} {{ i }}</li>
<button @click="items[1].size = 'l'; items[1].tags.push('d')">b</button>`,
    {},
    [click('button')],
  ),
  'v-for over an object': snippet(
    `
const book = reactive<Record<string, unknown>>({ title: 'T', author: 'A' });
---
<li v-for="(value, key, index) in book" :key="key">{{ index }}. {{ key }}: {{ value }}</li>
<button @click="book.year = 2016; delete book.title">b</button>`,
    {},
    [click('button')],
  ),
  'v-for over a range and a string': snippet(
    `
const n = ref(3);
---
<span v-for="i in n" :key="i">{{ i }}</span><i v-for="(c, i) in 'abc'" :key="i">{{ c }}</i>
<button @click="n--">b</button>`,
    {},
    [click('button')],
  ),
  'v-for over a Map and a Set': snippet(
    `
const map = reactive(new Map([['a', 1], ['b', 2]]));
const set = reactive(new Set(['x']));
---
<p v-for="[key, value] in map" :key="key">{{ key }}{{ value }}</p><p v-for="item in set" :key="item">{{ item }}</p>
<button @click="map.set('c', 3); set.add('y')">b</button>`,
    {},
    [click('button')],
  ),
  'v-for over null and undefined': snippet(
    `
const items = ref<number[] | null | undefined>(undefined);
---
<p v-for="item in items" :key="item">{{ item }}</p>
<button @click="items = items ? null : [1]">b</button>`,
    {},
    [click('button'), click('button')],
  ),
  'v-for on a template': snippet(
    `
const items = ref([{ id: 1, msg: 'a' }, { id: 2, msg: 'b' }]);
---
<ul><template v-for="item in items" :key="item.id"><li>{{ item.msg }}</li><li class="divider"></li></template></ul>
<button @click="items.reverse()">b</button>`,
    {},
    [click('button')],
  ),
  'nested v-for': snippet(
    `
const rows = ref([[1, 2], [3]]);
---
<ul v-for="(row, i) in rows" :key="i"><li v-for="n in row" :key="n">{{ i }}:{{ n }}</li></ul>
<button @click="rows[1].push(4); rows.push([5])">b</button>`,
    {},
    [click('button')],
  ),
  'keyed rows keep their DOM state when they move': snippet(
    `
const items = ref([1, 2, 3, 4]);
---
<input v-for="id in items" :key="id" :class="'i' + id">
<button @click="items = [4, 2, 5, 1]">b</button>`,
    {},
    [(p) => p.type('.i1', 'one'), (p) => p.type('.i2', 'two'), click('button')],
  ),
  'array methods on a list': snippet(
    `
const items = ref([3, 1, 2]);
const run = [() => items.value.push(9), () => items.value.sort(), () => items.value.splice(1, 1, 7, 8), () => items.value.pop(), () => items.value.shift(), () => { items.value.length = 0; }];
let i = 0;
const next = () => run[i++]();
---
<li v-for="n in items" :key="n">{{ n }}</li><button @click="next">b</button>`,
    {},
    [
      click('button'),
      click('button'),
      click('button'),
      click('button'),
      click('button'),
      click('button'),
    ],
  ),
  'a filtered list from a computed': snippet(
    `
const numbers = ref([1, 2, 3, 4, 5]);
const even = computed(() => numbers.value.filter((n) => n % 2 === 0));
---
<li v-for="n in even" :key="n">{{ n }}</li><li v-for="n in numbers.filter((x) => x > 3)" :key="'b' + n">{{ n }}</li>
<button @click="numbers.push(6)">b</button>`,
    {},
    [click('button')],
  ),
  'v-for with a component': snippet(
    `
const todos = ref([{ id: 1, title: 'Do the dishes' }, { id: 2, title: 'Take out the trash' }]);
const text = ref('');
let next = 3;
function add() { todos.value.push({ id: next++, title: text.value }); text.value = ''; }
---
<form @submit.prevent="add"><input v-model="text"><button>Add</button></form>
<ul><TodoItem v-for="(todo, index) in todos" :key="todo.id" :title="todo.title" @remove="todos.splice(index, 1)" /></ul>`,
    {
      TodoItem: `
defineProps<{ title: string }>();
defineEmits<{ remove: [] }>();
---
<li>{{ title }}<button @click="$emit('remove')">Remove</button></li>`,
    },
    [(p) => p.type('input', 'new'), (p) => p.fire('form', 'submit'), click('li button')],
  ),
  'an item changed through its proxy': snippet(
    `
const items = ref([{ id: 1, done: false }]);
---
<li v-for="item in items" :key="item.id" :class="{ done: item.done }" @click="item.done = !item.done">{{ item.done }}</li>`,
    {},
    [click('li'), click('li')],
  ),
  'a plain item changed in place and a copy of its list': snippet(
    `
const rows = shallowRef([{ id: 1, n: 0 }]);
function add() { rows.value[0].n++; rows.value = [...rows.value]; }
---
<li v-for="row in rows" :key="row.id">{{ row.n }}</li><button @click="add">b</button>`,
    {},
    [click('button')],
  ),
  'a list of plain items replaced by new ones': snippet(
    `
const rows = shallowRef([{ id: 1, n: 0 }, { id: 2, n: 0 }]);
---
<li v-for="row in rows" :key="row.id">{{ row.n }}</li><button @click="rows = rows.map((r) => ({ ...r, n: r.n + 1 }))">b</button>`,
    {},
    [click('button')],
  ),
  'v-for without a key': snippet(`
const items = ref(['a', 'b']);
---
<li v-for="item in items">{{ item }}</li>`),
  'v-if and v-for on one element': snippet(`
const todos = [{ id: 1, done: false }, { id: 2, done: true }];
---
<li v-for="todo in todos" v-if="todos.length" :key="todo.id">{{ todo.id }}</li>`),
  'v-if inside of a v-for template': snippet(
    `
const todos = ref([{ id: 1, done: false }, { id: 2, done: true }]);
---
<template v-for="todo in todos" :key="todo.id"><li v-if="!todo.done">{{ todo.id }}</li></template>
<button @click="todos.forEach((t) => (t.done = !t.done))">b</button>`,
    {},
    [click('button')],
  ),
  'a key that makes an element new': snippet(
    `
const n = ref(0);
---
<input :key="n"><Child :key="'c' + n" /><button @click="n++">b</button>`,
    {
      Child: `
onMounted(() => log('mounted'));
onUnmounted(() => log('unmounted'));
---
<p>child</p>`,
    },
    [(p) => p.type('input', 'typed'), click('button')],
  ),
};
