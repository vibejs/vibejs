// @vitest-environment jsdom
// Hydration of components compiled by the built vibe(), over HTML from the server render.
import { createApp, hydrate, nextTick } from '@usevibejs/ui';
import { renderToStringAsync } from '@usevibejs/ui/server';
import { expect, test } from 'vitest';
import Hooks from '../test/server/Hooks.vibe';

test('the hooks run once in the browser, after hydration', async () => {
  const hooks: string[] = [];
  const app = () => createApp(Hooks, { log: (hook: string) => hooks.push(hook) });
  const template = '<html><head></head><body><div id="app"></div></body></html>';
  const html = await renderToStringAsync(app(), { template });
  expect(hooks).toEqual([]);

  const root = document.createElement('div');
  root.innerHTML = new DOMParser()
    .parseFromString(html, 'text/html')
    .querySelector('#app')!.innerHTML;
  const p = root.querySelector('p')!;
  expect(p.textContent).toBe('0px');
  const client = app();
  hydrate(client, root);
  await nextTick();
  expect(hooks).toEqual(['beforeMount', 'mounted']);
  expect(root.querySelector('p')).toBe(p);
  expect(p.textContent).toBe(`${window.innerWidth}px`);
  client.unmount();
  expect(hooks).toEqual(['beforeMount', 'mounted', 'beforeUnmount', 'unmounted']);
});
