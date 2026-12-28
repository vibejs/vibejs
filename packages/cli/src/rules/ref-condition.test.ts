import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

const STATE = `
import { ref, type Ref } from '@usevibejs/ui';
export const isOpen = ref(false);
export interface Tab { open: Ref<boolean>; title: string }
export const tabs: Tab[] = [];
`;

const script: Record<string, string> = {
  // The outcome does not depend on the value of the ref.
  'an if': `() => { if (/*!VIBE8708*/users.loading) return; }`,
  loops: `() => {
    while (/*!VIBE8708*/users.loading) break;
    do break; while (/*!VIBE8708*/isOpen);
    for (; /*!VIBE8708*/tabs[0].open; ) break;
  }`,
  operators: `() => [
    !/*!VIBE8708*/users.loading,
    !!/*!VIBE8708*/isOpen,
    /*!VIBE8708*/users.loading && 1,
    /*!VIBE8708*/users.loading || 1,
    /*!VIBE8708*/users.data ?? 1,
    /*!VIBE8708*/users.loading ? 1 : 2,
    Boolean(/*!VIBE8708*/users.loading),
  ]`,
  'a comparison with null or undefined': `() => [
    /*!VIBE8708*/users.data === null,
    /*!VIBE8708*/users.data != undefined,
    null !== /*!VIBE8708*/users.error,
    undefined == /*!VIBE8708*/users.error,
  ]`,
  'parts of a condition, each once': `(a: boolean) => {
    if (a && (/*!VIBE8708*/users.loading || !/*!VIBE8708*/isOpen)) return;
    if (a ? /*!VIBE8708*/users.loading : /*!VIBE8708*/isOpen) return;
  }`,
  'every kind of ref': `(p: { model: ModelRef<string>; either: Ref<number> | ComputedRef<number> }) => {
    const twice = computed(() => 2);
    const el = useTemplateRef<HTMLElement>('el');
    const same: Readonly<Ref<boolean>> = isOpen;
    return [!/*!VIBE8708*/twice, !/*!VIBE8708*/el, !/*!VIBE8708*/same, !/*!VIBE8708*/p.model, !/*!VIBE8708*/p.either];
  }`,
  'a callback that filters': `() => tabs.filter((tab) => /*!VIBE8708*/tab.open)`,

  // The outcome depends on a value.
  'the value of a ref': `() => [!users.loading.value, isOpen.value && 1, users.data.value ?? 1, !unref(isOpen)]`,
  'a ref that can be missing': `(a?: Ref<boolean>, b?: { c: Ref<boolean> } | null) => {
    if (a) return a.value;
    return b?.c ? b.c.value : a === undefined;
  }`,
  'a value or a ref': `(a: MaybeRef<boolean>, b: any) => (isRef(a) ? a.value : a) || (a ? 1 : 2) || !b`,
  'a ref unwrapped by reactive': `() => { const state = reactive({ isOpen }); return state.isOpen ? 1 : 2; }`,
  'other expressions': `() => {
    for (;;) break;
    (isOpen);
    const all = [isOpen, users.loading];
    return [all.map((r) => r), -1, 1 + 1, tabs.filter(Boolean), tabs.find((t) => t.title), tabs.some((t) => { return t.title; }), Boolean(), isOpen === users.loading, { class: { a: isOpen } }];
  }`,
};

const template: Record<string, string> = {
  'v-if and v-else-if': `<p v-if="/*!VIBE8708*/users.loading">a</p><p v-else-if="!/*!VIBE8708*/users.data">b</p>`,
  'v-show': `<p v-show="/*!VIBE8708*/users.loading">a</p>`,
  'an interpolation': `<p>{{ /*!VIBE8708*/users.loading ? 'a' : 'b' }}</p>`,
  'the object of a class': `<p :class="{ a: /*!VIBE8708*/users.loading, b: loading }">a</p>`,
  'nested classes': `<p :class="['x', join({ a: /*!VIBE8708*/users.loading }), loading && { b: /*!VIBE8708*/users.loading }]">a</p>`,
  'an item of a loop': `<p v-for="tab in tabs" :key="tab.title"><b v-if="/*!VIBE8708*/tab.open">a</b></p>`,

  'refs that the template unwraps': `<p v-if="loading" v-show="isOpen" :class="{ a: isOpen, isOpen }">{{ !isOpen }}{{ list.length ? 1 : 2 }}</p>`,
  'a value that is not a condition': `<p>{{ users.loading }}</p><p :title="String(users.loading)" :style="{ color: 'red' }" @click="() => String({ a: users.loading })">a</p>`,
};

let ts: Awaited<ReturnType<typeof runCases>>;
let vibe: typeof ts;
beforeAll(async () => {
  const files = { 'src/state.ts': STATE };
  ts = await runCases(
    '.ts',
    script,
    files,
    (
      source,
    ) => `import { computed, isRef, reactive, unref, useAsync, useTemplateRef } from '@usevibejs/ui';
import type { ComputedRef, MaybeRef, ModelRef, Ref } from '@usevibejs/ui';
import { isOpen, tabs } from './state.ts';
const users = useAsync(async () => ['a']);
export const run = ${source};
`,
  );
  vibe = await runCases(
    '.vibe',
    template,
    files,
    (source) => `<script setup lang="ts">
import { useAsync } from '@usevibejs/ui';
import { isOpen, tabs } from './state.ts';
const users = useAsync(async () => ['a']);
const { data: list, loading } = users;
const join = (classes: Record<string, unknown>) => Object.keys(classes).join(' ');
</script>

<template>
  <div>${source}</div>
</template>
`,
  );
}, 60_000);

describe('VIBE8708 in script', () => {
  it.each(Object.keys(script))('%s', (title) => {
    const { reported, marked } = ts(title);
    expect(reported.toSorted()).toEqual(marked.toSorted());
  });
});

describe('VIBE8708 in a template', () => {
  it.each(Object.keys(template))('%s', (title) => {
    const { reported, marked } = vibe(title);
    expect(reported.toSorted()).toEqual(marked.toSorted());
  });
});

it('names the expression in the message and the fix', { timeout: 60_000 }, async () => {
  const { diagnostics } = await runOn({
    'src/state.ts': `${STATE}export const label = isOpen ? 'open' : 'closed';\n`,
  });
  expect(diagnostics).toEqual([
    expect.objectContaining({
      code: 'VIBE8708',
      loc: 'src/state.ts:6:22',
      message:
        '`isOpen` is a ref object, not its value, so a condition on it always has the same result.',
      fixes: expect.arrayContaining(['Read the value: `isOpen.value`.']),
    }),
  ]);
});
