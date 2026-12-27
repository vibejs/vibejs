import type { Snippet } from '../snippet.ts';
import { components } from './components.ts';
import { events } from './events.ts';
import { lists } from './lists.ts';
import { models } from './models.ts';
import { state } from './state.ts';
import { templates } from './templates.ts';

/** Every snippet by its name. */
export const snippets: Record<string, Snippet> = {
  ...templates,
  ...lists,
  ...events,
  ...models,
  ...components,
  ...state,
};
