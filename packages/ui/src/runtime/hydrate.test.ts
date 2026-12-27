import { isVibeError } from '@usevibejs/errors';
import { describe, expect, test } from 'vitest';
import { Card } from '../../test/abi/Card.ts';
import { List } from '../../test/abi/List.ts';
import { Provide } from '../../test/abi/Provide.ts';
import { thrownCode } from '../../test/codes.ts';
import type { ComponentDef } from '../internal.ts';
import { ref } from '../reactivity/ref.ts';
import { createApp, type App } from './app.ts';
import { createIf, enter, insert } from './block.ts';
import { createComponent, createDynamicComponent } from './component.ts';
import { child, nthChild, setText, template, txt } from './dom.ts';
import { renderToString, renderToStringAsync } from '../server.ts';
import { hydrate, hydrateAsync } from './hydrate.ts';
import { RouterLink, RouterView } from '../router/components.ts';
import { createMemoryHistory } from '../router/history.ts';
import { createRouter } from '../router/router.ts';
import {
  claimHydrationNode,
  enterHydrationRange,
  hydrationFailed,
  startHydration,
  stopHydration,
} from './hydrateState.ts';
import { renderEffect } from './renderEffect.ts';
import { onErrorCaptured } from './lifecycle.ts';
import { nextTick } from './scheduler.ts';
import { applyVShow } from './vModel.ts';

/** A root whose text is `read()`. The compiler emits this shape: one template, then `setText`. */
function paragraph(read: () => string): ComponentDef {
  const view = template('<p> </p>');
  return {
    render: () => {
      const el = view();
      renderEffect(() => setText(txt(el), read()));
      return el;
    },
  };
}

/** An app whose router shows the `home` paragraph. */
function homeApp(): ReturnType<typeof createApp> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: paragraph(() => 'home') }],
  });
  return createApp(RouterView).use(router);
}

/** The VIBE code of a rejected `hydrateAsync`, if it rejects with one. */
async function rejectedHydrate(
  app: ReturnType<typeof createApp>,
  host: Element,
): Promise<string | undefined> {
  try {
    await hydrateAsync(app, host);
  } catch (error) {
    if (isVibeError(error)) return error.code;
  }
  return undefined;
}

