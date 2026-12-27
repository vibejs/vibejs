import { click, snippet } from '../snippet.ts';

const Life = `
const props = defineProps<{ name: string }>();
const n = ref(0);
onBeforeMount(() => log('beforeMount', props.name));
onMounted(() => log('mounted', props.name));
onBeforeUpdate(() => log('beforeUpdate', props.name));
onUpdated(() => log('updated', props.name));
onBeforeUnmount(() => log('beforeUnmount', props.name));
onUnmounted(() => log('unmounted', props.name));
---
<div><button @click="n++">{{ name }} {{ n }}</button><slot /></div>`;

/** Props, events, attributes, slots, refs, dynamic components and the lifecycle. */
export const components = {
  'props of every kind': snippet(
    `
const n = ref(1);
---
<Child title="a" :count="n" :list="[1, 2]" :info="{ a: 1 }" disabled some-long-name="x" :fn="() => 3" /><Child title="b" :disabled="false" /><Child title="c" disabled="" :count="undefined" /><button @click="n++">b</button>`,
    {
      Child: `
defineProps<{ title: string; count?: number; list?: number[]; info?: object; disabled?: boolean; someLongName?: string; fn?: () => number }>();
---
<p>{{ title }} {{ count }} {{ list }} {{ info }} {{ disabled }} {{ someLongName }} {{ fn?.() }}</p>`,
    },
    [click('button')],
  ),
  'defaults of props': snippet(
    `
const n = ref<number | undefined>();
---
<Child /><Child :size="n" :list="undefined" flag /><button @click="n = 5">b</button>`,
    {
      Child: `
const { size = 1, list = ['a'], flag = false } = defineProps<{ size?: number; list?: string[]; flag?: boolean }>();
const double = computed(() => size * 2);
watch(() => size, (value, old) => log('size', value, old));
---
<p>{{ size }} {{ double }} {{ list }} {{ flag }}</p>`,
    },
    [click('button')],
  ),
  withDefaults: snippet(
    `
<Child />`,
    {
      Child: `
withDefaults(defineProps<{ size?: number }>(), { size: 3 });
---
<p>{{ size }}</p>`,
    },
  ),
  'defineProps with an object': snippet(
    `
<Child size="3" />`,
    {
      Child: `
defineProps({ size: { type: String, default: 'm' } });
---
<p>{{ size }}</p>`,
    },
  ),
  'an absent boolean prop and one that may be a string': snippet(
    `
<Child /><Child a b /><Child a="" b="" /><Child a="a" b="b" />`,
    {
      Child: `
defineProps<{ a?: boolean; b?: boolean | string }>();
---
<p>{{ a }} {{ typeof a }} {{ b }} {{ typeof b }}</p>`,
    },
  ),
  'v-bind of all props': snippet(
    `
const post = reactive({ id: 1, title: 'T' });
---
<Child v-bind="post" /><Child v-bind="post" title="own" /><Child title="own" v-bind="post" /><button @click="post.title = 'U'">b</button>`,
    {
      Child: `
defineProps<{ id: number; title: string }>();
---
<p>{{ id }} {{ title }}</p>`,
    },
    [click('button')],
  ),
  'a prop object changed by the child': snippet(
    `
const user = reactive({ name: 'a' });
---
<Child :user="user" /><p>{{ user.name }}</p>`,
    {
      Child: `
defineProps<{ user: { name: string } }>();
---
<button @click="user.name += '!'">b</button>`,
    },
    [click('button')],
  ),
  'a prop assigned in the template of the child': snippet(
    `
<Child :n="1" />`,
    {
      Child: `
defineProps<{ n: number }>();
---
<button @click="n++">{{ n }}</button>`,
    },
  ),
  'a prop copied into a ref': snippet(
    `
const n = ref(1);
---
<Child :initial="n" /><i @click="n = 5"></i>`,
    {
      Child: `
const props = defineProps<{ initial: number }>();
const own = ref(props.initial);
---
<button @click="own++">{{ own }} {{ initial }}</button>`,
    },
    [click('button'), click('i')],
  ),
  'toRefs and toRef on props': snippet(
    `
const n = ref(1);
---
<Child :n="n" /><button @click="n++">b</button>`,
    {
      Child: `
const props = defineProps<{ n: number }>();
const { n: a } = toRefs(props);
const b = toRef(props, 'n');
const c = toRef(() => props.n * 2);
watch(a, (v) => log('watched', v));
---
<p>{{ a }} {{ b }} {{ c }}</p>`,
    },
    [click('button')],
  ),

  'emits with arguments': snippet(
    `
<Child @increase-by="(n) => log('by', n)" @some-event="log('some', $event)" />`,
    {
      Child: `
const emit = defineEmits<{ increaseBy: [n: number]; someEvent: [a: string, b: number] }>();
---
<button class="a" @click="$emit('increaseBy', 1)">a</button><button class="b" @click="emit('someEvent', 'x', 2)">b</button>`,
    },
    [click('.a'), click('.b')],
  ),
  'a native listener on a component': snippet(
    `
<Child @click="log('native')" /><Declares @click="log('declared', $event)" />`,
    {
      Child: `
<button class="a">a</button>`,
      Declares: `
const emit = defineEmits<{ click: [n: number] }>();
---
<button class="b" @click="emit('click', 5)">b</button>`,
    },
    [click('.a'), click('.b')],
  ),
  'an event that bubbles through two components': snippet(
    `
<Middle @pick="(v) => log('root', v)" />`,
    {
      Middle: `
defineEmits<{ pick: [v: string] }>();
---
<Leaf @pick="$emit('pick', $event + '!')" />`,
      Leaf: `
defineEmits<{ pick: [v: string] }>();
---
<button @click="$emit('pick', 'leaf')">a</button>`,
    },
    [click('button')],
  ),
  '.once on a component event': snippet(
    `
<Child @pick.once="log('once')" />`,
    {
      Child: `
defineEmits<{ pick: [] }>();
---
<button @click="$emit('pick')">a</button>`,
    },
    [click('button'), click('button')],
  ),
  'a native event modifier on a component': snippet(
    `
<div @click="log('outer')"><Child @click.stop="log('stopped')" /></div>`,
    {
      Child: `
<button>a</button>`,
    },
    [click('button')],
  ),

  'attributes, classes and styles fall through': snippet(
    `
const on = ref(true);
---
<Child class="outer" :class="{ on }" style="color: red" :style="{ margin: on ? '1px' : '2px' }" id="x" data-a="1" title="mine" /><button @click="on = !on">b</button>`,
    {
      Child: `
<p class="inner" :class="'dyn'" style="padding: 1px" title="own">c</p>`,
    },
    [click('button')],
  ),
  'attributes through two components': snippet(
    `
<Outer class="a" id="i" @click="log('root')" />`,
    {
      Outer: `
<Inner class="b" @click="log('outer')" />`,
      Inner: `
<button class="c" @click="log('inner')">c</button>`,
    },
    [click('button')],
  ),
  'inheritAttrs false with v-bind="$attrs"': snippet(
    `
const n = ref(1);
---
<Child class="outer" :data-n="n" @click="log('click')" /><i @click="n++"></i>`,
    {
      Child: `
defineOptions({ inheritAttrs: false });
---
<div class="wrapper"><input class="own" v-bind="$attrs"></div>`,
    },
    [click('input'), click('i')],
  ),
  'inheritAttrs false without $attrs': snippet(
    `
<Child class="lost" id="lost" />`,
    {
      Child: `
defineOptions({ inheritAttrs: false });
---
<p>c</p>`,
    },
  ),
  'several roots with $attrs on one': snippet(
    `
<Child class="main" id="m" />`,
    {
      Child: `
<header>h</header><main v-bind="$attrs">m</main><footer>f</footer>`,
    },
  ),
  'attributes on a component whose root changes': snippet(
    `
const on = ref(true);
---
<Child class="a" :on="on" title="t" /><button @click="on = !on">b</button>`,
    {
      Child: `
defineProps<{ on: boolean }>();
---
<p v-if="on">p</p><div v-else>d</div>`,
    },
    [click('button'), click('button')],
  ),
  useAttrs: snippet(
    `
const n = ref(1);
---
<Child some-attr="a" :data-n="n" class="c" @click="log('x')" /><button @click="n++">b</button>`,
    {
      Child: `
const attrs = useAttrs();
log(Object.keys(attrs).sort());
---
<p>{{ $attrs['data-n'] }} {{ attrs['some-attr'] }}</p>`,
    },
    [click('button')],
  ),

  'a default slot with a fallback': snippet(
    `
const text = ref('given');
---
<Child /><Child>{{ text }}</Child><Child><b>b</b></Child><button @click="text = 'changed'">b</button>`,
    {
      Child: `
<p><slot>Fallback</slot></p>`,
    },
    [click('button')],
  ),
  'a fallback when the content renders nothing': snippet(
    `
const on = ref(false);
---
<Child><b v-if="on">b</b></Child><button @click="on = !on">b</button>`,
    {
      Child: `
<p><slot>Fallback</slot></p>`,
    },
    [click('button')],
  ),
  'named slots': snippet(
    `
const n = ref(0);
---
<Layout><template #header><h1>{{ n }}</h1></template><p>main</p><p>more</p><template v-slot:footer>foot</template></Layout><button @click="n++">b</button>`,
    {
      Layout: `
<header><slot name="header" /></header><main><slot /></main><footer><slot name="footer" /></footer>`,
    },
    [click('button')],
  ),
  'scoped slots': snippet(
    `
const items = ref([{ id: 1, body: 'a' }, { id: 2, body: 'b' }]);
---
<List :items="items"><template #item="{ body, index = 9, missing = 'none' }"><i>{{ index }} {{ body }} {{ missing }}</i></template></List><button @click="items.push({ id: 3, body: 'c' }); items[0].body = 'z'">b</button>`,
    {
      List: `
defineProps<{ items: { id: number; body: string }[] }>();
---
<ul><li v-for="(item, index) in items" :key="item.id"><slot name="item" v-bind="item" :index="index" /></li></ul>`,
    },
    [click('button')],
  ),
  'v-slot on the component': snippet(
    `
<Mouse v-slot="{ x, y }">{{ x }}, {{ y }}</Mouse><Mouse #default="pos">{{ pos }}</Mouse>`,
    {
      Mouse: `
const x = ref(0);
---
<button @click="x++"><slot :x="x" :y="2" /></button>`,
    },
    [click('button')],
  ),
  'a conditional slot and $slots': snippet(
    `
const on = ref(false);
---
<Card><template v-if="on" #footer>foot</template></Card><button @click="on = !on">b</button>`,
    {
      Card: `
<div><p v-if="$slots.footer"><slot name="footer" /></p><i v-if="!$slots.default">empty</i></div>`,
    },
    [click('button'), click('button')],
  ),
  'a dynamic slot name': snippet(
    `
const name = ref('a');
---
<Card><template #[name]>dyn</template></Card>`,
    {
      Card: `
<p><slot name="a" /></p><i><slot name="b" /></i>`,
    },
  ),
  'slots from a list': snippet(
    `
<Table><template v-for="name in ['a', 'b']" #[name] :key="name">{{ name }}</template></Table>`,
    {
      Table: `
<p><slot name="a" /></p><p><slot name="b" /></p>`,
    },
  ),
  'a slot passed on': snippet(
    `
<Outer><template #item="{ n }">got {{ n }}</template></Outer>`,
    {
      Outer: `
<Inner><template #item="scope"><slot name="item" v-bind="scope" /></template></Inner>`,
      Inner: `
<p v-for="n in 2" :key="n"><slot name="item" :n="n" /></p>`,
    },
  ),
  'the state of a component inside a slot': snippet(
    `
const on = ref(true);
---
<Toggle :on="on"><Counter /></Toggle><i @click="on = !on"></i>`,
    {
      Toggle: `
defineProps<{ on: boolean }>();
---
<div v-if="on"><slot /></div>`,
      Counter: `
const n = ref(0);
---
<button @click="n++">{{ n }}</button>`,
    },
    [click('button'), click('i'), click('i')],
  ),

  'useTemplateRef on an element': snippet(
    `
const input = useTemplateRef<HTMLInputElement>('input');
const on = ref(true);
onMounted(() => input.value!.focus());
---
<input ref="input" v-if="on"><button @click="on = !on; nextTick(() => log(input))">b</button>`,
    {},
    [click('button'), click('button')],
  ),
  'ref with a variable of the same name': snippet(`
const input = ref<HTMLInputElement | null>(null);
onMounted(() => log(input.value));
---
<input ref="input">`),
  'a function ref': snippet(
    `
const on = ref(true);
---
<p v-if="on" :ref="(el) => log(el)">p</p><button @click="on = false">b</button>`,
    {},
    [click('button')],
  ),
  'refs in a v-for': snippet(
    `
const list = ref([1, 2]);
const items = useTemplateRef<HTMLElement[]>('items');
const show = () => log(items.value!.map((el) => el.textContent).sort());
onMounted(show);
---
<li v-for="n in list" :key="n" ref="items">{{ n }}</li><button @click="list.push(3); nextTick(show)">b</button>`,
    {},
    [click('button')],
  ),
  defineExpose: snippet(
    `
const child = useTemplateRef<{ n: number; add: () => void }>('child');
---
<Child ref="child" /><button @click="child!.add(); log(child!.n)">b</button>`,
    {
      Child: `
const n = ref(1);
defineExpose({ n, add: () => n.value++ });
---
<p>{{ n }}</p>`,
    },
    [click('button')],
  ),

  'component :is': snippet(
    `
const tabs = { Home, Posts };
const current = shallowRef(Home);
---
<component :is="current" class="tab" /><button class="h" @click="current = tabs.Home">h</button><button class="p" @click="current = tabs.Posts">p</button>`,
    {
      Home: `
onUnmounted(() => log('home gone'));
---
<div>Home</div>`,
      Posts: `
const n = ref(0);
---
<div @click="n++">Posts {{ n }}</div>`,
    },
    [click('.p'), click('div'), click('.h'), click('.p')],
  ),
  'component :is with an element name': snippet(
    `
const tag = ref('h1');
---
<component :is="tag" class="t" @click="log(tag)">text</component><button @click="tag = 'h2'">b</button>`,
    {},
    [click('.t'), click('button'), click('.t')],
  ),
  'component :is with nothing': snippet(
    `
const view = shallowRef<typeof Child | null>(null);
---
<component :is="view" /><button @click="view = Child">b</button>`,
    {
      Child: `
<p>c</p>`,
    },
    [click('button')],
  ),
  'component :is with props, a slot and an event': snippet(
    `
<component :is="Child" :n="2" @pick="log('pick')">slot</component>`,
    {
      Child: `
defineProps<{ n: number }>();
defineEmits<{ pick: [] }>();
---
<button @click="$emit('pick')">{{ n }} <slot /></button>`,
    },
    [click('button')],
  ),
  'a recursive component': snippet(
    `
<Tree :node="{ n: 1, children: [{ n: 2 }, { n: 3, children: [{ n: 4 }] }] }" />`,
    {
      Tree: `
interface Node { n: number; children?: Node[] }
defineProps<{ node: Node }>();
---
<li>{{ node.n }}<ul v-if="node.children"><Tree v-for="c in node.children" :key="c.n" :node="c" /></ul></li>`,
    },
  ),
  'a component in kebab-case': snippet(
    `
<my-child />`,
    {
      MyChild: `
<p>c</p>`,
    },
  ),

  'the order of the hooks': snippet(
    `
const on = ref(true);
---
<Life v-if="on" name="parent"><Life name="child" /></Life><i @click="on = false"></i>`,
    { Life },
    [click('button'), click('i')],
  ),
  'provide and inject': snippet(
    `
const n = ref(1);
provide('n', readonly(n));
provide('add', () => n.value++);
---
<Middle />`,
    {
      Middle: `
<Leaf />`,
      Leaf: `
const n = inject<{ value: number }>('n')!;
const add = inject<() => void>('add')!;
const other = inject('other', 'default');
---
<button @click="add">{{ n }} {{ other }}</button>`,
    },
    [click('button')],
  ),
  'an error that the parent captures': snippet(
    `
const failed = ref('');
onErrorCaptured((error) => { failed.value = error.message; return false; });
---
<Child v-if="!failed" /><p v-else>{{ failed }}</p>`,
    {
      Child: `
const n = ref(0);
watch(n, () => { throw new Error('boom'); });
---
<button @click="n++">b</button>`,
    },
    [click('button')],
  ),
  'useId and useSlots': snippet(
    `
<Field>x</Field>`,
    {
      Field: `
const id = useId();
const slots = useSlots();
log(Object.keys(slots));
---
<i>{{ id.length > 0 }}</i>`,
    },
  ),
  Teleport: snippet(
    `
<Teleport to="body"><p>t</p></Teleport>`,
  ),
  KeepAlive: snippet(
    `
<KeepAlive><Child /></KeepAlive>`,
    {
      Child: `
<p>c</p>`,
    },
  ),
  Transition: snippet(`
const on = ref(true);
---
<Transition><p v-if="on">c</p></Transition>`),
  Suspense: snippet(
    `
<Suspense><p>c</p></Suspense>`,
  ),
};
