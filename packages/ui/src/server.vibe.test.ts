// Server rendering of components compiled by the built vibe(), in a process without a document.
import { createApp } from '@usevibejs/ui';
import { renderToString, renderToStringAsync } from '@usevibejs/ui/server';
import { describe, expect, test } from 'vitest';
import Escape from '../test/server/Escape.vibe';

const template =
  '<!doctype html><html><head><title>App</title></head><body><div id="app"></div></body></html>';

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