describe('hydrate', () => {
  test('reuses the server node when the text matches', async () => {
    const text = ref('Hi');
    const host = document.createElement('div');
    host.innerHTML = '<p>Hi</p>';
    const node = host.firstChild;
    hydrate(createApp(paragraph(() => text.value)), host);
    expect(host.firstChild).toBe(node);
    expect(host.innerHTML).toBe('<p>Hi</p>');
    text.value = 'Yo';
    await nextTick();
    expect(host.textContent).toBe('Yo');
  });

  test('throws VIBE5307 and keeps the server text when the text differs', () => {
    const host = document.createElement('div');
    host.innerHTML = '<p>Hi</p>';
    expect(thrownCode(() => hydrate(createApp(paragraph(() => 'Bye')), host))).toBe('VIBE5307');
    expect(host.innerHTML).toBe('<p>Hi</p>');
  });

  test('throws VIBE5307 when the server tag is different', () => {
    const host = document.createElement('div');
    host.innerHTML = '<div>Hi</div>';
    expect(thrownCode(() => hydrate(createApp(paragraph(() => 'Hi')), host))).toBe('VIBE5307');
    expect(host.innerHTML).toBe('<div>Hi</div>');
  });

  test('throws VIBE5307 when the container is empty', () => {
    const host = document.createElement('div');
    expect(thrownCode(() => hydrate(createApp(paragraph(() => 'Hi')), host))).toBe('VIBE5307');
    expect(host.innerHTML).toBe('');
  });

  test('throws VIBE5308 when the app is already mounted', () => {
    const host = document.createElement('div');
    host.innerHTML = '<p>Hi</p>';
    const app = createApp(paragraph(() => 'Hi'));
    app.mount(document.createElement('div'));
    expect(thrownCode(() => hydrate(app, host))).toBe('VIBE5308');
    expect(host.innerHTML).toBe('<p>Hi</p>');
  });

  test('mount still replaces the container', () => {
    const host = document.createElement('div');
    host.innerHTML = '<p>Hi</p>';
    createApp(paragraph(() => 'Hi')).mount(host);
    expect(host.innerHTML).toBe('<p>Hi</p>');
    expect(host.firstChild).toBeInstanceOf(HTMLParagraphElement);
  });

  test('hydrateAsync reuses the route the server rendered', async () => {
    const html = await renderToStringAsync(homeApp());
    const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
    const host = document.createElement('div');
    host.innerHTML = body;
    const node = host.querySelector('p');
    await hydrateAsync(homeApp(), host);
    expect(host.querySelector('p')).toBe(node);
    expect(host.textContent).toBe('home');
  });

  test('hydrateAsync takes the selector of the template container the server filled', async () => {
    const html = await renderToStringAsync(homeApp(), {
      template: '<html><head></head><body><div id="app"></div></body></html>',
    });
    const host = new DOMParser().parseFromString(html, 'text/html').querySelector('#app')!;
    document.body.append(document.importNode(host, true));
    const node = document.querySelector('#app p');
    await hydrateAsync(homeApp(), '#app');
    expect(document.querySelector('#app p')).toBe(node);
    expect(thrownCode(() => hydrate(homeApp(), '#none'))).toBe('VIBE5303');
    document.querySelector('#app')!.remove();
  });

  test('hydrateAsync throws VIBE5307 and keeps the server text', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: paragraph(() => 'home') }],
    });
    const host = document.createElement('div');
    host.innerHTML = '<p>other</p>';
    expect(await rejectedHydrate(createApp(RouterView).use(router), host)).toBe('VIBE5307');
    expect(host.innerHTML).toBe('<p>other</p>');
  });

  test('hydrateAsync throws VIBE5308 before a navigation that never settles', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: paragraph(() => 'home') }],
    });
    let release: (() => void) | undefined;
    router.beforeEach(
      () =>
        new Promise<void>((done) => {
          release = done;
        }),
    );
    const host = document.createElement('div');
    host.innerHTML = '<p>home</p>';
    const app = createApp(RouterView).use(router);
    app.mount(document.createElement('div'));
    expect(await rejectedHydrate(app, host)).toBe('VIBE5308');
    expect(host.innerHTML).toBe('<p>home</p>');
    release?.();
    app.unmount();
  });

  test('claimHydrationNode misses when hydration has not started', () => {
    expect(claimHydrationNode('P')).toBeUndefined();
    expect(hydrationFailed()).toBe(true);
    stopHydration();
    expect(hydrationFailed()).toBe(false);
  });
});

/** The body of a server-rendered document. */
const bodyOf = (html: string): string =>
  html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));

/** A host filled with what the server renders for `make()`. */
function serverHost(make: () => App): HTMLDivElement {
  const host = document.createElement('div');
  host.innerHTML = bodyOf(renderToString(make()));
  return host;
}

/** Every node under `host`, in document order. */
const nodesOf = (host: Node): Node[] => {
  const nodes: Node[] = [];
  const walker = document.createTreeWalker(host);
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
};

const entries = [
  { id: 1, label: 'one', done: false },
  { id: 2, label: 'two', done: true },
];

const listApp = (): App => createApp(List, { title: 'Todo', items: entries });

