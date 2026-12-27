// Attaches an app to the DOM a server render already produced.
import { vibeError } from '../errors.gen.ts';
import { waitForInstalledRouter } from '../router/router.ts';
import { isAppMounted, query, type App } from './app.ts';
import {
  hydrationComplete,
  hydrationFailed,
  startHydration,
  stopHydration,
} from './hydrateState.ts';

/** Marks the `<tbody>` that a server render writes around rows directly in a `<table>`. */
export const ROWS = 'data-vibe-rows';

/**
 * Mounts `app` onto the nodes already in `container`. The server nodes stay when the client
 * render matches them. A different tag or text throws VIBE5307 and leaves `container` as it was.
 * `mount()` is unchanged: it still replaces the container. A selector string is resolved as
 * `mount()` resolves it (VIBE5303 when nothing matches).
 */
export function hydrate(app: App, target: Element | string): Record<string, unknown> {
  if (isAppMounted(app)) throw vibeError('VIBE5308');
  const container = typeof target === 'string' ? query(target) : target;
  const html = container.innerHTML;
  // The server adds these where the parser of the browser would; the template has none.
  for (const rows of container.querySelectorAll(`tbody[${ROWS}]`)) {
    rows.replaceWith(...rows.childNodes);
  }
  startHydration(container);
  try {
    const exposed = app.mount(container);
    if (hydrationFailed() || !hydrationComplete()) {
      app.unmount();
      container.innerHTML = html;
      throw vibeError('VIBE5307');
    }
    return exposed;
  } finally {
    stopHydration();
  }
}

/**
 * Waits until the installed router's first navigation has settled, then {@link hydrate}s.
 * An app with no router hydrates on the next turn. A mounted app is VIBE5308, before the wait.
 */
export async function hydrateAsync(
  app: App,
  target: Element | string,
): Promise<Record<string, unknown>> {
  if (isAppMounted(app)) throw vibeError('VIBE5308');
  await waitForInstalledRouter(app);
  return hydrate(app, target);
}
