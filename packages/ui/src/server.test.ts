import { isVibeError } from '@usevibejs/errors';
import { describe, expect, test, vi } from 'vitest';
import { thrownCode } from '../test/codes.ts';
import type { ComponentDef } from './internal.ts';
import { ref } from './reactivity/ref.ts';
import { createApp } from './runtime/app.ts';
import { createHead, useHead } from './runtime/head.ts';
import { setAttr, setDynamicProps, setText, template, txt } from './runtime/dom.ts';
import { onBeforeMount, onBeforeUnmount, onMounted, onUnmounted } from './runtime/lifecycle.ts';
import { renderEffect } from './runtime/renderEffect.ts';
import { readServerState } from './runtime/serverState.ts';
import { watch, watchEffect, watchPostEffect } from './runtime/watch.ts';
import { RouterView } from './router/components.ts';
import { createMemoryHistory } from './router/history.ts';
import { createRouter } from './router/router.ts';
import { renderToString, renderToStringAsync } from './server.ts';

/** A root that renders `<p>a&lt;b</p>` and contributes a title and a description. */
const page = (): ComponentDef => ({
  setup: () => {
    useHead({ title: 'Hello', meta: [{ name: 'description', content: 'Hi & you' }] });
  },
  render: () => {
    const el = template('<p> </p>')();
    setText(txt(el), 'a<b');
    return el;
  },
});

describe('an error that no component handles', () => {
  const failing: ComponentDef = {
    setup: () => {
      watchEffect(() => {
        throw new Error('second');
      });
      throw new Error('third');
    },
    render: () => [],
  };

  test('rejects the render with the first one and logs nothing', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderToString(createApp(failing))).toThrow('second');
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  test('goes to app.config.errorHandler too', () => {
    const app = createApp(failing);
    const handler = vi.fn<() => void>();
    app.config.errorHandler = handler;
    expect(() => renderToString(app)).toThrow('second');
    expect(handler).toHaveBeenCalledTimes(2);
  });
});

test('a server render keeps only the watchers that setup runs itself', () => {
  const runs: string[] = [];
  const text = ref('a');
  const app = createApp({
    setup: () => {
      const handle = watchPostEffect(() => runs.push('post effect'));
      handle.pause();
      handle.resume();
      handle.stop();
      handle();
      watch(text, () => runs.push('pre'));
      watch(text, () => runs.push('sync'), { flush: 'sync' });
      watch(text, (value) => runs.push(`post ${value}`), { flush: 'post', immediate: true });
      text.value = 'b';
    },
    render: () => [],
  });
  renderToString(app);
  expect(runs).toEqual(['post a', 'sync']);
});

test('a server render writes properties as attributes', () => {
  const props: [tag: string, key: string, value: unknown][] = [
    ['input', 'checked', true],
    ['input', 'readOnly', false],
    ['input', 'srcObject', {}],
    ['input', 'onchange', () => {}],
    ['label', 'htmlFor', 'a'],
    ['button', 'value', 1],
    ['option', 'value', { id: 1 }],
    ['textarea', 'value', '<b>'],
    ['textarea', 'value', null],
    ['p', 'textContent', '<b>'],
    ['p', 'innerHTML', '<b>x</b>'],
  ];
  const app = createApp({
    render: () =>
      props.map(([tag, key, value]) => {
        const el = document.createElement(tag);
        setDynamicProps(el, [{ [key]: value }]);
        return el;
      }),
  });
  expect(/<body>(.*)<\/body>/.exec(renderToString(app))?.[1]).toBe(
    '<input checked=""><input><input><input><label for="a"></label><button value="1"></button>' +
      '<option></option><textarea>&lt;b></textarea><textarea></textarea>' +
      '<p>&lt;b></p><p><b>x</b></p>',
  );
});

