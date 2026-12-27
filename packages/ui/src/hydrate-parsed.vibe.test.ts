// @vitest-environment jsdom
// Hydration of HTML that the parser of the browser changes, and of state that differs.
import { createApp, hydrate, nextTick, type Component } from '@usevibejs/ui';
import { renderToStringAsync } from '@usevibejs/ui/server';
import { expect, test } from 'vitest';
import Branches from '../test/server/Branches.vibe';
import Rows from '../test/server/Rows.vibe';
import Text from '../test/server/Text.vibe';
import Toggles from '../test/server/Toggles.vibe';

/** An element with the HTML that a browser parses from the server render. */
async function serverRoot(component: Component, props = {}): Promise<HTMLElement> {
  const template = '<html><head></head><body><div id="app"></div></body></html>';
  const html = await renderToStringAsync(createApp(component, props), { template });
  return new DOMParser().parseFromString(html, 'text/html').querySelector<HTMLElement>('#app')!;
}

test.each(['a\r\nb', 'a\rb', 'a\nb'])('the text %j is kept', async (text) => {
  const root = await serverRoot(Text, { text });
  hydrate(createApp(Text, { text }), root);
  expect(root.querySelector('p')!.textContent).toBe(text);
  expect(root.querySelector('p')!.title).toBe(text);
});

test('a table without a tbody hydrates, and its rows follow the data', async () => {
  const root = await serverRoot(Rows);
  const rows = [...root.querySelectorAll('tr')];
  hydrate(createApp(Rows), root);
  root.querySelector('button')!.click();
  await nextTick();
  expect([...root.querySelectorAll('tr')].slice(0, 3)).toEqual(rows);
  expect([...root.querySelectorAll('td')].map((td) => td.textContent)).toEqual(['a', 'b', 'c']);
  expect([...root.querySelector('table')!.children].map((el) => el.localName)).toEqual([
    'caption',
    'tr',
    'tr',
    'tr',
    'tr',
    'tfoot',
  ]);
});

test('the class, style and display of the server follow the state of the browser', async () => {
  const root = await serverRoot(Toggles);
  hydrate(createApp(Toggles), root);
  const p = root.querySelector('p')!;
  const i = root.querySelector('i')!;
  const state = () => [p.className, p.style.cssText, i.style.display];
  expect(state()).toEqual(['own on', 'color: red; opacity: 1;', 'none']);
  root.querySelector('button')!.click();
  await nextTick();
  expect(state()).toEqual(['own', 'color: red;', 'flex']);
});

test.each([{ off: true }, { warn: true }])(
  'another branch or component than on the server is a mismatch: %j',
  async (props) => {
    const root = await serverRoot(Branches, props);
    const html = root.innerHTML;
    expect(() => hydrate(createApp(Branches), root)).toThrow('VIBE5307');
    expect(root.innerHTML).toBe(html);
    hydrate(createApp(Branches, props), root);
  },
);
