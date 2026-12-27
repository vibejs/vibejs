import { defineRoutes, type Router } from '@usevibejs/ui/router';
import NewTodoPage from './pages/NewTodoPage.vibe';
import NotFoundPage from './pages/NotFoundPage.vibe';
import TodosPage from './pages/TodosPage.vibe';

export const routes = defineRoutes([
  { path: '/', redirect: '/todos' },
  { path: '/todos', name: 'todos', component: TodosPage },
  { path: '/todos/new', component: NewTodoPage },
  { path: '/todos/:id(\\d+)', name: 'todo', component: () => import('./pages/TodoPage.vibe') },
  { path: '/todo/:id', redirect: (to) => ({ name: 'todo', params: { id: String(to.params.id) } }) },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: NotFoundPage },
]);

declare module '@usevibejs/ui/router' {
  interface Register {
    router: Router<typeof routes>;
  }
}
