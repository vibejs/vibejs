declare module 'virtual:components' {
  import type { Component as VibeComponent } from '@usevibejs/ui';
  import type { Component as VueComponent } from 'vue';

  const components: { vue: Record<string, VueComponent>; vibe: Record<string, VibeComponent> };
  export default components;
}