describe('renderToString', () => {
  test('refuses a URL that runs code', () => {
    const app = createApp({
      render: () => {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the template is an element
        const el = template('<a>x</a>')() as Element;
        renderEffect(() => setAttr(el, 'href', 'javascript:alert(1)'));
        return el;
      },
    });
    expect(() => renderToString(app)).toThrow('VIBE5403');
  });

  test('returns one document and writes useHead records into the head', () => {
    const marker = document.createElement('i');
    document.body.append(marker);
    const html = renderToString(createApp(page()).use(createHead()));
    expect(html).toBe(
      '<!DOCTYPE html><html><head><title data-vibe-head="">Hello</title><meta content="Hi &amp; you" data-vibe-head="" name="description"></head><body><p>a&lt;b</p></body></html>',
    );
    expect(document.body.contains(marker)).toBe(true);
    expect(document.head.querySelector('[data-vibe-head]')).toBeNull();
    expect(document.createElement('span') instanceof Node).toBe(true);
    marker.remove();
  });

  test('stops effects when the render unmounts', () => {
    const count = ref(0);
    let runs = 0;
    const def: ComponentDef = {
      setup: () => {
        watchEffect(() => {
          runs += 1;
          return count.value;
        });
      },
      render: () => document.createTextNode(''),
    };
    renderToString(createApp(def));
    const seen = runs;
    count.value += 1;
    expect(runs).toBe(seen);
  });

  test('runs no lifecycle hook', () => {
    const hook = vi.fn<() => void>();
    const def: ComponentDef = {
      setup: () => {
        onBeforeMount(hook);
        onMounted(hook);
        onBeforeUnmount(hook);
        onUnmounted(hook);
      },
      render: () => document.createTextNode('x'),
    };
    expect(renderToString(createApp(def))).toContain('<body>x</body>');
    expect(hook).not.toHaveBeenCalled();
  });

  test('throws VIBE5306 when the app is already mounted', () => {
    const def: ComponentDef = { render: () => document.createTextNode('x') };
    const app = createApp(def);
    app.mount(document.createElement('div'));
    expect(thrownCode(() => renderToString(app))).toBe('VIBE5306');
  });

  test('restores the caller document when setup throws', () => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an async setup from untyped code
    const asyncSetup = (async () => {}) as unknown as ComponentDef['setup'];
    const def: ComponentDef = {
      setup: asyncSetup,
      render: () => document.createTextNode(''),
    };
    const marker = document.createElement('b');
    document.body.append(marker);
    document.head.innerHTML = '<meta name="keep" content="yes">';
    expect(thrownCode(() => renderToString(createApp(def)))).toBe('VIBE5204');
    expect(document.body.contains(marker)).toBe(true);
    expect(document.head.innerHTML).toBe('<meta name="keep" content="yes">');
    expect(document.createElement('span') instanceof Node).toBe(true);
    marker.remove();
    document.head.textContent = '';
  });
});

/** A route component whose text is `home`. */
function home(): ComponentDef {
  return {
    render: () => {
      const el = template('<p> </p>')();
      setText(txt(el), 'home');
      return el;
    },
  };
}

/** The code of the rejection from `fn`, when it rejects with a VIBE error. */
async function rejectedCode(fn: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await fn();
  } catch (error) {
    if (isVibeError(error)) return error.code;
  }
  return undefined;
}

