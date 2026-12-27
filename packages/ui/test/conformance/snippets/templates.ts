import { click, snippet } from '../snippet.ts';

/** Text, attributes, classes and styles. */
export const templates = {
  'interpolation of every kind of value': snippet(
    `
const values = [0, '', null, undefined, false, true, 1.5, [1, { a: 2 }], { b: [3] }, new Map([['k', 1]]), new Set([1])];
const count = ref(1);
const nested = reactive({ deep: ref(2) });
---
<p v-for="(value, i) in values" :key="i">{{ value }}</p>
<p>{{ count }} {{ count + 1 }} {{ nested }} {{ { count } }}</p>
<button @click="count++">more</button>`,
    {},
    [click('button')],
  ),
  'expressions of the guide': snippet(
    `
const number = ref(1);
const ok = ref(true);
const message = ref('hello');
const id = ref(7);
---
<p>{{ number + 1 }}</p>
<p>{{ ok ? 'YES' : 'NO' }}</p>
<p>{{ message.split('').reverse().join('') }}</p>
<div :id="\`list-\${id}\`"></div>
<p>{{ Math.max(number, 3) }} {{ new Date(0).getTime() }} {{ parseInt('12px') }}</p>
<button @click="ok = !ok; number += 1">toggle</button>`,
    {},
    [click('button')],
  ),
  'white space between elements and in text': snippet(`
<p>  a
  b  </p>
<span>one</span> <span>two</span>
<span>three</span>
<div>
  text {{ 1 }}
  <b>bold</b>, more
  <i> x </i>
</div>
<pre>
  kept
    as is</pre>
<textarea>
 a
  b</textarea>`),
  'HTML entities and comments': snippet(`
<p title="a &amp; b &quot;c&quot;">&lt;b&gt; &copy; &nbsp;x &#39;</p>
<!-- a comment -->
<p>a<!-- inside -->b</p>`),
  'v-text and v-html': snippet(
    `
const text = ref<string | null>('<i>text</i>');
const html = ref<string | null>('<i>html</i> &amp; more');
---
<p v-text="text"></p>
<p v-html="html"></p>
<button @click="text = null; html = null">clear</button>`,
    {},
    [click('button')],
  ),
  'attributes that are null, undefined, false and empty': snippet(`
const values = [null, undefined, false, true, '', 0, 'x'];
---
<p v-for="(v, i) in values" :key="i" :id="v as string" :title="v as string" :data-v="v" :aria-hidden="v as boolean" :lang="v as string"></p>`),
  'boolean attributes': snippet(`
const values = [null, undefined, false, true, '', 0, 'x'] as boolean[];
---
<template v-for="(v, i) in values" :key="i">
  <button :disabled="v" :autofocus="v">b</button>
  <input :readonly="v" :required="v" :disabled="v">
  <details :open="v"></details>
</template>`),
  'an attribute that changes': snippet(
    `
const link = ref<string | undefined>('/a');
const off = ref(true);
---
<a :href="link">a</a>
<button :disabled="off" class="b">b</button>
<button class="go" @click="link = link ? undefined : '/b'; off = !off">go</button>`,
    {},
    [click('.go'), click('.go')],
  ),
  'v-bind of an object': snippet(
    `
const attrs = ref<Record<string, unknown>>({ id: 'a', class: 'one', 'data-x': 1, disabled: true });
---
<button class="own" v-bind="attrs">b</button>
<i @click="attrs = { id: 'b', style: 'color: red', title: 't' }"></i>`,
    {},
    [click('i')],
  ),
  'v-bind of an object before and after an attribute': snippet(`
const attrs = { id: 'object', title: 'object' };
---
<p id="own" v-bind="attrs"></p>
<p v-bind="attrs" id="own"></p>
<p :title="'own'" v-bind="attrs"></p>
<p v-bind="attrs" :title="'own'"></p>`),
  'the same-name shorthand and a dynamic argument': snippet(
    `
const id = ref('a');
const name = ref('title');
---
<p :id></p>
<p :[name]="id"></p>
<button @click="name = 'lang'; id = 'b'">b</button>`,
    {},
    [click('button')],
  ),
  'a dynamic argument that is null': snippet(
    `
const name = ref<string | null>('title');
---
<p :[name]="'x'"></p>
<button @click="name = null">b</button>`,
    {},
    [click('button')],
  ),
  '.prop, .attr and .camel': snippet(`
<input :value.prop="'p'" :title.prop="'t'">
<input :value.attr="'a'">
<svg :view-box.camel="'0 0 1 1'"></svg>`),
  'an input whose value is bound without a listener': snippet(
    `
const text = ref('a');
---
<input :value="text">
<button @click="text = text + '!'">b</button>`,
    {},
    [(p) => p.type('input', 'typed'), click('button')],
  ),
  'a value bound with an input listener': snippet(
    `
const text = ref('a');
---
<input :value="text" @input="text = ($event.target as HTMLInputElement).value.toUpperCase()">
<p>{{ text }}</p>`,
    {},
    [(p) => p.type('input', 'typed'), (p) => p.type('input', 'more')],
  ),
  ':checked and :selected': snippet(
    `
const on = ref(true);
const lang = ref('b');
---
<input type="checkbox" :checked="on">
<input type="radio" :checked="!on">
<select><option v-for="o in ['a', 'b', 'c']" :key="o" :value="o" :selected="o === lang">{{ o }}</option></select>
<button @click="on = !on; lang = 'c'">b</button>`,
    {},
    [click('button')],
  ),
  ':value on a select, a textarea and an option': snippet(
    `
const value = ref('b');
---
<select :value="value"><option>a</option><option>b</option></select>
<textarea :value="value"></textarea>
<button @click="value = 'a'">b</button>`,
    {},
    [click('button')],
  ),
  'SVG and MathML': snippet(
    `
const r = ref(5);
---
<svg viewBox="0 0 10 10" :width="r"><circle cx="5" cy="5" :r="r" :class="{ big: r > 5 }" /><g v-if="r > 5"><text>{{ r }}</text></g></svg>
<math><mi>x</mi><mn>{{ r }}</mn></math>
<button @click="r++">b</button>`,
    {},
    [click('button')],
  ),
  'a table with rows from a list': snippet(
    `
const rows = ref([{ id: 1, n: 'a' }, { id: 2, n: 'b' }]);
---
<table><thead><tr><th>n</th></tr></thead><tbody><tr v-for="row in rows" :key="row.id"><td>{{ row.n }}</td></tr></tbody></table>
<button @click="rows.push({ id: 3, n: 'c' })">b</button>`,
    {},
    [click('button')],
  ),
  'a custom element': snippet(`
const items = ref(['a']);
---
<div><my-element :items="items" title="t" :data-n="items.length"><b>child</b></my-element></div>`),

  'class from an object, an array and a string': snippet(
    `
const isActive = ref(true);
const hasError = ref(false);
const error = 'text-danger';
---
<div class="static" :class="{ active: isActive, 'text-danger': hasError }"></div>
<div :class="[isActive ? 'active' : '', error]"></div>
<div :class="[{ active: isActive }, error, ['deep', { deeper: hasError }]]"></div>
<div :class="isActive && 'yes'"></div>
<button @click="isActive = !isActive; hasError = true">b</button>`,
    {},
    [click('button')],
  ),
  'class from a reactive object and a computed': snippet(
    `
const classes = reactive<Record<string, boolean>>({ active: true, 'text-danger': false });
const list = computed(() => ({ odd: !classes.active, even: classes.active }));
---
<div :class="classes"></div><div :class="list"></div>
<button @click="classes.active = false; classes['new one'] = true">b</button>`,
    {},
    [click('button')],
  ),
  'class values that are empty': snippet(`
<p :class="''"></p><p :class="undefined"></p><p :class="null"></p><p :class="[]"></p><p :class="{ a: false }"></p><p class="" :class="[null, undefined, false]"></p><p class></p>`),
  'style from an object': snippet(
    `
const color = ref<string | null>('red');
const size = ref(30);
---
<div :style="{ color: color, fontSize: size + 'px', 'background-color': 'blue' }"></div>
<div style="margin: 1px" :style="{ color }"></div>
<button @click="color = null; size = 10">b</button>`,
    {},
    [click('button')],
  ),
  'style from an array, a string and nothing': snippet(
    `
const base = reactive({ color: 'red', padding: '1px' });
const text = ref('color: green');
---
<div :style="[base, { color: 'blue' }]"></div><div :style="text"></div><div :style="undefined"></div><div :style="{}"></div>
<button @click="base.padding = '2px'; text = 'margin: 1px'">b</button>`,
    {},
    [click('button')],
  ),
  'style with custom properties, !important and several values': snippet(
    `
const theme = ref('#fff');
---
<div :style="{ '--theme': theme, color: 'red !important', display: ['-webkit-box', 'flex'] }"></div>
<button @click="theme = '#000'">b</button>`,
    {},
    [click('button')],
  ),
  'style that changes from an object to a string': snippet(
    `
const style = ref<string | Record<string, string>>({ color: 'red', margin: '1px' });
---
<div :style="style"></div>
<button @click="style = typeof style === 'string' ? { top: '1px' } : 'color: blue'">b</button>`,
    {},
    [click('button'), click('button')],
  ),
  'a number in a style': snippet(`
<div :style="{ width: 10, opacity: 0.5, zIndex: 3, lineHeight: 2, margin: 0 }"></div>`),
  'v-show': snippet(
    `
const on = ref(false);
---
<p v-show="on">a</p><p v-show="on" style="display: flex">b</p><p v-show="!on" :style="{ display: 'inline' }">c</p>
<button @click="on = !on">b</button>`,
    {},
    [click('button'), click('button')],
  ),
  'v-pre': snippet(`
<p v-pre :id="x">{{ raw }}</p>`),
  'v-once': snippet(
    `
const n = ref(0);
---
<p v-once>{{ n }}</p><button @click="n++">{{ n }}</button>`,
    {},
    [click('button')],
  ),
  'v-memo': snippet(
    `
const n = ref(0);
---
<p v-memo="[n > 1]">{{ n }}</p><button @click="n++">b</button>`,
    {},
    [click('button')],
  ),
};
