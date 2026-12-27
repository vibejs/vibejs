// The page of the test: every snippet that a framework compiled, run by name.
import { createApp as createVibeApp, hydrate } from '@usevibejs/ui';
import { createApp as createVueApp, createSSRApp } from 'vue';
import components from 'virtual:components';
import { log, run, snapshot, type App } from './page.ts';
import { snippets } from './snippets/index.ts';

const page = {
  vue: (name: string) => run(() => createVueApp(components.vue[name]), snippets[name]),
  vibe: (name: string) => run(() => createVibeApp(components.vibe[name]), snippets[name]),
  /** The traces of the apps that hydrate the server HTML of their framework. */
  hydrateVue: (name: string, html: string) =>
    run(() => createSSRApp(components.vue[name]), snippets[name], html),
  hydrateVibe: (name: string, html: string) =>
    run(
      () => {
        const app = createVibeApp(components.vibe[name]);
        const { config } = app;
        const mount = (container: Element) => hydrate(app, container);
        return { config, mount, unmount: () => app.unmount() } satisfies App;
      },
      snippets[name],
      html,
    ),
  /** What a browser makes of a server HTML, without the state that only a mounted app has. */
  parse(html: string): string {
    const container = document.createElement('main');
    container.innerHTML = html;
    return snapshot(container, false);
  },
};

export type ConformancePage = typeof page;
// `log` is for the snippets, whose modules `compile.ts` makes.
Object.assign(globalThis, { page, log });
