import { createApp, type Plugin } from '@usevibejs/ui';
import { createRouter, createWebHistory, type NavigationGuard } from '@usevibejs/ui/router';
import NotFoundPage from './pages/NotFoundPage.vibe';
import { routes } from './routes.ts';

const titles: NavigationGuard = (to) => {
  document.title = to.path;
};
const locale: Plugin = (app) => {
  app.provide('locale', 'en');
};

const router = createRouter({ history: createWebHistory(), routes });
router.beforeEach(titles);
createApp(NotFoundPage).use(router).use(locale).mount('#app');
