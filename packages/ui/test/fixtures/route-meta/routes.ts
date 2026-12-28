import { createMemoryHistory, createRouter, defineRoutes } from '@usevibejs/ui/router';

declare module '@usevibejs/ui/router' {
  interface RouteMeta {
    access: 'public' | 'user';
    title?: string;
  }
}

const routes = defineRoutes([
  { path: '/', name: 'home', meta: { access: 'public' } },
  { path: '/a', meta: { access: 'user', title: 'A' }, children: [] },
]);
// The literal types of the routes stay.
export const path: '/' = routes[0].path;

createRouter({ history: createMemoryHistory(), routes }).beforeEach((to) => {
  if (to.meta.access === 'user') return '/';
  // @ts-expect-error no such key
  return to.meta.acces === undefined;
});

defineRoutes([
  { path: '/', meta: { access: 'public' } },
  // @ts-expect-error a misspelled key
  { path: '/a', meta: { access: 'user', titel: 'A' } },
]);
defineRoutes([
  {
    path: '/',
    meta: { access: 'public' },
    // @ts-expect-error a misspelled key in a child
    children: [{ path: 'a', meta: { access: 'user', titel: 'A' } }],
  },
]);
defineRoutes([
  { path: '/', meta: { access: 'public' } },
  // @ts-expect-error a missing key
  { path: '/a', name: 'a' },
]);
