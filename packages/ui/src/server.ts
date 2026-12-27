// Renders an app to one HTML document with the same runtime the browser mounts.
// No second compiler, no streaming, and no router: the root is a component tree.
// A page's `document` is not replaced: jsdom and browsers expose it as a non-configurable
// getter. Node has no document, so the render installs one for the call and removes it.
import { parseHTML } from 'linkedom';
import { vibeError } from './errors.gen.ts';
import { ROWS } from './runtime/hydrate.ts';
import { isAppMounted, type App } from './runtime/app.ts';
import { addTag, isolateHead, setTitle } from './runtime/head.ts';
import { waitForInstalledRouter } from './router/router.ts';
import { markRanges, type ServerRender } from './runtime/hydrateState.ts';
import { setServerProp } from './runtime/serverDom.ts';
import { SERVER_STATE_ID } from './runtime/serverState.ts';

const SHELL = '<!DOCTYPE html><html><head></head><body></body></html>';
const HEAD_ATTR = 'data-vibe-head';
const HTML_NS = 'http://www.w3.org/1999/xhtml';

/** Globals the runtime reads while it builds nodes. Restored after the string is taken. */
const DOM_GLOBALS = [
  'document',
  'Node',
  'Element',
  'Text',
  'Comment',
  'HTMLElement',
  'SVGElement',
  'DocumentFragment',
] as const;

interface Session {
  /** The element `mount()` fills when there is no template. Its children are the document body. */
  root: Element;
  /** The document a template was parsed into; the installed document when there is no template. */
  doc: Document;
  /** Drops the temporary document or the detached host. */
  close(): void;
}

const VOID_TAGS = new Set(
  'area,base,br,col,embed,hr,img,input,link,meta,param,source,track,wbr'.split(','),
);

/** A tag or attribute name with one of these ends early. A browser refuses to create it. */
const UNSAFE_NAME = /[\s"'<>/=]/;

/** Escapes text for an element or a quoted attribute. */
function escapeHtml(value: string): string {
  return (
    value
      .replaceAll('&', '&amp;')
      .replaceAll('"', '&quot;')
      .replaceAll('<', '&lt;')
      // The parser turns a written one into a line feed.
      .replaceAll('\r', '&#13;')
  );
}

/** The start tag of `el` with `attrs`. */
function startTag(el: Element, attrs: readonly Attr[]): string {
  const rendered = attrs
    .filter((attr) => !UNSAFE_NAME.test(attr.name))
    .map((attr) => ` ${attr.name}="${escapeHtml(attr.value)}"`);
  return `<${el.localName}${rendered.join('')}>`;
}

/**
 * The HTML of `node`. Not `outerHTML`: linkedom writes the text of `<title>` and `<textarea>`,
 * the `&` of an attribute and any tag or attribute name as they are.
 */
function nodeHtml(node: Node): string {
  if (node.nodeType === 8) return `<!--${node.nodeValue}-->`;
  if (node.nodeType !== 1) return escapeHtml(node.nodeValue!);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- nodeType 1 is an element
  const el = node as Element;
  const tag = el.localName;
  if (UNSAFE_NAME.test(tag)) return '';
  const start = startTag(el, [...el.attributes]);
  if (VOID_TAGS.has(tag)) return start;
  if ((tag === 'script' || tag === 'style') && el.namespaceURI === HTML_NS) {
    // The parser does not decode this text, so only its end tag can be escaped.
    return `${start}${el.textContent.replaceAll(/<\/(?=script|style)/gi, '<\\/')}</${tag}>`;
  }
  return `${start}${childrenHtml(el)}</${tag}>`;
}

function childrenHtml(el: Element): string {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the tag name says so
  const parent = el.localName === 'template' ? (el as HTMLTemplateElement).content : el;
  const table = el.localName === 'table';
  let html = '';
  let inRows = false;
  for (const node of parent.childNodes) {
    // The parser puts rows that are directly in a table into a tbody, which hydration removes.
    if (table && node.nodeType === 1 && (node.nodeName.toLowerCase() === 'tr') !== inRows) {
      inRows = !inRows;
      html += inRows ? `<tbody ${ROWS}>` : '</tbody>';
    }
    html += nodeHtml(node);
  }
  return inRows ? `${html}</tbody>` : html;
}

/** One head tag, with attributes in name order so the string does not depend on the DOM. */
function elementHtml(el: Element): string {
  const attrs = [...el.attributes];
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; toSorted() is ES2023
  attrs.sort((a, b) => (a.name < b.name ? -1 : 1));
  const start = startTag(el, attrs);
  return el.localName === 'title' ? `${start}${escapeHtml(el.textContent)}</title>` : start;
}

/** The head tags `useHead()` wrote, then the body, as one document. */
function serialize(root: Element): string {
  const head = [...root.ownerDocument.head.querySelectorAll(`[${HEAD_ATTR}]`)]
    .map((node) => elementHtml(node))
    .join('');
  return `<!DOCTYPE html><html><head>${head}</head><body>${childrenHtml(root)}</body></html>`;
}

/** Renders into the document that is already installed, without leaving nodes behind. */
function openHere(template: string | undefined): Session {
  const doc =
    template === undefined ? document : new DOMParser().parseFromString(template, 'text/html');
  const root = template === undefined ? document.createElement('div') : doc.body;
  const head = [...document.head.childNodes];
  document.head.replaceChildren();
  return {
    root,
    doc,
    close() {
      root.remove();
      document.head.replaceChildren(...head);
    },
  };
}

/** Installs a document for a process that has none, and removes it afterwards. */
function openLinkedom(html: string): Session {
  const window = parseHTML(html);
  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const key of DOM_GLOBALS) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    const value = key === 'document' ? window.document : Reflect.get(window, key);
    Object.defineProperty(globalThis, key, {
      configurable: true,
      enumerable: true,
      writable: true,
      value,
    });
  }
  return {
    root: window.document.body,
    doc: window.document,
    close() {
      for (const key of DOM_GLOBALS) {
        const descriptor = previous.get(key);
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    },
  };
}

