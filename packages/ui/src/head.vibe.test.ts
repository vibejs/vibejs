// @vitest-environment jsdom
// The title of the page, set by components compiled by the built vibe().
import { createApp, hydrate } from '@usevibejs/ui';
import { renderToStringAsync } from '@usevibejs/ui/server';
import { afterEach, expect, test } from 'vitest';
import Head from '../test/server/Head.vibe';

const template = '<html><head><title>App</title></head><body><div id="app"></div></body></html>';

afterEach(() => {
  document.head.textContent = '';
});

/** Every title of the page: the browser shows the first one. */
const titles = () => [...document.querySelectorAll('title')].map((title) => title.textContent);

test('useHead() sets the one title of the page, which comes back on unmount', () => {
  document.head.innerHTML = '<title>App</title>';
  const app = createApp(Head, { head: { title: 'Orders' } });
  app.mount(document.createElement('div'));
  expect(titles()).toEqual(['Orders']);
  app.unmount();
  expect(titles()).toEqual(['App']);
  expect(document.head.innerHTML).toBe('<title>App</title>');
});

test('the title of the template comes back when a server-rendered app unmounts', async () => {
  const app = createApp(Head, { head: { title: 'Orders' } });
  const html = await renderToStringAsync(app, { template });
  const page = new DOMParser().parseFromString(html, 'text/html');
  document.head.innerHTML = page.head.innerHTML;
  expect(titles()).toEqual(['Orders']);
  const client = createApp(Head, { head: { title: 'Orders' } });
  hydrate(client, page.querySelector('#app')!);
  expect(titles()).toEqual(['Orders']);
  client.unmount();
  expect(titles()).toEqual(['App']);
});
