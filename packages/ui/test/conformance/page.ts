// Runs in the browser: mounts or hydrates one snippet, runs its steps and records what a user or a
// parent could observe after each of them.
import type { Page, Snippet } from './snippet.ts';

/** The part of an app that both frameworks have. */
export interface App {
  mount(container: Element): unknown;
  unmount(): void;
  config: object;
}

const logs: string[] = [];

function show(value: unknown): string {
  if (value instanceof Event) return `${value.type} event`;
  if (value instanceof Element) return `<${value.localName}>`;
  if (typeof value === 'function') return 'function';
  if (value instanceof Set) return `Set ${show([...value])}`;
  return value === undefined ? 'undefined' : JSON.stringify(value);
}

/** The `log` of the snippets. */
export const log = (...values: unknown[]): void => {
  logs.push(values.map(show).join(' '));
};

/** The state of a form control that its attributes do not show. */
function state(el: Element): string {
  if (el instanceof HTMLSelectElement) {
    return ` {selected: ${[...el.options].flatMap((o, i) => (o.selected ? [i] : [])).join()}}`;
  }
  if (el instanceof HTMLTextAreaElement) return ` {value: ${JSON.stringify(el.value)}}`;
  if (!(el instanceof HTMLInputElement)) return '';
  const checked = /^(?:checkbox|radio)$/.test(el.type) ? `, checked: ${el.checked}` : '';
  return ` {value: ${JSON.stringify(el.value)}${checked}${el.indeterminate ? ', indeterminate' : ''}}`;
}

/** The value of an attribute without what only its text shows: the format of a style, for example. */
function valueOf(el: Element, { name, value }: Attr): string {
  if (name === 'style' && el instanceof HTMLElement) return el.style.cssText || value;
  // The order of the classes has no effect.
  return name === 'class' ? value.split(' ').toSorted().join(' ') : value;
}

/** The content of `parent` without comments and with adjacent text joined, one node per line. */
export function snapshot(parent: ParentNode & Node, live = true, indent = ''): string {
  let out = '';
  let text = '';
  const flush = () => {
    if (text) out += `${indent}${JSON.stringify(text)}\n`;
    text = '';
  };
  for (const node of parent.childNodes) {
    if (node instanceof Text) text += node.data;
    if (!(node instanceof Element)) continue;
    flush();
    // An empty class or style has no effect, and `data-vibe-*` is for `hydrate()`.
    const attrs = [...node.attributes]
      .filter((a) => !(a.value ? /^data-vibe-/ : /^(?:class|style)$/).test(a.name))
      .map((a) => ` ${a.name}=${JSON.stringify(valueOf(node, a))}`);
    const focus = live && node === document.activeElement ? ' {focus}' : '';
    out += `${indent}<${node.localName}${attrs.toSorted().join('')}>${live ? state(node) : ''}${focus}\n`;
    out += snapshot(node, live, `${indent}  `);
  }
  flush();
  return out;
}

function pageOf(container: Element): Page {
  const get = (selector: string): HTMLElement => {
    const el = container.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`The snippet has no ${selector}`);
    return el;
  };
  const fire = (selector: string, event: string) =>
    get(selector).dispatchEvent(new Event(event, { bubbles: true, cancelable: true }));
  return {
    get,
    fire,
    click: (selector, init) =>
      get(selector).dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, ...init }),
      ),
    type(selector, text) {
      const el = get(selector);
      el.focus();
      Reflect.set(el, 'value', text);
      fire(selector, 'input');
      fire(selector, 'change');
    },
    key: (selector, key, init) =>
      get(selector).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
      ),
    pick(selector, ...options) {
      const el = get(selector);
      if (!(el instanceof HTMLSelectElement)) throw new TypeError(`${selector} is no <select>`);
      for (const option of el.options) option.selected = options.includes(option.text);
      fire(selector, 'input');
      fire(selector, 'change');
    },
  };
}

/**
 * Both frameworks render in a microtask; the second task covers what a render schedules. It waits
 * for another millisecond, because Vue skips a listener that is as old as its event.
 */
const settle = async (): Promise<void> => {
  for (const ms of [0, 2]) await new Promise((resolve) => setTimeout(resolve, ms));
};

/** The code of an error of vibe.js tells a reported difference from a silent one. */
const onAppError = (error: unknown): void => log(/\[VIBE\d+\]/.exec(String(error))?.[0] ?? 'error');
const onError = (event: ErrorEvent | PromiseRejectionEvent): void => {
  event.preventDefault();
  log('uncaught error');
};

/** Runs `snippet` in an app. `html` is the server HTML of its container. */
export async function run(
  createApp: () => App,
  { steps }: Pick<Snippet, 'steps'>,
  html = '',
): Promise<string> {
  logs.length = 0;
  const container = document.createElement('main');
  container.innerHTML = html;
  document.body.append(container);
  let trace = '';
  const record = (label: string) => {
    trace += `# ${label}\n${snapshot(container)}${logs.map((line) => `> ${line}\n`).join('')}`;
    logs.length = 0;
  };
  addEventListener('error', onError);
  addEventListener('unhandledrejection', onError);
  try {
    const app = createApp();
    Reflect.set(app.config, 'errorHandler', onAppError);
    app.mount(container);
    await settle();
    record('mount');
    for (const [i, step] of steps.entries()) {
      await step(pageOf(container));
      await settle();
      record(`step ${i + 1}`);
    }
    app.unmount();
    await settle();
    record('unmount');
  } catch (error) {
    // After an error of vibe.js, the elements of the next steps can be missing.
    // oxlint-disable-next-line no-console -- the test reads it
    if (!trace.includes('[VIBE')) console.log('stopped', String(error));
  }
  removeEventListener('error', onError);
  removeEventListener('unhandledrejection', onError);
  container.remove();
  return trace;
}
