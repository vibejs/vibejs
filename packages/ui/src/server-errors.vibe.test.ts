// @vitest-environment jsdom
// Hydration after an error of the server render, with components compiled by the built vibe().
import { createApp, hydrate, nextTick } from '@usevibejs/ui';
import { renderToStringAsync } from '@usevibejs/ui/server';
import { describe, expect, test } from 'vitest';
import Boundary from '../test/server/Boundary.vibe';

describe('a component whose error the server handled', () => {
  const template = '<html><head></head><body><div id="app"></div></body></html>';
  const serverRoot = async (fail: string) => {
    const app = createApp(Boundary, { fail, handled: true });
    const html = await renderToStringAsync(app, { template });
    return new DOMParser().parseFromString(html, 'text/html').querySelector('#app')!;
  };

  test.each(['setup', 'binding'])('in a %s is rendered by the browser', async (fail) => {
    const root = await serverRoot(fail);
    const end = root.querySelector('b');
    const client = createApp(Boundary, { handled: true });
    hydrate(client, root);
    expect(root.querySelector('b')).toBe(end);
    expect(root.textContent).toBe('chart 0end');
    root.querySelector('button')!.click();
    await nextTick();
    expect(root.textContent).toBe('chart 1clickedend');
    client.unmount();
    expect(root.childNodes).toHaveLength(0);
  });

  test.each(['setup', 'binding'])('in a %s can fail in the browser too', async (fail) => {
    const root = await serverRoot(fail);
    const client = createApp(Boundary, { fail, handled: true });
    hydrate(client, root);
    await nextTick();
    expect(root.textContent).toBe('no chartend');
    client.unmount();
  });
});
