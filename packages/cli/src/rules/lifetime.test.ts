import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

/** The script of a component. */
const cases: Record<string, string> = {
  'an interval': `onMounted(() => { /*!VIBE8720*/setInterval(() => { n.value++; }, 1000); });`,
  'an interval with an id that nobody uses': `const id = /*!VIBE8720*/window.setInterval(tick, 1000); console.log(id);`,
  'an interval in a watcher': `watch(n, () => { void /*!VIBE8720*/setInterval(tick, 1000); });`,
  'an interval that ends': `let timer = 0; onMounted(() => { timer = window.setInterval(tick, 1000); }); onUnmounted(() => clearInterval(timer));`,
  'an interval that the caller ends': `const start = () => setInterval(tick, 1000); const again = () => { return setInterval(tick, 1000); }; keep(start, again);`,

  'a listener': `onMounted(() => { /*!VIBE8720*/window.addEventListener('resize', tick); /*!VIBE8720*/document.addEventListener('keydown', tick, true); /*!VIBE8720*/addEventListener('online', tick); /*!VIBE8720*/document.body.addEventListener('click', tick); });`,
  'a listener of a media query': `const wide = matchMedia('(width > 1px)'); /*!VIBE8720*/wide.addEventListener('change', tick);`,
  'a listener that is removed': `onMounted(() => { window.addEventListener('resize', tick); }); onScopeDispose(() => window.removeEventListener('resize', tick)); const name = 'a'; document.addEventListener(name, tick); /*!VIBE8720*/document.addEventListener('b', tick);`,
  'listeners that a loop removes': `for (const name of ['a', 'b']) document.addEventListener(name, tick); onScopeDispose(() => { for (const name of ['a', 'b']) document.removeEventListener(name, tick); }); window.addEventListener('c', tick);`,
  'a listener that ends by itself': `const stop = new AbortController(); window.addEventListener('a', tick, { once: true }); window.addEventListener('b', tick, { signal: stop.signal }); const box = document.createElement('p'); box.addEventListener('click', tick); useTemplateRef<HTMLElement>('box').value?.addEventListener('a', tick); bus.addEventListener();`,

  'a connection': `const socket = /*!VIBE8720*/new WebSocket('/live'); socket.onmessage = tick; const events = /*!VIBE8720*/new EventSource('/events'); events.onmessage = tick; const room = /*!VIBE8720*/new BroadcastChannel('a'); room.onmessage = tick;`,
  'a connection that is closed': `const socket = new WebSocket('/live'); socket.onmessage = tick; onScopeDispose(() => socket.close());`,
  'a connection for the caller': `const open = () => new WebSocket('/live'); keep(open, open); const own = new Worker(); keep(own, own); const map = new Map(); map.clear();`,
  'an observer': `onMounted(() => { const o = new MutationObserver(tick); /*!VIBE8720*/o.observe(document.body, { childList: true }); });`,
  'an observer of its own element': `const o = new ResizeObserver(tick); onMounted(() => { o.observe(box.value!); });`,
  'an observer that is disconnected': `const o = new ResizeObserver(tick); o.observe(document.body); onScopeDispose(() => o.disconnect());`,

  'a timer in a watcher': `watch(n, () => { /*!VIBE8720*/setTimeout(tick, 300); }); watchEffect(() => { const t = /*!VIBE8720*/setTimeout(tick, n.value); console.log(t); });`,
  'a timer that the next change stops': `let timer = 0; watch(n, () => { clearTimeout(timer); timer = window.setTimeout(tick, 300); }); watch(n, (value, old, onCleanup) => { const t = setTimeout(tick, 300); onCleanup(() => clearTimeout(t)); });`,
  'a timer without a wait': `watch(n, () => { setTimeout(tick); setTimeout(tick, 0); later(() => setTimeout(tick, 5)); }); watch(n, () => { setTimeout(tick, 5); }, { once: true });`,

  'an answer in a watcher': `watch(n, async (value) => { const got = await load(value); /*!VIBE8720*/text.value = got.name; }); watch(n, async () => { /*!VIBE8720*/text.value = (await load(n.value)).name; }, { immediate: true }); watchEffect(async () => { const { name } = await load(n.value); /*!VIBE8720*/text.value = name; });`,
  'an answer in a function': `async function get() { const got = await load(n.value); /*!VIBE8720*/text.value = got.name; } watch(n, get);`,
  'an answer in then': `watch(n, (value) => { load(value).then((got) => { /*!VIBE8720*/text.value = got.name; }); load(value).then(tick); });`,
  'an answer that is checked': `watch(n, async (value) => { const got = await load(value); if (value !== n.value) return; text.value = got.name; }); let run = 0; watch(n, async (value) => { const mine = ++run; const got = await load(value); if (mine === run) text.value = got.name; }); watch(n, async (value, _old, onCleanup) => { const stop = new AbortController(); onCleanup(() => stop.abort()); const got = await load(value); text.value = got.name; });`,
  'an answer that is checked for something else': `watch(n, async (value) => { const got = await load(value); if (got.name === '' || got === null) return; /*!VIBE8720*/text.value = got.name; });`,
  'a module': `watch(n, async () => { text.value = (await import('./api.ts')).name; });`,
  'a wait without an answer': `watch(n, async (value) => { text.value = 'a'; await load(value); text.value = 'saved'; const got = await load(value); keep(got, got); }); watch(n, tick); watch(n, async (value) => { const old = 'a'; await load(value); text.value = old; }, { once: true });`,

  'a load by a prop in onMounted': `/*!VIBE8720*/onMounted(async () => { const got = await load(props.id); text.value = got.name; });`,
  'a load by a prop with then': `/*!VIBE8720*/onMounted(() => { load(props.id).then((got) => { text.value = got.name; }); });`,
  'a load that also follows the prop': `const get = async () => { const got = await load(props.id); text.value = got.name; }; onMounted(get); watch(() => props.id, tick);`,
  'a load of something else in onMounted': `onMounted(async () => { const got = await load(1); text.value = got.name; console.log(props.id); }); onMounted(async () => { await load(props.id); }); onMounted(tick); onMounted(outside); let none; onMounted(none);`,
};

