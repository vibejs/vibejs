import { click, snippet, type Step } from '../snippet.ts';

const type =
  (text: string): Step =>
  (page) =>
    page.type('input', text);

/** `v-model` on every control and on components. */
export const models = {
  'text and textarea': snippet(
    `
const message = ref('a');
---
<input v-model="message" placeholder="edit me"><textarea v-model="message"></textarea><p>{{ message }}</p><button @click="message = 'set'">b</button>`,
    {},
    [type('typed'), (p) => p.type('textarea', 'line 1\nline 2'), click('button')],
  ),
  'text that is null or undefined': snippet(
    `
const a = ref<string | null>(null);
const b = ref<string>();
---
<input class="a" v-model="a"><input class="b" v-model="b"><p>{{ a === null }} {{ b === undefined }}</p>`,
    {},
    [(p) => p.type('.a', ''), (p) => p.type('.b', 'x')],
  ),
  '.trim': snippet(
    `
const text = ref('');
---
<input v-model.trim="text"><p>[{{ text }}]</p>`,
    {},
    [type('  a b  '), type('   ')],
  ),
  '.number': snippet(
    `
const age = ref<number | string>(1);
---
<input v-model.number="age"><p>{{ typeof age }} {{ age }}</p>`,
    {},
    [type('12'), type('1.50'), type('12px'), type('abc'), type('')],
  ),
  'type="number"': snippet(
    `
const age = ref<number | string>(1);
---
<input type="number" v-model="age"><p>{{ typeof age }} {{ age }}</p>`,
    {},
    [type('12'), type('1.0'), type('')],
  ),
  '.lazy': snippet(
    `
const text = ref('a');
---
<input v-model.lazy="text"><p>{{ text }}</p>`,
    {},
    [
      (p) => {
        Reflect.set(p.get('input'), 'value', 'typing');
        p.fire('input', 'input');
      },
      (p) => p.fire('input', 'change'),
    ],
  ),
  '.lazy.trim.number': snippet(
    `
const n = ref<number | string>(0);
---
<input v-model.lazy.trim.number="n"><p>{{ typeof n }} {{ n }}</p>`,
    {},
    [type(' 5 '), type(' x ')],
  ),
  'a composition of an input method': snippet(
    `
const text = ref('');
---
<input v-model="text"><p>{{ text }}</p>`,
    {},
    [
      (p) => {
        p.fire('input', 'compositionstart');
        Reflect.set(p.get('input'), 'value', 'ni');
        p.fire('input', 'input');
      },
      (p) => {
        Reflect.set(p.get('input'), 'value', '你');
        p.fire('input', 'compositionend');
      },
    ],
  ),
  'a checkbox with a boolean': snippet(
    `
const checked = ref(false);
---
<input type="checkbox" id="c" v-model="checked"><label for="c">{{ checked }}</label><button @click="checked = true">b</button>`,
    {},
    [click('input'), click('label'), click('button')],
  ),
  'checkboxes with an array': snippet(
    `
const names = ref(['Jack']);
---
<input v-for="n in ['Jack', 'John', 'Mike']" :key="n" type="checkbox" :class="n" :value="n" v-model="names"><p>{{ names }}</p><button @click="names = ['Mike']">b</button>`,
    {},
    [click('.John'), click('.Jack'), click('button')],
  ),
  'checkboxes with a Set and with objects': snippet(
    `
const set = ref(new Set([1]));
const objects = ref([{ id: 1 }]);
---
<input v-for="n in 2" :key="n" type="checkbox" :class="'s' + n" :value="n" v-model="set"><input v-for="n in 2" :key="'o' + n" type="checkbox" :class="'o' + n" :value="{ id: n }" v-model="objects"><p>{{ set }} {{ objects }}</p>`,
    {},
    [click('.s2'), click('.s1'), click('.o2'), click('.o1')],
  ),
  'true-value and false-value': snippet(
    `
const toggle = ref('no');
const dynamic = ref<unknown>(null);
const yes = { a: 1 };
---
<input class="a" type="checkbox" v-model="toggle" true-value="yes" false-value="no"><input class="b" type="checkbox" v-model="dynamic" :true-value="yes" :false-value="0"><p>{{ toggle }} {{ dynamic }}</p>`,
    {},
    [click('.a'), click('.a'), click('.b'), click('.b')],
  ),
  'radio buttons': snippet(
    `
const picked = ref<unknown>('One');
---
<input type="radio" name="r" class="a" value="One" v-model="picked"><input type="radio" name="r" class="b" value="Two" v-model="picked"><input type="radio" name="r" class="c" :value="{ n: 3 }" v-model="picked"><p>{{ picked }}</p><button @click="picked = { n: 3 }">b</button>`,
    {},
    [click('.b'), click('button'), click('.a')],
  ),
  'a select': snippet(
    `
const selected = ref('');
---
<select v-model="selected"><option disabled value="">Please select one</option><option>A</option><option>B</option></select><p>{{ selected }}</p><button @click="selected = 'missing'">b</button>`,
    {},
    [(p) => p.pick('select', 'B'), click('button')],
  ),
  'a select with object values from a list': snippet(
    `
const options = ref([{ text: 'One', value: { n: 1 } }, { text: 'Two', value: { n: 2 } }]);
const selected = ref<{ n: number }>({ n: 2 });
---
<select v-model="selected"><option v-for="o in options" :key="o.text" :value="o.value">{{ o.text }}</option></select><p>{{ selected }}</p><button @click="options.push({ text: 'Three', value: { n: 3 } }); selected = { n: 3 }">b</button>`,
    {},
    [(p) => p.pick('select', 'One'), click('button')],
  ),
  'a select with .number and a missing value': snippet(
    `
const n = ref<number | undefined>();
---
<select v-model.number="n"><option value="1">1</option><option value="2">2</option></select><p>{{ typeof n }} {{ n }}</p>`,
    {},
    [(p) => p.pick('select', '2')],
  ),
  'a select with several values': snippet(
    `
const selected = ref(['A']);
const set = ref(new Set(['B']));
---
<select class="a" v-model="selected" multiple><option>A</option><option>B</option><option>C</option></select><select class="b" v-model="set" multiple><option>A</option><option>B</option></select><p>{{ selected }} {{ set }}</p><button @click="selected = ['C']">b</button>`,
    {},
    [(p) => p.pick('.a', 'A', 'C'), (p) => p.pick('.b', 'A'), click('button')],
  ),
  'a select whose options arrive later': snippet(
    `
const options = ref<string[]>([]);
const selected = ref('B');
---
<select v-model="selected"><option v-for="o in options" :key="o">{{ o }}</option></select><p>{{ selected }}</p><button @click="options = ['A', 'B']">b</button>`,
    {},
    [click('button')],
  ),
  'a select in groups': snippet(
    `
const selected = ref('b');
---
<select v-model="selected"><optgroup label="g"><option value="a">A</option></optgroup><optgroup label="h"><option value="b">B</option></optgroup></select><p>{{ selected }}</p>`,
    {},
    [(p) => p.pick('select', 'A')],
  ),
  'range, date and color': snippet(
    `
const range = ref(30);
const date = ref('2024-01-02');
const color = ref('#ff0000');
---
<input class="r" type="range" v-model="range" min="0" max="50"><input class="d" type="date" v-model="date"><input class="c" type="color" v-model="color"><p>{{ typeof range }} {{ range }} {{ date }} {{ color }}</p>`,
    {},
    [(p) => p.type('.r', '40'), (p) => p.type('.d', '2025-05-06'), (p) => p.type('.c', '#00ff00')],
  ),
  'a type that changes': snippet(
    `
const type = ref('text');
const value = ref('a');
---
<input :type="type" v-model="value"><p>{{ value }}</p><button @click="type = 'password'">b</button>`,
    {},
    [type('one'), click('button'), type('two')],
  ),
  'a dynamic type that is a checkbox': snippet(
    `
const kind = ref('checkbox');
const value = ref(true);
---
<input :type="kind" v-model="value"><p>{{ value }}</p>`,
    {},
    [click('input')],
  ),
  'v-model with a listener beside it': snippet(
    `
const text = ref('');
---
<input v-model="text" @input="log('input', text)" @change="log('change', text)">`,
    {},
    [type('a'), type('b')],
  ),
  'v-model on a property, an index and a loop': snippet(
    `
const form = reactive({ name: 'n', tags: ['x', 'y'], deep: { list: [{ v: 1 }] } });
---
<input class="n" v-model="form.name"><input v-for="(t, i) in form.tags" :key="i" :class="'t' + i" v-model="form.tags[i]"><input v-for="(o, i) in form.deep.list" :key="i" class="v" v-model.number="o.v"><p>{{ form }}</p>`,
    {},
    [(p) => p.type('.n', 'm'), (p) => p.type('.t1', 'z'), (p) => p.type('.v', '5')],
  ),
  'v-model on the alias of a v-for': snippet(`
const items = ref(['a']);
---
<input v-for="(item, i) in items" :key="i" v-model="item">`),
  'v-model on a writable computed': snippet(
    `
const first = ref('a');
const upper = computed({ get: () => first.value.toUpperCase(), set: (v: string) => { first.value = v.toLowerCase(); } });
---
<input v-model="upper"><p>{{ first }}</p>`,
    {},
    [type('XyZ')],
  ),
  'a model that rejects the text': snippet(
    `
const value = ref('a');
const model = computed({ get: () => value.value, set: (v: string) => { if (v.length < 3) value.value = v; } });
---
<input v-model="model"><p>{{ value }}</p>`,
    {},
    [type('ab'), type('abcd')],
  ),
  defineModel: snippet(
    `
const count = ref(1);
---
<Counter v-model="count" /><p>{{ count }}</p><button class="set" @click="count = 9">b</button>`,
    {
      Counter: `
const model = defineModel<number>({ required: true });
---
<button class="inc" @click="model++">{{ model }}</button>`,
    },
    [click('.inc'), click('.set')],
  ),
  'defineModel with names, a default and without a parent value': snippet(
    `
const first = ref('a');
---
<Name v-model:first="first" /><p>{{ first }}</p>`,
    {
      Name: `
const first = defineModel<string>('first');
const last = defineModel<string>('last', { default: 'none' });
---
<input class="f" v-model="first"><input class="l" v-model="last"><i>{{ first }} {{ last }}</i>`,
    },
    [(p) => p.type('.f', 'b'), (p) => p.type('.l', 'c')],
  ),
  'defineModel with modifiers': snippet(
    `
const text = ref('');
---
<Name v-model.capitalize="text" /><p>{{ text }}</p>`,
    {
      Name: `
const [model, modifiers] = defineModel<string, 'capitalize'>({ set: (v) => (modifiers.capitalize ? v.charAt(0).toUpperCase() + v.slice(1) : v) });
---
<input v-model="model">`,
    },
    [type('hello')],
  ),
  'v-model through a prop and an event': snippet(
    `
const text = ref('a');
---
<Field v-model="text" /><Field :model-value="text" @update:model-value="(v: string) => (text = v + '!')" /><p>{{ text }}</p>`,
    {
      Field: `
defineProps<{ modelValue: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
---
<input :value="modelValue" @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)">`,
    },
    [type('b'), (p) => p.type('input + input', 'c')],
  ),
  '.number and .trim on a component': snippet(
    `
const value = ref<unknown>('');
---
<Field v-model.number.trim="value" /><p>{{ typeof value }} [{{ value }}]</p>`,
    {
      Field: `
defineProps<{ modelValue: unknown; modelModifiers?: object }>();
defineEmits<{ 'update:modelValue': [value: unknown] }>();
---
<button @click="$emit('update:modelValue', ' 12 ')">b</button>`,
    },
    [click('button')],
  ),
  'v-model on a file input': snippet(`
const file = ref('');
---
<input type="file" v-model="file">`),
};