describe('renderToStringAsync', () => {
  test('writes the route after the first navigation, including a redirect', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/home' },
        { path: '/home', component: home() },
      ],
    });
    const html = await renderToStringAsync(createApp(RouterView).use(router));
    expect(html).toContain('<body><p>home</p><!--1--></body>');
    expect(router.currentRoute.value.path).toBe('/home');
  });

  test('waits for a lazy page', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: () => Promise.resolve(home()) }],
    });
    const html = await renderToStringAsync(createApp(RouterView).use(router));
    expect(html).toContain('<p>home</p>');
  });

  test('does not wait when renderToString is used', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: home() }],
    });
    const html = renderToString(createApp(RouterView).use(router));
    expect(html).not.toContain('home');
    await router.isReady();
  });

  test('renders a route that was already committed', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: home() }],
    });
    const app = createApp(RouterView).use(router);
    await router.isReady();
    const html = await renderToStringAsync(app);
    expect(html).toContain('<p>home</p>');
  });

  test('renders the start location when the first navigation is cancelled', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: home() }],
    });
    router.beforeEach(() => false);
    const html = await renderToStringAsync(createApp(RouterView).use(router));
    expect(html).not.toContain('home');
  });

  test('rejects with the navigation error', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: home() }],
    });
    router.beforeEach(() => {
      throw new Error('stop');
    });
    router.onError(() => {});
    await expect(renderToStringAsync(createApp(RouterView).use(router))).rejects.toThrow('stop');
  });

  test('embeds state and escapes a tag', async () => {
    const html = await renderToStringAsync(createApp(home()), {
      state: { query: { user: 'a<b' } },
    });
    expect(html).toContain(
      '<script type="application/json" id="vibe-state">{"query":{"user":"a\\u003cb"}}</script>',
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(readServerState(doc)).toEqual({ query: { user: 'a<b' } });
  });

  test('renders into a template beside the page document and leaves that document as it was', async () => {
    const head = document.head.innerHTML;
    const html = await renderToStringAsync(createApp(page()).use(createHead()), {
      template:
        '<html lang="en"><head><script src="/m.js"></script></head><body><div id="app"></div></body></html>',
      state: 1,
    });
    expect(html).toBe(
      '<!DOCTYPE html><html lang="en"><head><script type="application/json" id="vibe-state">1</script>' +
        '<script src="/m.js"></script><title data-vibe-head="">Hello</title>' +
        '<meta data-vibe-head="" name="description" content="Hi &amp; you"></head>' +
        '<body><div id="app"><p>a&lt;b</p></div></body></html>',
    );
    expect(document.head.innerHTML).toBe(head);
    expect(document.querySelector('#app')).toBeNull();
  });

  test('turns the meta of the template off that a record replaces', async () => {
    const html = await renderToStringAsync(createApp(page()).use(createHead()), {
      template:
        '<html><head><meta name="description" content="Page"></head><body><div id="app"></div></body></html>',
    });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const metas = [...doc.querySelectorAll('meta[name="description"]')];
    expect(metas.map((el) => el.getAttribute('content'))).toEqual(['Hi & you']);
    expect(html).toContain('<meta content="Page" data-vibe-head-name="description">');
  });

  test('throws VIBE5311 and VIBE5312 for a container that is missing or not unique', async () => {
    const missing = renderToStringAsync(createApp(page()), { template: '<body></body>' });
    await expect(missing).rejects.toMatchObject({ code: 'VIBE5311' });
    const twice = renderToStringAsync(createApp(page()), {
      template: '<body><i class="a"></i><i class="a"></i></body>',
      container: '.a',
    });
    await expect(twice).rejects.toMatchObject({ code: 'VIBE5312' });
  });

  test('throws VIBE5309 when state is a cycle or not JSON', async () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(await rejectedCode(() => renderToStringAsync(createApp(home()), { state: cycle }))).toBe(
      'VIBE5309',
    );
    expect(
      await rejectedCode(() => renderToStringAsync(createApp(home()), { state: () => undefined })),
    ).toBe('VIBE5309');
  });

  test('throws VIBE5306 before a navigation that never settles', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: home() }],
    });
    let release: (() => void) | undefined;
    router.beforeEach(
      () =>
        new Promise<void>((done) => {
          release = done;
        }),
    );
    const app = createApp(RouterView).use(router);
    app.mount(document.createElement('div'));
    expect(await rejectedCode(() => renderToStringAsync(app))).toBe('VIBE5306');
    release?.();
    app.unmount();
  });
});