const wrap = (script: string) => `<script setup lang="ts">
import { onMounted, onScopeDispose, onUnmounted, ref, useTemplateRef, watch, watchEffect } from '@usevibejs/ui';
import { bus, keep, later, load, outside, Worker } from './api.ts';
const props = defineProps<{ id: number }>();
const n = ref(0);
const text = ref('');
const box = useTemplateRef<HTMLElement>('box');
const tick = () => {};
${script}
</script>

<template>
<p ref="box">{{ n }}{{ text }}</p>
</template>
`;

const files = {
  'src/api.ts': `export const load = async (id: number) => ({ name: String(id) });
export const name = 'a';
export const keep = (a: unknown, b: unknown) => [a, b];
export const later = (f: () => unknown) => f;
export const outside = () => {};
export const bus = { addEventListener: () => {} };
export class Worker {}
`,
};

describe('in a component', () => {
  let results: Awaited<ReturnType<typeof runCases>>;
  beforeAll(async () => {
    results = await runCases('.vibe', cases, files, wrap);
  }, 60_000);
  it.each(Object.keys(cases))('%s', (title) => {
    const { reported, marked } = results(title);
    expect(reported).toEqual(marked);
  });
});

it('checks composables, and no code that lives as long as the page', async () => {
  const start = `window.addEventListener('resize', f); setInterval(f, 10); new WebSocket('/a');`;
  const { diagnostics } = await runOn({
    ...files,
    'src/main.ts': `const f = () => {};
${start}
export const boot = () => { ${start} };
export class Clock { start() { ${start} } }
`,
    'src/useSize.ts': `export function useSize() {
  const f = () => {};
  window.addEventListener('resize', f);
}
export const useClock = () => {
  const go = () => {
    setInterval(() => {}, 10);
  };
  go();
};
`,
  });
  expect(diagnostics.map((d) => [d.code, d.loc, d.message])).toEqual([
    [
      'VIBE8720',
      'src/useSize.ts:3:3',
      'Nothing removes this listener from `window`, so it still runs after the component is gone.',
    ],
    [
      'VIBE8720',
      'src/useSize.ts:7:5',
      'Nothing stops this interval, so it goes on after the component is gone, once more for each time that it was shown.',
    ],
  ]);
}, 60_000);

it('leaves onMounted() of a page to the router, which makes a new page for each path', async () => {
  const page = wrap(
    `onMounted(async () => { const got = await load(props.id); text.value = got.name; });`,
  );
  const { diagnostics } = await runOn({
    'ui/src/routes.ts': `import { defineRoutes } from '@usevibejs/ui/router';
export const routes = defineRoutes([{ path: '/a/:id', component: () => import('./A.vibe') }]);
`,
    'ui/src/A.vibe': page,
    'ui/src/B.vibe': page,
    'ui/src/api.ts': files['src/api.ts'],
    'tsconfig.json': '{ "extends": "./tsconfig.options.json", "include": ["ui"] }',
  });
  expect(diagnostics.map((d) => [d.code, d.file])).toEqual([['VIBE8720', 'ui/src/B.vibe']]);
}, 60_000);

const service = (body: string, decorator = '@Injectable()') =>
  `import { Injectable } from '@usevibejs/server';\n${decorator}\nexport class A {\n${body}\n}\nexport const use = Injectable;\n`;

it('reports an interval of a service that goes on after the app is closed', async () => {
  const { diagnostics } = await runOn({
    'src/dropped.ts': service('onModuleInit() { setInterval(() => {}, 10); }'),
    'src/kept.ts': service('timer = setInterval(() => {}, 10);'),
    'src/stopped.ts': service(
      'timer = setInterval(() => {}, 10); onModuleDestroy() { clearInterval(this.timer); }',
    ),
    'src/unref.ts': service('onModuleInit() { setInterval(() => {}, 10).unref(); }'),
    'src/plain.ts': service('timer = setInterval(() => {}, 10);', ''),
  });
  expect(diagnostics.map((d) => `${d.code} ${d.file}`)).toEqual([
    'VIBE8720 src/dropped.ts',
    'VIBE8720 src/kept.ts',
  ]);
}, 60_000);
