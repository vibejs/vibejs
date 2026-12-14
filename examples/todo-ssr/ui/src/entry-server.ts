import { createApp } from '@usevibejs/ui';
import { createMemoryHistory, createRouter } from '@usevibejs/ui/router';
import { renderToStringAsync, type Render } from '@usevibejs/ui/server';
import App from './App.vibe';
import { API, createApi, TODOS } from './api.ts';
import { routes } from './routes.ts';

/** Renders one page request on the server. `vibejs build` bundles it into ui/dist-server. */
export const render: Render = async ({ url, request, template, fetch }) => {
  const router = createRouter({ history: createMemoryHistory('', url), routes });
  const api = createApi(fetch, new URL('/api', request.url).href);
  // useAsync does not wait on the server, so the list is loaded first and sent along as state.
  // shortcut: loaded for every page; load per route (a guard or a query prefetch) when pages grow.
  const loaded = await api.todos.list();
  const todos = loaded.ok ? loaded.data : undefined;
  const app = createApp(App).use(router).provide(API, api).provide(TODOS, todos);
  return { html: await renderToStringAsync(app, { template, state: { todos } }) };
};
