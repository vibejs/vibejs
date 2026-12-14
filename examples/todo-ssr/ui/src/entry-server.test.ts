// @vitest-environment node
// As on the server: no DOM globals, so the render runs on linkedom.
import { expect, it } from 'vitest';
import { render } from './entry-server.ts';

it('renders the todo list into the template and sends it along as state', async () => {
  const todos = [{ id: 'a', title: 'Rendered', done: false }];
  const urls: string[] = [];
  const { html } = await render({
    url: '/',
    request: new Request('http://app.test/'),
    fetch: async (input) => {
      urls.push(input instanceof Request ? input.url : String(input));
      return Response.json(todos);
    },
    template: '<html><head></head><body><div id="app"></div></body></html>',
  });
  expect(urls[0]).toBe('http://app.test/api/todos');
  expect(html).toContain('<h1>Todos</h1>');
  expect(html).toContain('<a href="/todos/a"><!--[-->Rendered');
  expect(html).toContain(
    `<script id="vibe-state" type="application/json">{"todos":${JSON.stringify(todos)}}</script>`,
  );
});

it('renders without the list when loading it failed', async () => {
  const { html } = await render({
    url: '/',
    request: new Request('http://localhost/'),
    fetch: async () => new Response(null, { status: 500 }),
    template: '<html><head></head><body><div id="app"></div></body></html>',
  });
  expect(html).toContain('<h1>Todos</h1>');
  expect(html).not.toContain('<ul>');
  expect(html).toContain('type="application/json">{}</script>');
});
