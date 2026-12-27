import { describe, expect, test, vi } from 'vitest';
import { thrownCode } from '../test/codes.ts';
import type { ComponentDef } from './internal.ts';
import { createApp } from './runtime/app.ts';
import { setAttr, setStyle, setText, template, txt } from './runtime/dom.ts';
import { createHead, useHead } from './runtime/head.ts';
import { createMemoryHistory } from './router/history.ts';
import { createRouter } from './router/router.ts';
import { renderToString, renderToStringAsync } from './server.ts';

vi.hoisted(() => {
  globalThis.__DEV__ = true;
});

function PreviousNode() {}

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

describe('renderToString without a document', () => {
  test('installs a document for the call and removes it', () => {
    Object.assign(globalThis, { Node: PreviousNode });
    const html = renderToString(createApp(page()).use(createHead()));
    expect(html).toBe(
      '<!DOCTYPE html><html><head><title data-vibe-head="">Hello</title><meta content="Hi &amp; you" data-vibe-head="" name="description"></head><body><p>a&lt;b</p></body></html>',
    );
    expect(typeof document).toBe('undefined');
    expect(globalThis.Node).toBe(PreviousNode);
    Reflect.deleteProperty(globalThis, 'Node');
  });

  test('removes the document when setup throws', () => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an async setup from untyped code
    const asyncSetup = (async () => {}) as unknown as ComponentDef['setup'];
    const def: ComponentDef = {
      setup: asyncSetup,
      render: () => document.createTextNode(''),
    };
    expect(thrownCode(() => renderToString(createApp(def)))).toBe('VIBE5204');
    expect(typeof document).toBe('undefined');
    expect('Element' in globalThis).toBe(false);
  });
});

/** The body of a page whose root is built by `render`. */
const body = (render: () => Node): string =>
  renderToString(createApp({ render })).replace(/^.*<body>|<\/body>.*$/gs, '');

describe('the written HTML', () => {
  test('keeps void tags, comments and the content of a template element', () => {
    const html = '<div><br><img alt="a &quot;b&quot;"><!--c--><template><i>t</i></template></div>';
    expect(body(template(html))).toBe(html);
  });

  test('writes script and style text as it is, except its own end tag', () => {
    const text = 'a > "b" && c</script></style><img>';
    const raw = String.raw`a > "b" && c<\/script><\/style><img>`;
    for (const tag of ['script', 'style']) {
      const render = () => {
        const el = document.createElement(tag);
        el.textContent = text;
        return el;
      };
      expect(body(render)).toBe(`<${tag}>${raw}</${tag}>`);
    }
  });

  test('escapes the text of a style element in an svg, which the parser decodes', () => {
    const html = body(() => {
      const el = template('<svg><style> </style></svg>')();
      setText(txt(el.firstChild!), '<img src=x>');
      return el;
    });
    expect(html).toBe('<svg><style>&lt;img src=x></style></svg>');
  });

  test('leaves out a tag or an attribute whose name would end the tag', () => {
    const html = body(() => {
      const el = document.createElement('p');
      setAttr(el, 'x><script>', '');
      setAttr(el, 'id', 'ok');
      el.append(document.createElement('img src=x onerror=x()'));
      return el;
    });
    expect(html).toBe('<p id="ok"></p>');
  });

  test('escapes a semicolon in a style value', () => {
    const html = body(() => {
      const el = template('<p></p>')();
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the template's root
      setStyle(el as Element, { color: 'red;top:0', background: 'url(data:image/png;base64,AA)' });
      return el;
    });
    expect(html).toBe(
      String.raw`<p style="color:red\3b top:0;background:url(data:image/png\3b base64,AA)"></p>`,
    );
  });
});

test('a render that fails leaves nothing in the head', async () => {
  const head = createHead();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an async setup from untyped code
  const setup = (async () => {
    useHead({ title: 'Ada' });
  }) as unknown as ComponentDef['setup'];
  const def: ComponentDef = { setup, render: () => document.createTextNode('') };
  expect(thrownCode(() => renderToString(createApp(def).use(head)))).toBe('VIBE5204');
  expect(head.tags()).toEqual([]);

  // Without createHead(), useHead() makes a head of its own. The next render must not use it.
  await expect(renderToStringAsync(createApp(page()), { state: 1n })).rejects.toMatchObject({
    code: 'VIBE5309',
  });
  const next: ComponentDef = {
    setup: () => {
      useHead({ meta: [{ name: 'page', content: 'next' }] });
    },
    render: () => document.createTextNode(''),
  };
  expect(renderToString(createApp(next))).toContain(
    '<head><meta content="next" data-vibe-head="" name="page"></head>',
  );
});

describe('renderToStringAsync without a document', () => {
  test('installs a document, writes the state, and removes the document', async () => {
    const html = await renderToStringAsync(createApp(page()).use(createHead()), {
      state: { query: { ok: true }, price: "$'$$" },
    });
    expect(html).toContain('<title data-vibe-head="">Hello</title>');
    expect(html).toContain(
      '<script type="application/json" id="vibe-state">{"query":{"ok":true},"price":"$\'$$"}</script>',
    );
    expect(typeof document).toBe('undefined');
  });

  test('removes the document when the first navigation throws', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/' }] });
    router.beforeEach(() => {
      throw new Error('stop');
    });
    router.onError(() => {});
    await expect(renderToStringAsync(createApp(page()).use(router))).rejects.toThrow('stop');
    expect(typeof document).toBe('undefined');
  });
});

describe('renderToStringAsync into a template', () => {
  const TEMPLATE =
    '<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>App</title>' +
    '<link rel="stylesheet" href="/assets/app.css"><script type="module" src="/assets/main.js"></script>' +
    '</head><body><div id="app"></div><footer>static</footer></body></html>';

  test('keeps the document, mounts into #app, and writes head records and state before the module script', async () => {
    const html = await renderToStringAsync(createApp(page()).use(createHead()), {
      template: TEMPLATE,
      state: { text: 'a & b </script>' },
    });
    expect(html).toBe(
      '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>App</title>' +
        '<link rel="stylesheet" href="/assets/app.css">' +
        '<script id="vibe-state" type="application/json">{"text":"a & b \\u003c/script>"}</script>' +
        '<script type="module" src="/assets/main.js"></script>' +
        // linkedom escapes only quotes in attribute values.
        '<title data-vibe-head="">Hello</title><meta content="Hi &amp; you" name="description" data-vibe-head="">' +
        '</head><body><div id="app"><p>a&lt;b</p></div><footer>static</footer></body></html>',
    );
    expect(typeof document).toBe('undefined');
  });

  test('appends the state to a head without scripts and mounts into another container', async () => {
    const html = await renderToStringAsync(createApp(page()), {
      template: '<html><head><title>T</title></head><body><main class="root"></main></body></html>',
      container: '.root',
      state: 1,
    });
    expect(html).toBe(
      '<!DOCTYPE html><html><head><title>T</title><title data-vibe-head="">Hello</title>' +
        '<meta content="Hi &amp; you" name="description" data-vibe-head="">' +
        '<script id="vibe-state" type="application/json">1</script></head>' +
        '<body><main class="root"><p>a&lt;b</p></main></body></html>',
    );
  });

  test('renders the route of the request with a memory history that starts there', async () => {
    const router = createRouter({
      history: createMemoryHistory('', '/b?x=1'),
      routes: [{ path: '/a' }, { path: '/b' }],
    });
    await renderToStringAsync(createApp(page()).use(router), { template: TEMPLATE });
    expect(router.currentRoute.value.fullPath).toBe('/b?x=1');
  });
});
