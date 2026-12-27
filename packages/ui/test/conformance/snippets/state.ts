import { click, snippet } from '../snippet.ts';

/** Reactive state in the script, as templates use it. */
export const state = {
  'reactive, nested and replaced': snippet(
    `
const state = reactive({ count: 0, nested: { list: ['a'] }, extra: undefined as string | undefined });
---
<p>{{ state }} {{ state.nested.list.length }}</p><button @click="state.count++; state.nested.list.push('b'); state.extra = 'x'">b</button><i @click="Object.assign(state, { nested: { list: [] } })"></i>`,
    {},
    [click('button'), click('i')],
  ),
  'a ref in an array and in an object': snippet(`
const list = reactive([ref('in array')]);
const object = { id: ref(1) };
const { id } = object;
---
<p>{{ list[0].value }} {{ object.id }} {{ object.id.value + 1 }} {{ id + 1 }}</p>`),
  'a destructured reactive object': snippet(
    `
const state = reactive({ a: 1 });
const { a } = state;
const { a: live } = toRefs(state);
---
<p>{{ a }} {{ live }}</p><button @click="state.a++">b</button>`,
    {},
    [click('button')],
  ),
  'a composable with destructured refs': snippet(
    `
function useMouse() { const x = ref(0); const move = () => { x.value += 5; }; return { x, move }; }
const { x, move } = useMouse();
const mouse = reactive(useMouse());
---
<p>{{ x }} {{ mouse.x }}</p><button @click="move(); mouse.move()">b</button>`,
    {},
    [click('button')],
  ),
  'a plain variable changed in a handler': snippet(`
let n = 0;
---
<button @click="n++">{{ n }}</button>`),
  'a computed and its cache': snippet(
    `
const a = ref(1);
const other = ref(0);
const double = computed(() => { log('run'); return a.value * 2; });
---
<p>{{ double }} {{ double }} {{ other }}</p><button class="a" @click="a++">a</button><button class="o" @click="other++">o</button>`,
    {},
    [click('.a'), click('.o')],
  ),
  'a computed that returns the same value': snippet(
    `
const n = ref(1);
const big = computed(() => n.value > 2);
onUpdated(() => log('updated'));
---
<p>{{ big }}</p><button @click="n++">b</button>`,
    {},
    [click('button'), click('button')],
  ),
  'watch with old values, several sources and a getter': snippet(
    `
const a = ref(1);
const o = reactive({ deep: { n: 1 } });
watch(a, (value, old) => log('a', value, old));
watch([a, () => o.deep.n], (values, olds) => log('both', values, olds));
watch(o, () => log('deep'));
watch(() => o.deep, () => log('not called'));
watch(() => o.deep, () => log('called'), { deep: true });
---
<button class="a" @click="a++">a</button><button class="o" @click="o.deep.n++">o</button>`,
    {},
    [click('.a'), click('.o')],
  ),
  'watch immediate, once and with cleanup': snippet(
    `
const n = ref(1);
watch(n, (v, old) => log('immediate', v, old), { immediate: true });
watch(n, (v) => log('once', v), { once: true });
watch(n, (v, _, onCleanup) => { onCleanup(() => log('cleanup', v)); });
const stop = watchEffect(() => log('effect', n.value));
---
<button class="a" @click="n++">a</button><button class="s" @click="stop()">s</button>`,
    {},
    [click('.a'), click('.s'), click('.a')],
  ),
  'the time of a watcher relative to the DOM': snippet(
    `
const n = ref(1);
const el = useTemplateRef<HTMLElement>('el');
watch(n, () => log('pre', el.value!.textContent));
watch(n, () => log('post', el.value!.textContent), { flush: 'post' });
watch(n, () => log('sync', el.value!.textContent), { flush: 'sync' });
watchPostEffect(() => log('post effect', n.value, el.value!.textContent));
---
<p ref="el">{{ n }}</p><button @click="n++">b</button>`,
    {},
    [click('button')],
  ),
  'shallowRef and triggerRef': snippet(
    `
const state = shallowRef({ n: 1 });
---
<p>{{ state.n }}</p><button class="a" @click="state.n++">a</button><button class="t" @click="triggerRef(state)">t</button><button class="r" @click="state = { n: 9 }">r</button>`,
    {},
    [click('.a'), click('.r')],
  ),
  'an effectScope and markers of the API': snippet(
    `
const n = ref(1);
const scope = effectScope();
scope.run(() => watch(n, (v) => log('scoped', v)));
const frozen = readonly(n);
---
<p>{{ unref(frozen) }} {{ toValue(() => n + 1) }}</p><button @click="n++">a</button><i @click="scope.stop()"></i>`,
    {},
    [click('button'), click('i'), click('button')],
  ),
  'data that arrives after the mount': snippet(`
const data = ref<{ name: string } | null>(null);
const error = ref<string | null>(null);
onMounted(async () => { await Promise.resolve(); data.value = { name: 'loaded' }; });
---
<p v-if="error">{{ error }}</p><p v-else-if="data">{{ data.name }}</p><p v-else>Loading...</p>`),
  'optional chaining and default values in a template': snippet(
    `
const user = ref<{ profile?: { name: string } } | undefined>();
---
<p>{{ user?.profile?.name ?? 'anonymous' }}</p><button @click="user = { profile: { name: 'a' } }">b</button>`,
    {},
    [click('button')],
  ),
  'a watcher that changes state again': snippet(
    `
const a = ref(1);
const b = ref(0);
watch(a, (v) => { b.value = v * 10; });
onUpdated(() => log('updated'));
---
<p>{{ a }} {{ b }}</p><button @click="a++">b</button>`,
    {},
    [click('button')],
  ),
};
