import { beforeAll, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

/** A component: its script, and its template after `---`. */
const cases: Record<string, string> = {
  'a prop that nobody reads': `defineProps<{ title: string; /*!VIBE8721*/hint?: string }>(); --- <p>{{ title }}</p>`,
  'a prop with a variable': `const props = defineProps<{ title: string; /*!VIBE8721*/hint?: string; /*!VIBE8721*/'data-a'?: string }>(); --- <p>{{ props.title }}</p>`,
  'a prop that the pattern leaves out': `const { title: name, 'data-b': b } = defineProps<{ title: string; 'data-b': string; /*!VIBE8721*/hint?: string }>(); --- <p>{{ name }}{{ b }}</p>`,
  'a prop in an interface': `interface Props extends Base { title: string; /*!VIBE8721*/hint?: string } defineProps<Props>(); --- <p>{{ title }}</p>`,
  'a prop in a type': `type Own = { title: string; /*!VIBE8721*/hint?: string }; type Props = Own & Base; const props = defineProps<Props>(); --- <p>{{ props.title }}</p>`,
  'a prop with the name of a key': `const props = defineProps<{ title: string; /*!VIBE8721*/hint?: string }>(); const other = { hint: 'a' }; console.log(other.hint); --- <p>{{ props.title }}</p>`,
  'props that are read': `const props = defineProps<{ title: string; size: 'a' | 'b'; open?: boolean; label: string; kind: string; 'aria-label'?: string }>(); const { label } = props; const sizes = { a: 1, b: 2 }; const f = () => props.open; --- <p :class="sizes[props.size]" :title="title" @click="f" :data-kind="kind" :aria-label="props['aria-label']">{{ label }}</p>`,
  'props that are handed on': `const props = defineProps<{ title: string; hint?: string }>(); --- <p v-bind="props">a</p>`,
  'props that a function gets': `const props = defineProps<{ title: string; hint?: string }>(); const all = toRefs(props); --- <p>{{ all.title }}</p>`,
  'the rest of the props': `const { title, ...rest } = defineProps<{ title: string; hint?: string }>(); --- <p v-bind="rest">{{ title }}</p>`,
  'the rest of a variable': `const props = defineProps<{ title: string; hint?: string }>(); const { title, ...rest } = props; --- <p v-bind="rest">{{ title }}</p>`,
  'all props in the template': `defineProps<{ title: string; hint?: string }>(); --- <p v-bind="$props">a</p>`,
  'types from another file': `defineProps<Base>(); defineEmits<Events>(); --- <p>a</p>`,
  'props without a type': `defineProps(); --- <p>a</p>`,
  'props of two kinds': `type Kind = { a: string } | { b: string }; defineProps<Kind>(); --- <p>a</p>`,
  'props as an object': `const props = defineProps<Record<string, string>>(); --- <p>a</p>`,

  'an event that is never emitted': `const emit = defineEmits<{ save: [id: string]; /*!VIBE8721*/remove: []; /*!VIBE8721*/'row-open': [] }>(); --- <a @click="emit('save', 'a')">a</a>`,
  'events that nobody can emit': `defineEmits<{ /*!VIBE8721*/save: [] }>(); --- <p>a</p>`,
  'events that are emitted': `const emit = defineEmits<{ save: []; remove: []; close: [] }>(); const close = () => emit('close'); --- <a @click="$emit('save')" @blur="emit('remove')" @focus="close">a</a>`,
  'an event with a name that is not known': `const emit = defineEmits<{ save: []; remove: [] }>(); const go = (name: 'save' | 'remove') => name === 'save' ? emit(name) : emit(name); --- <a @click="go('save')">a</a>`,
  'emit for another function': `const emit = defineEmits<{ save: []; remove: [] }>(); useThing(emit); --- <p>a</p>`,
  'events as functions': `const emit = defineEmits<{ (e: 'save'): void }>(); --- <p>a</p>`,
};

const wrap = (source: string) => {
  const [script, template] = source.split(' --- ');
  return `<script setup lang="ts">
import { toRefs } from '@usevibejs/ui';
import { useThing, type Base, type Events } from './thing.ts';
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
      'src/thing.ts': `export interface Base { far?: string }
export type Events = { far: [] };
export const useThing = (emit: unknown) => emit;
`,
    },
    wrap,
  );
}, 60_000);

it.each(Object.keys(cases))('%s', (title) => {
  const { reported, marked } = results(title);
  expect(reported).toEqual(marked);
});

it('says what the parent gets', async () => {
  const { diagnostics } = await runOn({
    'src/Row.vibe': `<script setup lang="ts">
defineProps<{ busy?: boolean }>();
defineEmits<{ open: [] }>();
</script>

<template><p>a</p></template>
`,
  });
  expect(diagnostics.map((d) => d.code)).toEqual(['VIBE8721', 'VIBE8721']);
  expect(diagnostics.map((d) => [d.loc, d.message])).toEqual([
    [
      'src/Row.vibe:2:15',
      'Nothing in this component reads the prop `busy`, so a parent that passes it changes nothing.',
    ],
    [
      'src/Row.vibe:3:15',
      'Nothing in this component emits `open`, so a parent that listens to it waits for ever.',
    ],
  ]);
}, 60_000);
