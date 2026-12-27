// Server rendering of components compiled by the built vibe(), in a process without a document.
import { createApp, createHead, type HeadInput } from '@usevibejs/ui';
import { renderToString, renderToStringAsync } from '@usevibejs/ui/server';
import { describe, expect, test, vi } from 'vitest';
import Boundary from '../test/server/Boundary.vibe';
import Escape from '../test/server/Escape.vibe';
import Form from '../test/server/Form.vibe';
import Head from '../test/server/Head.vibe';
import Hooks from '../test/server/Hooks.vibe';
import Props from '../test/server/Props.vibe';
import Watchers from '../test/server/Watchers.vibe';

const template =
  '<!doctype html><html><head><title>App</title></head><body><div id="app"></div></body></html>';

/** Every title of the page that renders `head`. */
async function titles(head: HeadInput): Promise<string[] | null> {
  const html = await renderToStringAsync(createApp(Head, { head }), { template });
  return html.match(/<title.*?<\/title>/gs);
}

describe('text from a user stays text', () => {
  test.each(['</title><script>x()</script>', '</textarea><script>x()</script>'])(
    '%s in a title, a textarea, an attribute and an element',
    async (text) => {
      const app = () => createApp(Escape, { text, color: 'red' });
      const pages = [renderToString(app()), await renderToStringAsync(app(), { template })];
      for (const html of pages) {
        expect(html).not.toContain('<script');
        expect(html).toContain('&lt;script>x()&lt;/script></title>');
        expect(html).toContain('&lt;script>x()&lt;/script></textarea>');
        expect(html).toContain('&lt;script>x()&lt;/script></a>');
      }
    },
  );

  test('a character reference in an attribute is not decoded into a scheme', async () => {
    const app = createApp(Escape, { text: 'javascript&colon;x()', color: 'red' });
    const html = await renderToStringAsync(app, { template });
    expect(html).toContain('href="javascript&amp;colon;x()"');
    expect(html).toContain('title="javascript&amp;colon;x()"');
  });

  test('a semicolon in a style value does not start another declaration', () => {
    const color = 'red;position:fixed';
    const html = renderToString(createApp(Escape, { text: '', color }));
    expect(html).toContain('style="color:red\\3b position:fixed;height:1px"');
  });

  test('an attribute name that is not one is left out, as in the browser', () => {
    const attrs = { 'x><script>x()</script>': '', 'data-ok': '1' };
    const html = renderToString(createApp(Escape, { text: '', color: 'red', attrs }));
    expect(html).not.toContain('<script');
    expect(html).toContain('<main data-ok="1">');
  });
});

test('state with `$` patterns is written as it is, with and without a template', async () => {
  const state = { after: "$'", dollar: '$$', match: '$&', before: '$`' };
  for (const options of [{ state }, { state, template }]) {
    const html = await renderToStringAsync(createApp(Head, { head: {} }), options);
    const json = /<script[^>]*id="vibe-state"[^>]*>(.*?)<\/script>/s.exec(html)?.[1];
    expect(json).toBe(JSON.stringify(state));
  }
});

test('no lifecycle hook runs on the server', async () => {
  const hooks: string[] = [];
  const rejected: unknown[] = [];
  const onRejection = (reason: unknown) => rejected.push(reason);
  process.on('unhandledRejection', onRejection);
  const app = () => createApp(Hooks, { log: (hook: string) => hooks.push(hook) });
  const html = renderToString(app());
  expect(await renderToStringAsync(app(), { template })).toContain('<p>0px</p>');
  await new Promise((done) => setTimeout(done));
  process.off('unhandledRejection', onRejection);
  expect(html).toContain('<p>0px</p>');
  expect(rejected).toEqual([]);
  expect(hooks).toEqual([]);
});