/** Options for {@link renderToStringAsync}. */
export interface ServerRenderOptions {
  /**
   * A JSON value written into `#vibe-state` in the document head. `readServerState()` returns it.
   * Pass the object from `@usevibejs/query`'s `dehydrate()`. A value JSON cannot write is VIBE5309.
   */
  state?: unknown;
  /**
   * The app's own HTML document, such as the built `index.html`. The app mounts into its
   * `container`, `useHead()` records and the state go into its head, and the whole document is
   * returned, so its charset, `lang`, styles and module script stay. Without it, the app fills the
   * body of an empty document.
   */
  template?: string;
  /**
   * The selector of the one template element the app mounts into, as `hydrate()` later does in the
   * browser. Default `'#app'`. Used only with `template`. No match is VIBE5311, more than one VIBE5312.
   */
  container?: string;
}

/** What `entry-server.ts` receives for one request. */
export interface RenderContext {
  /** The path and search of the request. */
  readonly url: string;
  /** The incoming request. */
  readonly request: Request;
  /** Calls the app's own server in process: pass it to the API client. */
  readonly fetch: typeof fetch;
  /** The app's HTML document, for `ServerRenderOptions.template`. */
  readonly template: string;
}

/** What `entry-server.ts` returns for one request. */
export interface RenderResult {
  readonly html: string;
  readonly status?: number;
  readonly headers?: HeadersInit;
}

/** The `render` export of `entry-server.ts`. */
export type Render = (ctx: RenderContext) => Promise<RenderResult>;

/** JSON for the head script, with `<` escaped so the value cannot close the script element. */
function stateJson(state: unknown): string {
  let json: string | undefined;
  try {
    json = JSON.stringify(state);
  } catch {
    throw vibeError('VIBE5309');
  }
  if (typeof json !== 'string') throw vibeError('VIBE5309');
  return json.replaceAll('<', '\\u003c');
}

