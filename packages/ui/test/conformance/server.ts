// The server side of the test, loaded by Vite in Node.
import { createApp } from '@usevibejs/ui';
import { renderToStringAsync } from '@usevibejs/ui/server';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import components from 'virtual:components';

export const render = {
  vue: (name: string) => renderToString(createSSRApp(components.vue[name])),
  vibe: (name: string) => renderToStringAsync(createApp(components.vibe[name])),
};
