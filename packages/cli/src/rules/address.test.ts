import { expect, it } from 'vitest';
import { runOn } from '../../test/rules.ts';

const TSCONFIG = '{ "extends": "./tsconfig.options.json", "include": ["ui", "server"] }';
const component = (script: string, template: string) =>
  `<script setup lang="ts">\n${script}\n</script>\n\n<template>\n${template}\n</template>\n`;

/** The lines with a VIBE8703 for each file. */
async function linesOf(files: Record<string, string>): Promise<Record<string, number[]>> {
  const { diagnostics } = await runOn({ 'tsconfig.json': TSCONFIG, ...files });
  const lines: Record<string, number[]> = {};
  for (const { code, file, range } of diagnostics) {
    if (code === 'VIBE8703') (lines[file] ??= []).push(range.start.line + 1);
  }
  return lines;
}

const pictures = component(
  `const logo = 'x.png';`,
  `<img src="/there.png" />
<img src="/sub/there.png?v=1" />
<img src="/missing.png" />
<video src="/missing.mp4" poster="/missing.jpg"></video>
<img src="../assets/logo.svg" />
<img src="https://example.com/a.png" />
<img src="//example.com/a.png" />
<img src="data:image/png;base64,AAAA" />
<img :src="logo" />
<img src="/avatars/1" />
<img src="/uploads/1.png" />
<iframe src="/page.html"></iframe>
<img v-bind="{ src: '/missing.png' }" />
<img />`,
);
const publicFiles = {
  'ui/public/there.png': '',
  'ui/public/sub/there.png': '',
  'ui/src/assets/logo.svg': '',
};

it('reports a picture that the browser does not find', async () => {
  const server = { 'server/src/main.ts': `export const path = '/uploads';` };
  const files = { ...publicFiles, ...server, 'ui/src/pages/Page.vibe': pictures };
  expect(await linesOf(files)).toEqual({ 'ui/src/pages/Page.vibe': [8, 9, 9, 10] });
}, 60_000);

it('looks only at relative pictures when files can come from another place', async () => {
  const config = { 'ui/vite.config.ts': `export default { base: '/app/' };` };
  const files = { ...publicFiles, ...config, 'ui/src/pages/Page.vibe': pictures };
  expect(await linesOf(files)).toEqual({ 'ui/src/pages/Page.vibe': [10] });
}, 60_000);

const TEXTS = `import { ref } from '@usevibejs/ui';
declare const text: string;
declare const kind: 'a' | 'b';
declare const id: string;
declare const count: number;
declare const item: { title: string; id: string };
declare function made(): string;
const q = ref('');
const safe = encodeURIComponent(text);
const upper = text.trim();
export const urls = () => [
  \`/a?q=\${text}\`,
  \`/a?id=\${id}&title=\${item.title}\`,
  \`/a?q=\${q.value.trim()}\`,
  \`https://example.com/?a=1&q=\${upper}#top\`,
  \`/a?q=\${encodeURIComponent(text)}\`,
  \`/a?q=\${safe}\`,
  \`/a?kind=\${kind}&n=\${count}&id=\${item.id}\`,
  \`/a/\${text}\`,
  \`/a?\${text}\`,
  \`a = \${text}\`,
  \`/a?q=\${made()}\${text}\`,
  \`/a?q=\${text + text}\`,
  \`/a?q=\${item.title.slice(1)}\`,
];
`;

it('reports text in a query without encoding, in the code of the page', async () => {
  const files = { 'ui/src/urls.ts': TEXTS, 'server/src/urls.ts': TEXTS };
  expect(await linesOf(files)).toEqual({ 'ui/src/urls.ts': [12, 13, 14, 15] });
}, 60_000);

it('reports a value of the query that is taken as a string', async () => {
  const files = {
    'ui/src/Page.vibe': component(
      `import { computed } from '@usevibejs/ui';
import { useRoute } from '@usevibejs/ui/router';
const route = useRoute();
const q = computed(() => ((route.query.q as string) ?? '').trim());
const all = computed(() => route.query.q as string[]);
const one = computed(() => (typeof route.query.q === 'string' ? route.query.q : ''));
const query: { name: string | undefined } = { name: 'a' };
const name = query.name as string;
const other: { a: string | string[] } = { a: 'a' };
const a = other.a as string;
const page = computed(() => Number(route.query['page']! as string | undefined));`,
      `<p>{{ q }}{{ all }}{{ one }}{{ name }}{{ a }}{{ page }}</p>`,
    ),
  };
  expect(await linesOf(files)).toEqual({ 'ui/src/Page.vibe': [5, 12] });
}, 60_000);

it('says what the browser does and how to write it', async () => {
  const { diagnostics } = await runOn({
    'tsconfig.json': TSCONFIG,
    'ui/src/Page.vibe': component(
      `const { text } = defineProps<{ text: string }>();`,
      `<img src="./a.png" /><img src="/a.png" /><a :href="\`https://example.com/?q=\${text}\`">a</a>`,
    ),
  });
  const found = diagnostics.filter((d) => d.code === 'VIBE8703');
  expect(found.map((d) => d.message)).toEqual([
    'The build does not follow `./a.png` in a template, so the browser asks for it next to the address of the page and finds nothing.',
    'There is no file `/a.png` in `ui/public`, so the page shows a broken picture.',
    '`text` goes into the address as it is, so a `&`, `#`, `+` or `%` in it cuts or changes the value.',
  ]);
  expect(found[2].fixes?.[0]).toBe(
    'Write `${encodeURIComponent(text)}`, or give the router `{ query: { … } }`.',
  );
}, 60_000);
