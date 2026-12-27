// Runs every snippet with Vue and with vibe.js in one browser page and compares what can be
// observed. A difference has to be in `differences`, with what the guide says about it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { ConformancePage } from './client.ts';
import { conformance, errorsOf, failsInVue } from './compile.ts';
import { differences } from './differences.ts';
import { snippets } from './snippets/index.ts';

declare const page: ConformancePage;

const guide = readFileSync(
  new URL('../../../../docs/guides/coming-from-vue.md', import.meta.url),
  'utf8',
);
/** Warnings of Vue, and steps that a snippet does not have an element for. */
const problems: string[] = [];
let server: ViteDevServer;
let tab: Page;
let close = async (): Promise<void> => {};
let render: typeof import('./server.ts').render;

beforeAll(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('.', import.meta.url)),
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    plugins: [conformance()],
    optimizeDeps: { noDiscovery: true },
    define: { __VUE_OPTIONS_API__: true, __VUE_PROD_DEVTOOLS__: false },
    server: { port: 0, watch: null, hmr: false },
  });
  server.middlewares.use('/page', (_, response) => {
    response.setHeader('content-type', 'text/html');
    response.end('<!doctype html><body><script type="module" src="/client.ts"></script>');
  });
  await server.listen();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Vite does not type the module
  ({ render } = (await server.ssrLoadModule('/server.ts')) as typeof import('./server.ts'));
  const browser = await chromium.launch();
  close = () => browser.close();
  tab = await browser.newPage();
  tab.on('console', (message) => {
    if (/^\[Vue warn\]|^stopped/.test(message.text())) problems.push(message.text());
  });
  await tab.goto(`${server.resolvedUrls!.local[0]}page`);
  await tab.waitForFunction(() => 'page' in globalThis);
}, 120_000);

afterAll(async () => {
  await close();
  await server.close();
});

/** What can be observed of a snippet in one framework: in the page, from the server, hydrated. */
type Behavior = Partial<Record<'page' | 'server' | 'hydrated', string>>;

/** The behavior of a snippet in both frameworks, or the code of the error that vibe.js reports. */
async function run(name: string): Promise<{ vue: Behavior; vibe: Behavior; error?: string }> {
  const vue: Behavior = { page: await tab.evaluate((n) => page.vue(n), name) };
  const [compileError] = errorsOf(name);
  if (compileError) return { vue, vibe: {}, error: compileError };
  const vibe: Behavior = { page: await tab.evaluate((n) => page.vibe(n), name) };
  const error = /\[(VIBE\d+)\]/.exec(vibe.page ?? '')?.[1];
  if (error) return { vue, vibe, error };
  const [vueHtml, vibeHtml] = [await render.vue(name), await render.vibe(name)];
  vue.server = await tab.evaluate((html) => page.parse(html), vueHtml);
  vibe.server = await tab.evaluate((html) => page.parse(html), vibeHtml);
  vue.hydrated = await tab.evaluate(([n, h]) => page.hydrateVue(n, h), [name, vueHtml]);
  vibe.hydrated = await tab.evaluate(([n, h]) => page.hydrateVibe(n, h), [name, vibeHtml]);
  return { vue, vibe };
}

const names = Object.keys(snippets);
const listed = Object.entries(differences);
const failing = names.filter(failsInVue);

it.each(names.filter((name) => !(name in differences) && !failing.includes(name)))(
  'behaves as in Vue: %s',
  async (name) => {
    const { vue, vibe, error } = await run(name);
    expect(error).toBeUndefined();
    expect(vibe).toEqual(vue);
  },
);

it.each(failing)('is an error in both: %s', (name) => {
  expect(errorsOf(name)).not.toEqual([]);
});

// An entry whose difference is gone fails too, so that the list and the guide stay true.
it.each(listed.filter(([, difference]) => 'guide' in difference))(
  'differs as the guide says: %s',
  async (name) => {
    const { vue, vibe, error } = await run(name);
    expect(error).toBeUndefined();
    expect(vibe).not.toEqual(vue);
  },
);

it.each(
  listed.flatMap(([name, difference]) => ('error' in difference ? [[name, difference.error]] : [])),
)('is an error in vibe.js: %s, %s', async (name, code) => {
  const { error } = await run(name);
  expect([...errorsOf(name), error]).toContain(code);
});

it('every snippet is valid in Vue and does not stop', () => {
  expect(problems).toEqual([]);
});

it.each(listed)('is a snippet that the guide explains: %s', (name, difference) => {
  expect(names).toContain(name);
  expect(guide).toContain('error' in difference ? difference.error : difference.guide);
});