/** Inserts the state script when `state` was passed. */
function withState(html: string, state: unknown): string {
  if (state === undefined) return html;
  const tag = `<script type="application/json" id="${SERVER_STATE_ID}">${stateJson(state)}</script>`;
  // A function, because a string would expand `$'` and `$$` in the state.
  return html.replace('<head>', () => `<head>${tag}`);
}

/** The one element of `doc` that `selector` matches. */
function containerOf(doc: Document, selector: string): Element {
  const found = doc.querySelectorAll(selector);
  if (found.length === 0) throw vibeError('VIBE5311', { container: selector });
  if (found.length > 1) throw vibeError('VIBE5312', { container: selector, count: found.length });
  return found[0];
}

/** The template document with the head records and the state script in its head. */
function documentHtml(doc: Document, state: unknown): string {
  // A page that already has a document wrote the records into that document's head.
  if (document !== doc) {
    for (const node of document.head.querySelectorAll(`[${HEAD_ATTR}]`)) {
      if (node.localName === 'title') setTitle(doc.head, node.textContent);
      else addTag(doc.head, doc.importNode(node, true));
    }
  }
  if (state !== undefined) {
    const script = doc.createElement('script');
    script.setAttribute('type', 'application/json');
    script.setAttribute('id', SERVER_STATE_ID);
    script.textContent = stateJson(state);
    // Before the module script, so the state is in the DOM when the client entry runs.
    doc.head.insertBefore(script, doc.head.querySelector('script'));
  }
  return `<!DOCTYPE html>${nodeHtml(doc.documentElement)}`;
}

/** Mounts `app` with range markers around inserted content, which `hydrate()` reads. */
function mountMarked(app: App, container: Element): void {
  const render: ServerRender = { setProp: setServerProp };
  markRanges(render);
  try {
    app.mount(container);
  } finally {
    markRanges(undefined);
  }
  if (render.error) throw render.error[0];
}

/** Mounts `app` and returns the document. The caller has already waited for the router. */
function renderDocument(app: App, options: ServerRenderOptions = {}): string {
  if (isAppMounted(app)) throw vibeError('VIBE5306');
  const { template, state } = options;
  const session =
    typeof document === 'undefined' ? openLinkedom(template ?? SHELL) : openHere(template);
  const restoreHead = isolateHead();
  try {
    if (template === undefined) {
      mountMarked(app, session.root);
      return withState(serialize(session.root), state);
    }
    mountMarked(app, containerOf(session.doc, options.container ?? '#app'));
    return documentHtml(session.doc, state);
  } finally {
    try {
      // Also after an error: the effects and head records of this render must not stay.
      if (isAppMounted(app)) app.unmount();
    } finally {
      restoreHead();
      session.close();
    }
  }
}

/**
 * Mounts `app` and returns one HTML document. `useHead()` records are written into the head.
 * The app is unmounted before this returns, and it cannot be mounted again (VIBE5306).
 * An error that no `onErrorCaptured` hook handles is thrown, after `app.config.errorHandler` saw it.
 * Streaming HTML is a later release. This render does not wait for the router: a route's first
 * navigation is still running, so use {@link renderToStringAsync} for a routed app.
 */
export function renderToString(app: App): string {
  return renderDocument(app);
}

/**
 * Mounts `app` after its router finishes the first navigation, then returns one HTML document.
 * An app with no router renders the same tree as `renderToString()`. `options.state` is embedded
 * as JSON for `readServerState()`, and `options.template` renders into the app's own document.
 * There is no streamed HTML. The app cannot be mounted again
 * (VIBE5306).
 */
export async function renderToStringAsync(
  app: App,
  options?: ServerRenderOptions,
): Promise<string> {
  if (isAppMounted(app)) throw vibeError('VIBE5306');
  await waitForInstalledRouter(app);
  return renderDocument(app, options);
}
