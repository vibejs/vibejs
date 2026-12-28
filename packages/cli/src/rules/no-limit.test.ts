import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn, type RuleRun } from '../../test/rules.ts';
import { isSlow } from './no-limit.ts';

const server: Record<string, string> = {
  'a request without an end': `
    export async function load(init: RequestInit, request: Request, fetcher: typeof fetch, mine: Mine) {
      const options = { method: 'POST' };
      await /*!VIBE8716*/fetch('https://example.com');
      await /*!VIBE8716*/fetch('https://example.com', { headers: {} });
      await /*!VIBE8716*/globalThis.fetch('https://example.com', options);
      await fetch('https://example.com', { signal: AbortSignal.timeout(5000) });
      await fetch('https://example.com', { ...options });
      await fetch('https://example.com', init);
      await fetch(request);
      await fetcher('https://example.com', init);
      await mine.fetch('https://example.com');
    }
    interface Mine { fetch(url: string): Promise<void> }`,
  'a number out of a schema': `
    export const all = [
      v.pipe(v.string(), /*!VIBE8716*/v.transform(Number)),
      v.pipe(v.string(), v.trim(), /*!VIBE8716*/v.transform((text) => parseInt(text, 10))),
      v.optional(v.pipe(v.string(), /*!VIBE8716*/v.transform((text) => +text)), '1'),
      /*!VIBE8716*/z.string().transform(Number),
      /*!VIBE8716*/z.string().trim().transform((text) => Number.parseFloat(text)),
      v.pipe(v.string(), v.digits(), v.transform(Number)),
      v.pipe(v.string(), v.transform(Number), v.minValue(1)),
      v.pipe(v.string(), v.transform((text) => text.length)),
      v.pipe(v.string(), v.transform((text) => { return Number(text); })),
      v.pipe(v.picklist(['1', '2']), v.transform(Number)),
      z.string().regex(/^\\d+$/).transform(Number),
      z.string().transform(Number).pipe(z.number()),
      z.boolean().transform(Number),
      transform(Number),
      v.transform(Number),
      v.other(v.string(), v.transform(Number)),
      v.pipe(v.string(), v.transform()),
      v.pipe(text, v.transform(Number)),
    ];
    declare const text: any;
    declare function transform(f: unknown): unknown;`,
  'a slow pattern': `
    export const all = [/*!VIBE8716*//^(\\w+\\s?)*$/, /^\\w+(?:\\s\\w+)*$/, /^[a-z]+$/i];`,
};

const page: Record<string, string> = {
  'a number from the address': `
    const size = computed(() => /*!VIBE8716*/Number(route.query.size ?? 10));
    const page = /*!VIBE8716*/parseInt(route.params.page as string, 10);
    const raw = new URLSearchParams(location.search);
    const from = ref(/*!VIBE8716*/+(raw.get('from') ?? 0));
    const a = Number(route.query.a);
    const b = computed(() => Number(route.query.b));
    const c = Number(route.query.c) || 1;
    const d = Number(route.query.d);
    const { e } = { e: Number(route.query.e) };
    const f = Number('5');
    const g = Number();
    const h = Number(h2());
    function h2(): string { return String(h); }
    const shown = computed(() => [Number.isNaN(a), b.value > 0 ? b.value : 1, [10, 20].includes(d)]);`,
  'a sum with a text of the address': `
    const next = computed(() => /*!VIBE8716*/String(route.query.page ?? '1') + 1);
    const more = (n: number) => /*!VIBE8716*/n + (route.query.page as string);
    const text = computed(() => 'Page ' + String(route.query.page) + '.');
    const right = computed(() => Number(route.query.page) + 1);
    const label = (n: number) => 'n' + n;
    const loop: number = 1 + (() => loop)();`,
};

let ts: Awaited<ReturnType<typeof runCases>>;
let vibe: typeof ts;
beforeAll(async () => {
  ts = await runCases(
    '.ts',
    server,
    {
      'src/valibot.d.ts': `declare module 'valibot' {
  export const other: any, string: any, trim: any, digits: any, optional: any, pipe: any, minValue: any, picklist: any;
  export function transform(f: (text: string) => unknown): unknown;
}`,
    },
    (source) => `import * as v from 'valibot';
import { z } from 'zod';
import type { App } from '@usevibejs/server';
export type A = App;
export { v, z };
${source}
`,
  );
  vibe = await runCases(
    '.vibe',
    page,
    {},
    (source) => `<script setup lang="ts">
import { computed, ref } from '@usevibejs/ui';
import { useRoute } from '@usevibejs/ui/router';
const route = useRoute();
${source}
</script>

<template><p /></template>
`,
  );
}, 60_000);

const line = (code: string) => `import { z } from 'zod';
// vibe-allow VIBE8716: ${code}
export const Text = z.string();
`;

describe('VIBE8716', () => {
  it.each(Object.keys(server))('on the server: %s', (title) => {
    const { reported, marked } = ts(title);
    expect(reported).toEqual(marked);
  });

  it.each(Object.keys(page))('in a page: %s', (title) => {
    const { reported, marked } = vibe(title);
    expect(reported.filter((r) => r.startsWith('VIBE8716'))).toEqual(marked);
  });

  it('leaves a script for the developer alone', async () => {
    const { diagnostics } = await runOn({
      'src/a.ts': `export const a = () => fetch('https://a.example');`,
    });
    expect(diagnostics).toEqual([]);
  });

  it('accepts an exception in a schema, which can be for the contract', async () => {
    const other = `// vibe-allow VIBE8716: nothing here\nexport const a = 1;\n`;
    const run: RuleRun = await runOn({ 'src/a.ts': line('an archive'), 'src/b.ts': other });
    expect(run.diagnostics.map((d) => `${d.code} ${d.loc}`)).toEqual(['VIBE8791 src/b.ts:1:1']);
  });
});

it.each([
  ['^(a+)+$', true],
  ['^(?:[a-z0-9]+-?)+$', true],
  ['^(?<word>\\w+\\s*)*;', true],
  ['^(a*b?)+c', true],
  ['^(?:\\w+){2,}$', true],
  ['(a+)+', false],
  ['^(a|b)+$', false],
  ['^(?:\\w+,)+$', false],
  ['^(\\d{1,3}\\.)*$', false],
  ['^(?:a?b)*$', false],
])('isSlow(%s) is %s', (pattern, slow) => {
  expect(isSlow(pattern)).toBe(slow);
});