describe('the head of a failed render is not in the next page', () => {
  const ada = { title: 'Orders of Ada', meta: [{ name: 'user', content: 'ada' }] };
  const home = { meta: [{ name: 'page', content: 'home' }] };

  test('without createHead()', async () => {
    const failed = renderToStringAsync(createApp(Head, { head: ada }), { state: 1n });
    await expect(failed).rejects.toMatchObject({ code: 'VIBE5309' });
    const html = renderToString(createApp(Head, { head: home }));
    expect(html).toContain('content="home"');
    expect(html).not.toMatch(/ada/i);
  });

  test('with one createHead() for all apps', async () => {
    const head = createHead();
    const failed = renderToStringAsync(createApp(Head, { head: ada }).use(head), { state: 1n });
    await expect(failed).rejects.toMatchObject({ code: 'VIBE5309' });
    expect(head.tags()).toEqual([]);
    const html = renderToString(createApp(Head, { head: home }).use(head));
    expect(html).toContain('content="home"');
    expect(html).not.toMatch(/ada/i);
  });
});

test('the title of useHead() replaces the title of the template', async () => {
  expect(await titles({ title: 'Orders <3' })).toEqual([
    '<title data-vibe-head="App">Orders &lt;3</title>',
  ]);
  expect(await titles({})).toEqual(['<title>App</title>']);
});

test('the fields of v-model are filled, without an error', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const html = renderToString(createApp(Form));
  expect(log).not.toHaveBeenCalled();
  const fields = html.match(/<(input|textarea|option)[^>]*>([^<]*<\/textarea>)?/g);
  expect(fields).toEqual([
    '<input value="a &amp; &quot;b&quot;">',
    '<input value="a &amp; &quot;b&quot;" type="search">',
    '<textarea>&lt;/textarea>&lt;b></textarea>',
    '<input class="empty">',
    '<textarea class="empty"></textarea>',
    '<input checked="" type="checkbox">',
    '<input value="x" type="checkbox">',
    '<input checked="" value="y" type="checkbox">',
    '<input type="radio" value="free">',
    '<input checked="" type="radio" value="pro">',
    '<option>',
    '<option selected="">',
    '<option>',
    '<option value="1">',
    '<option selected="" value="2">',
    '<option selected="" value="3">',
    '<option>',
    '<option selected="">',
  ]);
});

describe('an error of the server render', () => {
  test.each(['setup', 'binding'])('in a %s rejects the render', async (fail) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderToString(createApp(Boundary, { fail }))).toThrow('no window');
    const page = renderToStringAsync(createApp(Boundary, { fail }), { template });
    await expect(page).rejects.toThrow('no window');
    expect(log).not.toHaveBeenCalled();
    expect(renderToString(createApp(Boundary))).toContain('chart 0');
  });

  test('rejects the render after app.config.errorHandler saw it', () => {
    const app = createApp(Boundary, { fail: 'setup' });
    const seen: string[] = [];
    app.config.errorHandler = (error, instance, info) => {
      seen.push(`${String(error)} in ${instance?.name} ${info}`);
    };
    expect(() => renderToString(app)).toThrow('no window');
    expect(seen).toEqual(['Error: no window in Chart setup function']);
  });

  test.each(['setup', 'binding'])(
    'in a %s that onErrorCaptured() handles leaves the component to the browser',
    (fail) => {
      const html = renderToString(createApp(Boundary, { fail, handled: true }));
      expect(html).toContain('<main><!--[--><!--!--><!----><!--]--><!----><b>end</b></main>');
    },
  );
});

test('on the server a watcher runs only what setup runs itself', async () => {
  const log: string[] = [];
  const app = createApp(Watchers, { log: (name: string) => log.push(name) });
  expect(renderToString(app)).toContain('<p>b</p>');
  await new Promise((done) => setTimeout(done));
  expect(log).toEqual(['post immediate a', 'effect a']);
});

test('DOM properties are written as attributes, and styles keep !important', () => {
  const html = renderToString(createApp(Props));
  expect(html.match(/<(?!!|\/)[^>]+>/g)?.slice(3)).toEqual([
    '<input indeterminate="true" checked="" type="checkbox">',
    '<input type="checkbox">',
    '<video muted="">',
    '<select multiple="">',
    '<select multiple="">',
    '<input tabindex="2" class="c" multiple="">',
    '<button value="1">',
    '<li value="2">',
    '<progress value="3">',
    '<option selected="">',
    '<textarea>',
    '<p style="color:red !important;width:1px !important">',
  ]);
  expect(html).toContain('<textarea>&lt;b></textarea>');
});
