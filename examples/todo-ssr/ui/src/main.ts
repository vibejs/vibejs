import { createApp, hydrateAsync, readServerState } from '@usevibejs/ui';
import { createRouter, createWebHistory } from '@usevibejs/ui/router';
import App from './App.vibe';
import { API, createApi, TODOS, type Todos } from './api.ts';
import { routes } from './routes.ts';

const app = createApp(App)
  .use(createRouter({ history: createWebHistory(), routes }))
  .provide(API, createApi())
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the state the server entry wrote
  .provide(TODOS, (readServerState() as { todos?: Todos } | undefined)?.todos);

// The server HTML is hydrated; a page served without it, after a failed render, mounts.
if (document.querySelector('#app')?.hasChildNodes()) await hydrateAsync(app, '#app');
else app.mount('#app');
