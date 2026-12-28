import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

const server: Record<string, string> = {
  'an answer that its own catch takes': `
    export function a(ctx: Ctx<typeof items.get>) {
      try {
        if (ctx.params.id === '') /*!VIBE8718*/ctx.fail('MISSING');
        return 'a';
      } catch (error) {
        ctx.log.error('failed', { error });
        console.error(error);
        throw new HttpError(500, 'FAILED');
      }
    }
    export function b(id: string) {
      try {
        if (!id) /*!VIBE8718*/throw new HttpError(404, 'MISSING');
        return id;
      } catch {
        return undefined;
      }
    }`,
  'an answer that gets through': `
    export function a(ctx: Ctx<typeof items.get>) {
      try { ctx.fail('MISSING'); } catch (error) { if (ctx.ip) throw error; }
      try { ctx.fail('MISSING'); } catch (error) { return error; }
      try { ctx.fail('MISSING'); } catch (error) { if (error instanceof HttpError) ctx.fail('MISSING'); }
      try { ctx.fail('MISSING'); } catch (error) { answer(error); }
      try { ctx.fail('MISSING'); } finally { ctx.log.info('done'); }
      try { parse(); } catch { ctx.fail('MISSING'); }
      try { parse(() => ctx.fail('MISSING')); } catch { return ''; }
      try { mine.fail('MISSING'); throw new Error('no'); } catch { return ''; }
      try { try { ctx.fail('MISSING'); } catch (error) { throw error; } } catch { return ''; }
      return '';
    }
    declare function answer(error: unknown): void;
    declare function parse(f?: () => void): void;
    declare const mine: { fail(code: string): void };`,
  'an async function for forEach()': `
    export function a(list: string[], save: (x: string) => Promise<void>, own: { forEach(f: () => Promise<void>): void }) {
      /*!VIBE8718*/list.forEach(async (x) => { await save(x); });
      /*!VIBE8718*/new Set(list).forEach(save);
      list.forEach((x) => void save(x));
      list.forEach((x) => { x.trim(); });
      own.forEach(async () => {});
      (list as any).forEach();
      list.forEach(undefined as never);
      list.forEach(parseFloat);
      return Promise.all(list.map(async (x) => save(x)));
    }`,
  'an answer whose status nobody reads': `
    export async function a(url: string, given: Response) {
      const signal = AbortSignal.timeout(1);
      const one = await fetch(url, { signal });
      const two = await fetch(url, { signal }).catch(() => { throw new Error('no'); });
      const three = await fetch(url, { signal });
      const four = await fetch(url, { signal });
      const text = await fetch(url, { signal }).then((r) => /*!VIBE8718*/r.text());
      const fine = await fetch(url, { signal }).then((r) => { if (!r.ok) throw new Error('no'); return r.text(); });
      if (four.status === 404) return undefined;
      check(three);
      const other = { json: () => 1 };
      other.json();
      missing.json();
      [three][0].text();
      (await load()).json();
      const same = await load();
      same.json();
      for (const { json } of [other]) json();
      [other].map((o) => o.json());
      [other].map(({ json }) => json);
      return [/*!VIBE8718*/one.json(), /*!VIBE8718*/two.json(), three.json(), four.json(), /*!VIBE8718*/(await fetch(url, { signal })).json(), given.json(), text, fine];
    }
    declare function check(res: Response): void;
    declare function load(): Promise<Response>;`,
};

const page: Record<string, string> = {
  'a hook that ends the error': `
    /*!VIBE8718*/onErrorCaptured(() => { crashed.value = true; return false; });
    /*!VIBE8718*/onErrorCaptured((error) => { crashed.value = true; return false; });
    /*!VIBE8718*/onErrorCaptured(() => false);
    /*!VIBE8718*/onErrorCaptured(stop);
    /*!VIBE8718*/onErrorCaptured(stopToo);
    function stop() { return false; }
    const stopToo = () => { if (crashed.value) return false; };`,
  'a hook that hands it on': `
    onErrorCaptured((error) => { reportError(error); return false; });
    onErrorCaptured(({ message }) => { text.value = message; return false; });
    onErrorCaptured(() => { crashed.value = true; });
    onErrorCaptured(() => { [1].filter(() => { return false; }); });
    onErrorCaptured(given.hook);
    declare const given: { hook: () => false };`,
  'the body of an answer': `
    async function load() {
      const res = await fetch('/api/health');
      crashed.value = await /*!VIBE8718*/res.json();
    }`,
};

let ts: Awaited<ReturnType<typeof runCases>>;
let vibe: typeof ts;
beforeAll(async () => {
  ts = await runCases(
    '.ts',
    server,
    {
      'src/items.contract.ts': `import { defineContract, get } from '@usevibejs/contract';
import { z } from 'zod';
export const items = defineContract('/items', {
  get: get('/:id', { access: 'public', params: z.object({ id: z.string() }), errors: { MISSING: 404 } }),
});`,
    },
    (source) => `import { HttpError, type Ctx } from '@usevibejs/server';
import { items } from './items.contract.ts';
export { HttpError, items };
export type All = Ctx<typeof items.get>;
${source}
`,
  );
  vibe = await runCases(
    '.vibe',
    page,
    {},
    (source) => `<script setup lang="ts">
import { onErrorCaptured, ref } from '@usevibejs/ui';
const crashed = ref(false);
const text = ref('');
${source}
</script>

<template><p>{{ crashed }}{{ text }}</p></template>
`,
  );
}, 60_000);

describe('VIBE8718', () => {
  it.each(Object.keys(server))('on the server: %s', (title) => {
    const { reported, marked } = ts(title);
    expect(reported.filter((r) => r.startsWith('VIBE8718'))).toEqual(marked);
  });

  it.each(Object.keys(page))('in a page: %s', (title) => {
    const { reported, marked } = vibe(title);
    expect(reported.filter((r) => r.startsWith('VIBE8718'))).toEqual(marked);
  });

  it('leaves a script for the developer alone', async () => {
    const code = `export const a = async () => (await fetch('http://localhost')).json();
export function b(id: string) { try { if (!id) throw new HttpError(404); } catch { return id; } }
class HttpError extends Error { constructor(readonly status: number) { super(); } }`;
    expect((await runOn({ 'src/a.ts': code })).diagnostics).toEqual([]);
  });
});
