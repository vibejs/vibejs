import { beforeAll, expect, it } from 'vitest';
import { runOn } from '../../test/rules.ts';

/** Templates, with `|` before each attribute name that the rule reports. */
const cases: Record<string, string> = {
  // The browser loads the page again.
  'a handler name': `<form @|submit="save"></form>`,
  'an event expression': `<form @|submit="save()"></form>`,
  'an arrow function without the event': `<form v-on:|submit='() => save()'></form>`,
  'another modifier': `<form class="a > b" @|submit.stop.once="save"></form>`,
  'a bound handler': `<form :|onSubmit="save" method="post"></form>`,
  'a form in a commented form': `<!-- <form @submit.prevent action="/x"> --><form @|submit="save"></form>`,
  'a button of a form without a submit handler': `<form><p><button @|click="save">a</button></p></form>`,
  'a submit button': `<form><button type="submit" @|click="save()">a</button></form>`,

  // Something prevents it, or can.
  'the modifier': `<form @submit.prevent="save"></form><form @submit.stop.prevent="save()"></form>`,
  'the modifier on a second listener': `<form @submit="save" @submit.prevent></form>`,
  'a second listener that can prevent it': `<form @submit.once="save" @submit="prevent"></form>`,
  'a handler that takes the event': `<form @submit="prevent"></form><form @submit="prevent($event)"></form>`,
  'a handler of a form library': `<form @submit="form.submit"></form>`,
  'a handler of any type': `<form @submit="untyped"></form>`,

  // The browser must send the form, or closes a dialog.
  'an action': `<form action="/x" @submit="save"></form><form :action="url" @submit="save"></form>`,
  'a dialog': `<form method="dialog" @submit="save"><button @click="save">a</button></form>`,
  'attributes that the rule cannot see': `<form v-bind="attrs" @submit="save"></form><form :method="url" @submit="save"></form>`,

  // The click submits nothing, or the form handles it.
  'other buttons': `<form><button type="button" @click="save">a</button><button :type="kind" @click="save">a</button><button form="other" @click="save">a</button></form><form id="other" />`,
  'a click that prevents it': `<form><button @click.prevent="save">a</button><button @click="prevent">a</button></form>`,
  'a button of a form with a submit handler': `<form @submit.prevent="save"><button @click="save">a</button></form><form v-on="{ submit: prevent }"><button @click="save">a</button></form>`,
  'a button outside a form': `<form></form><button @click="save">a</button>`,
  'other elements and events': `<div @submit="save" @click="save"></div><form @reset="save" @click="save"></form>`,
};

const titles = Object.keys(cases);
const page = (template: string) => `<script setup lang="ts">
import { ref } from '@usevibejs/ui';
const url = ref('post');
const kind = ref<'button' | 'submit'>('button');
const attrs: Record<string, unknown> = {};
const untyped: any = undefined;
const save = () => {};
const prevent = (event: Event) => event.preventDefault();
const form = { submit: async (event?: Event): Promise<void> => event?.preventDefault() };
</script>

<template>
  <section>${template}</section>
</template>
`;

let reported: { file: string; code: string; loc: string }[];
beforeAll(async () => {
  const files = titles.map((title, i) => [
    `src/case${i}.vibe`,
    page(
      cases[title]
        .replaceAll('|submit', 'submit')
        .replaceAll('|onSubmit', 'onSubmit')
        .replaceAll('|click', 'click'),
    ),
  ]);
  const { diagnostics } = await runOn({
    ...Object.fromEntries(files),
    'src/other.ts': `export const options = [String({ onSubmit: () => {} })];\n`,
  });
  reported = diagnostics;
}, 60_000);

it.each(titles)('VIBE8707: %s', (title) => {
  const file = `src/case${titles.indexOf(title)}.vibe`;
  const lines = page(cases[title]).split('\n');
  const line = lines.findIndex((text) => text.includes('<section>'));
  const marked = [...lines[line].matchAll(/\|/g)].map(
    ({ index }, i) => `${file}:${line + 1}:${index - i + 1}`,
  );
  expect(reported.filter((d) => d.file === file).map((d) => [d.code, d.loc])).toEqual(
    marked.map((loc) => ['VIBE8707', loc]),
  );
});

it('reports nothing in a .ts file', () => {
  expect(reported.filter((d) => d.file === 'src/other.ts')).toEqual([]);
});