describe('hydrate nested blocks', () => {
  test('marks where inserted content starts and ends in the server HTML', () => {
    const host = serverHost(() => createApp(List, { title: 'Todo', items: entries }));
    expect(host.querySelector('section')!.innerHTML).toMatch(
      /^<h2>Todo<\/h2><input value=""><!--\[--><ul><!--\[--><li/,
    );
  });

  test('keeps every server node of a v-if, a v-for and child components', async () => {
    const host = serverHost(() => createApp(List, { title: 'Todo', items: entries }));
    const before = nodesOf(host);
    hydrate(createApp(List, { title: 'Todo', items: entries }), host);
    expect(nodesOf(host)).toEqual(before);
    expect(nodesOf(host).every((node, i) => node === before[i])).toBe(true);
    const input = host.querySelector('input')!;
    input.value = 'none';
    input.dispatchEvent(new Event('input'));
    await nextTick();
    expect(host.querySelector('ul')).toBeNull();
    expect(host.textContent).toContain('Nothing');
    input.value = 'tw';
    input.dispatchEvent(new Event('input'));
    await nextTick();
    expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['1. two']);
  });

  test('keeps the server nodes of slots, their fallback text and sibling components', () => {
    const card = serverHost(() => createApp(Card));
    const text = card.querySelector('header')!.firstChild!.nextSibling;
    hydrate(createApp(Card), card);
    expect(card.querySelector('header')!.firstChild!.nextSibling).toBe(text);
    const provide = serverHost(() => createApp(Provide));
    const before = nodesOf(provide);
    hydrate(createApp(Provide), provide);
    expect(nodesOf(provide).every((node, i) => node === before[i])).toBe(true);
  });

  test('keeps the link of a routed page and follows it', async () => {
    const nav = template('<nav><!----></nav>');
    const label = template('<span>B</span>');
    const page: ComponentDef = {
      render: () => {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the template root is an element
        const n0 = nav() as Element;
        const a0 = child(n0);
        enter(n0, a0);
        insert(createComponent(RouterLink, { to: () => '/b' }, { default: () => label() }), n0, a0);
        return n0;
      },
    };
    const make = () =>
      createApp(RouterView).use(
        createRouter({
          history: createMemoryHistory(),
          routes: [
            { path: '/', component: page },
            { path: '/b', component: paragraph(() => 'b') },
          ],
        }),
      );
    const host = document.createElement('div');
    host.innerHTML = bodyOf(await renderToStringAsync(make()));
    const link = host.querySelector('a');
    await hydrateAsync(make(), host);
    expect(host.querySelector('a')).toBe(link);
    link!.click();
    await new Promise((done) => setTimeout(done));
    expect(host.textContent).toBe('b');
  });

  test('creates the text node the server wrote nothing for', () => {
    const word = template(' ');
    const para = template('<p> </p>');
    const def: ComponentDef = {
      render: () => {
        const n0 = word();
        const n1 = para();
        const x1 = txt(n1);
        renderEffect(() => setText(n0, ''));
        renderEffect(() => setText(x1, ''));
        return [n0, n1];
      },
    };
    const host = serverHost(() => createApp(def));
    expect(host.innerHTML).toBe('<p></p>');
    hydrate(createApp(def), host);
    expect(host.innerHTML).toBe('<p></p>');
    expect(host.firstChild).toBeInstanceOf(Text);
    expect(host.querySelector('p')!.firstChild).toBeInstanceOf(Text);
  });

  test('renders a component anew whose error an ancestor handled on the server', () => {
    let fail = true;
    const main = template('<main><!----></main>');
    const child$ = paragraph(() => 'child');
    const parent: ComponentDef = {
      setup: () => onErrorCaptured(() => false),
      render: () => {
        const el = main();
        const anchor = child(el);
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the template is an element
        const node = el as Element;
        enter(node, anchor);
        insert(createComponent(fail ? failing : child$), node, anchor);
        return el;
      },
    };
    const failing: ComponentDef = {
      setup: () => {
        throw new Error('boom');
      },
      render: () => [],
    };
    const host = serverHost(() => createApp(parent));
    expect(host.innerHTML).toBe('<main><!--[--><!--!--><!--]--><!----></main>');
    fail = false;
    hydrate(createApp(parent), host);
    expect(host.innerHTML).toBe('<main><!--[--><p>child</p><!--]--><!----></main>');
  });

  test('keeps rows without a tbody', () => {
    const table = template('<table><caption></caption></table>');
    const row = template('<tr></tr>');
    const make = (foot: boolean) => () =>
      createApp({
        render: () => {
          const el = table();
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the template is an element
          const parent = el as Element;
          enter(parent);
          insert([row(), row(), ...(foot ? [template('<tfoot></tfoot>')()] : [])], parent);
          return el;
        },
      });
    for (const foot of [false, true]) {
      const host = serverHost(make(foot));
      expect(host.querySelectorAll('tbody > tr')).toHaveLength(2);
      hydrate(make(foot)(), host);
      expect(host.querySelector('tbody')).toBeNull();
      expect(host.querySelectorAll('table > tr')).toHaveLength(2);
    }
  });

  test('throws VIBE5307 when a branch or a component is not the one of the server', () => {
    const view = template('<p>same</p>');
    const named = (name: string): ComponentDef => ({ name, render: () => view() });
    const branch = (on: boolean) => () =>
      createApp({ render: () => createIf(() => on, view, view) });
    const dynamic = (name: string) => () =>
      createApp({ render: () => createDynamicComponent(() => named(name)) });
    for (const [server, client] of [
      [branch(true), branch(false)],
      [dynamic('Home'), dynamic('About')],
    ]) {
      const host = serverHost(server);
      expect(thrownCode(() => hydrate(client(), host))).toBe('VIBE5307');
      hydrate(server(), host);
      expect(host.textContent).toBe('same');
    }
  });

  test('shows an element with its own display that the server hid', async () => {
    const view = template('<i style="display: flex"></i>');
    const on = ref(false);
    const make = () =>
      createApp({
        render: () => {
          const el = view();
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the template is an element
          applyVShow(el as HTMLElement, () => on.value);
          return el;
        },
      });
    const host = serverHost(make);
    hydrate(make(), host);
    expect(host.innerHTML).toBe('<i style="display: none;"></i>');
    on.value = true;
    await nextTick();
    expect(host.innerHTML).toBe('<i style="display: flex;"></i>');
  });

  test('throws VIBE5307 when the server range of a block is missing or has more nodes', () => {
    const make = listApp;
    const html = serverHost(make).innerHTML;
    const host = document.createElement('div');
    host.innerHTML = html.replaceAll('<!--[-->', '').replaceAll('<!--]-->', '');
    expect(thrownCode(() => hydrate(make(), host))).toBe('VIBE5307');
    host.innerHTML = html.replace('<!--]--><!----></section>', '<i></i><!--]--><!----></section>');
    expect(thrownCode(() => hydrate(make(), host))).toBe('VIBE5307');
    host.innerHTML = `${html}<p>extra</p>`;
    expect(thrownCode(() => hydrate(make(), host))).toBe('VIBE5307');
  });
});

describe('hydration ranges', () => {
  test('the walkers step over nested and unterminated ranges', () => {
    const host = document.createElement('div');
    host.innerHTML = '<p><!--[--><!--[--><i></i><!--]--><!--]--><b></b><!--[--><u></u></p>';
    const p = host.firstChild!;
    startHydration(host);
    expect(child(p).nodeName).toBe('B');
    expect(nthChild(p, 0).nodeName).toBe('B');
    expect(nthChild(p, 1)).toBeNull();
    stopHydration();
  });

  test('a block claims the outer range around a nested one', () => {
    const host = document.createElement('div');
    host.innerHTML = '<!--[--><!--[--><i></i><!--]--><!--]--><!---->';
    startHydration(host);
    enterHydrationRange(host, host.lastChild);
    expect(claimHydrationNode('#comment')).toBe(host.childNodes[1]);
    expect(hydrationFailed()).toBe(false);
    stopHydration();
  });
});
