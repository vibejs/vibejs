import type { GeneratorKind, Names } from './plan.ts';

const pascal = (s: string) => s[0].toUpperCase() + s.slice(1);
/** `blogPosts` and `BlogPosts` → `blog-posts`. */
export const hyphenate = (s: string): string =>
  s.replaceAll(/(?<=[a-z0-9])([A-Z])/g, '-$1').toLowerCase();

/** An import as oxfmt writes it: on one line when it fits into 100 characters. */
function importLine(names: string[], from: string): string {
  const line = `import { ${names.join(', ')} } from '${from}';`;
  return line.length <= 100 ? line : `import {\n  ${names.join(',\n  ')},\n} from '${from}';`;
}

function resource({ name, singular, access }: Names): Record<string, string> {
  const Plural = pascal(name);
  const One = pascal(singular);
  const code = `${hyphenate(singular).replaceAll('-', '_').toUpperCase()}_NOT_FOUND`;
  const who = `access: '${access}',`;
  const contract = `../../../contracts/src/${name}.contract.ts`;
  const notFound = `ctx.fail('${code}', \`No ${singular} \${ctx.params.id}\`)`;
  return {
    [`contracts/src/${name}.contract.ts`]: `import { defineContract, del, get, patch, post } from '@usevibejs/contract';
import * as v from 'valibot';

/** The id of one ${singular}. The brand keeps the server from taking the id of another record. */
export const ${One}Id = v.pipe(v.string(), v.brand('${One}Id'));
export type ${One}Id = v.InferOutput<typeof ${One}Id>;
const params = v.object({ id: ${One}Id });

export const ${One} = v.object({ id: ${One}Id, name: v.string() });
export type ${One} = v.InferOutput<typeof ${One}>;

export const Create${One} = v.object({
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
});
export type Create${One} = v.InferOutput<typeof Create${One}>;

export const ${name} = defineContract('/${hyphenate(name)}', {
  list: get('/', {
    ${who}
    response: v.array(${One}),
  }),
  get: get('/:id', {
    ${who}
    params,
    response: ${One},
    errors: { ${code}: 404 },
  }),
  create: post('/', {
    ${who}
    invalidates: ['list'],
    body: Create${One},
    response: ${One},
  }),
  update: patch('/:id', {
    ${who}
    invalidates: ['list', 'get'],
    params,
    body: Create${One},
    response: ${One},
    errors: { ${code}: 404 },
  }),
  remove: del('/:id', {
    ${who}
    invalidates: ['list', 'get'],
    params,
    errors: { ${code}: 404 },
  }),
});
`,
    [`server/src/${name}/${name}.service.ts`]: `import * as v from 'valibot';
${importLine([`${One}Id`, `type Create${One}`, `type ${One}`], contract)}

export class ${Plural}Service {
  readonly #items = new Map<${One}Id, ${One}>();

  list(): ${One}[] {
    return [...this.#items.values()];
  }

  get(id: ${One}Id): ${One} | undefined {
    return this.#items.get(id);
  }

  create(input: Create${One}): ${One} {
    const item = { ...input, id: v.parse(${One}Id, crypto.randomUUID()) };
    this.#items.set(item.id, item);
    return item;
  }

  /** Replaces the fields of \`id\`; \`undefined\` when there is none. */
  update(id: ${One}Id, input: Create${One}): ${One} | undefined {
    if (!this.#items.has(id)) return undefined;
    const item = { ...input, id };
    this.#items.set(id, item);
    return item;
  }

  /** Removes \`id\`; \`false\` when there is none. */
  remove(id: ${One}Id): boolean {
    return this.#items.delete(id);
  }
}
`,
    [`server/src/${name}/${name}.controller.ts`]: `import { Controller, Handle, inject, type Ctx } from '@usevibejs/server';
import { ${name}, type ${One} } from '${contract}';
import { ${Plural}Service } from './${name}.service.ts';

@Controller(${name})
export class ${Plural}Controller {
  private readonly ${name} = inject(${Plural}Service);

  @Handle(${name}.list)
  list(): ${One}[] {
    return this.${name}.list();
  }

  @Handle(${name}.get)
  get(ctx: Ctx<typeof ${name}.get>): ${One} {
    const item = this.${name}.get(ctx.params.id);
    return item ?? ${notFound};
  }

  @Handle(${name}.create)
  create(ctx: Ctx<typeof ${name}.create>): ${One} {
    return this.${name}.create(ctx.body);
  }

  @Handle(${name}.update)
  update(ctx: Ctx<typeof ${name}.update>): ${One} {
    const item = this.${name}.update(ctx.params.id, ctx.body);
    return item ?? ${notFound};
  }

  @Handle(${name}.remove)
  remove(ctx: Ctx<typeof ${name}.remove>): void {
    if (!this.${name}.remove(ctx.params.id)) {
      ${notFound};
    }
  }
}
`,
    [`server/src/${name}/${name}.module.ts`]: `import { Module } from '@usevibejs/server';
import { ${Plural}Controller } from './${name}.controller.ts';
import { ${Plural}Service } from './${name}.service.ts';

@Module({ providers: [${Plural}Service], controllers: [${Plural}Controller] })
export class ${Plural}Module {}
`,
    [`server/src/${name}/${name}.controller.test.ts`]: `import { createClient } from '@usevibejs/contract';
import { JsonLogger } from '@usevibejs/server';
import { Test } from '@usevibejs/server/testing';
import { expect, it } from 'vitest';
import { ${name} } from '${contract}';
import { AppModule, appOptions } from '../app.module.ts';

async function setup() {
  const app = await Test.createTestingModule({
    imports: [AppModule],
    ...appOptions,
    logger: new JsonLogger({ level: 'silent' }),
  }).compile();
  const client = createClient({ ${name} }, { baseUrl: '/api', fetch: app.fetch });
  return { app, api: client.${name} };
}

it('creates, reads, updates, lists and removes ${name}', async () => {
  const { app, api } = await setup();
  const created = await api.create({ body: { name: 'First' } });
  if (!created.ok) throw new Error(created.error.code);
  const { id } = created.data;
  const found = await api.get({ params: { id } });
  expect(found).toMatchObject({ ok: true, data: { id, name: 'First' } });
  const updated = await api.update({ params: { id }, body: { name: 'Second' } });
  expect(updated).toMatchObject({ ok: true, data: { id, name: 'Second' } });
  expect(await api.list()).toMatchObject({ ok: true, data: [{ id, name: 'Second' }] });
  expect(await api.remove({ params: { id } })).toMatchObject({ ok: true });
  expect(await api.list()).toMatchObject({ ok: true, data: [] });
  await app.close();
});

it('answers an unknown id with ${code}', async () => {
  const { app, api } = await setup();
  const params = { id: 'missing' };
  const results = [
    await api.get({ params }),
    await api.update({ params, body: { name: 'First' } }),
    await api.remove({ params }),
  ];
  for (const r of results) {
    expect(r).toMatchObject({ ok: false, error: { code: '${code}', status: 404 } });
  }
  await app.close();
});
`,
    ...listPage(name),
  };
}

/** The page that lists a resource, with its loading, empty and error state. */
function listPage(resourceName: string): Record<string, string> {
  const file = `${pascal(resourceName)}Page`;
  const { title, path } = pageRoute(file);
  const words = hyphenate(resourceName).replaceAll('-', ' ');
  return {
    [`ui/src/pages/${file}.vibe`]: `<script setup lang="ts">
import { inject, useAsync } from '@usevibejs/ui';
import { API } from '../api.ts';

const api = inject(API);
// Loads on mount, and again after a call whose route names this list in \`invalidates\`.
const { data, error } = useAsync((signal) => api.${resourceName}.list(undefined, { signal }));
</script>

<template>
  <h1>${title}</h1>
  <p v-if="error" role="alert">{{ error.code }}</p>
  <p v-else-if="!data">Loading...</p>
  <p v-else-if="data.length === 0">No ${words} yet.</p>
  <ul v-else>
    <li v-for="item in data" :key="item.id">{{ item.name }}</li>
  </ul>
</template>
`,
    [`ui/src/pages/${file}.test.ts`]: `import { createMemoryHistory, createRouter } from '@usevibejs/ui/router';
import { flushPromises, mount } from '@usevibejs/ui/testing';
import { expect, it } from 'vitest';
import App from '../App.vibe';
import { API, createApi } from '../api.ts';
import { routes } from '../routes.ts';

/** The app at \`${path}\` with an API whose fetch answers \`response\`. */
async function render(response: Response) {
  const router = createRouter({ history: createMemoryHistory(), routes });
  await router.push('${path}');
  const api = createApi(async () => response);
  const wrapper = mount(App, { plugins: [router], provide: { [API]: api } });
  expect(wrapper.text()).toContain('Loading...');
  await flushPromises();
  return wrapper;
}

it('lists the ${words} at ${path}', async () => {
  const wrapper = await render(Response.json([{ id: '1', name: 'First' }]));
  expect(wrapper.get('h1').text()).toBe('${title}');
  expect(wrapper.findAll('li').map((item) => item.text())).toEqual(['First']);
});

it('says that there are no ${words}', async () => {
  const wrapper = await render(Response.json([]));
  expect(wrapper.text()).toContain('No ${words} yet.');
});

it('shows the code of a failed request', async () => {
  const wrapper = await render(new Response('down', { status: 503 }));
  expect(wrapper.get('[role="alert"]').text()).toBe('UNEXPECTED_RESPONSE');
});
`,
  };
}

function component({ name }: Names): Record<string, string> {
  const css = hyphenate(name);
  return {
    [`ui/src/components/${name}.vibe`]: `<script setup lang="ts">
defineProps<{ title: string }>();
</script>

<template>
  <div class="${css}">{{ title }}</div>
</template>
`,
    [`ui/src/components/${name}.test.ts`]: `import { mount } from '@usevibejs/ui/testing';
import { expect, it } from 'vitest';
import ${name} from './${name}.vibe';

it('renders its title', () => {
  const wrapper = mount(${name}, { props: { title: 'Hello' } });
  expect(wrapper.get('.${css}').text()).toBe('Hello');
});
`,
  };
}

/** The heading and route path of a page: `UsersPage` → `Users`, `/users`. */
export function pageRoute(name: string): { title: string; path: string } {
  const title = name.slice(0, -'Page'.length);
  return { title, path: `/${hyphenate(title)}` };
}

function page({ name }: Names): Record<string, string> {
  const { title, path } = pageRoute(name);
  return {
    [`ui/src/pages/${name}.vibe`]: `<template>
  <h1>${title}</h1>
</template>
`,
    [`ui/src/pages/${name}.test.ts`]: `import { createMemoryHistory, createRouter } from '@usevibejs/ui/router';
import { mount } from '@usevibejs/ui/testing';
import { expect, it } from 'vitest';
import App from '../App.vibe';
import { routes } from '../routes.ts';

it('shows the ${title} page at ${path}', async () => {
  const router = createRouter({ history: createMemoryHistory(), routes });
  await router.push('${path}');
  const wrapper = mount(App, { plugins: [router] });
  expect(wrapper.get('h1').text()).toBe('${title}');
});
`,
  };
}

function ssr(): Record<string, string> {
  return {
    'ui/src/entry-server.ts': `import { createApp } from '@usevibejs/ui';
import { createMemoryHistory, createRouter } from '@usevibejs/ui/router';
import { renderToStringAsync, type Render } from '@usevibejs/ui/server';
import App from './App.vibe';
import { API, createApi } from './api.ts';
import { routes } from './routes.ts';

/** Renders one page request on the server. \`vibejs build\` bundles it into ui/dist-server. */
export const render: Render = async ({ url, request, template, fetch }) => {
  const router = createRouter({ history: createMemoryHistory('', url), routes });
  const api = createApi(fetch, new URL('/api', request.url).href);
  const app = createApp(App).use(router).provide(API, api);
  return { html: await renderToStringAsync(app, { template }) };
};
`,
    'ui/src/entry-server.test.ts': `// @vitest-environment node
// As on the server: no DOM globals, so the render runs on linkedom.
import { expect, it } from 'vitest';
import { render } from './entry-server.ts';

it('renders the page of the request into the template', async () => {
  const urls: string[] = [];
  const { html } = await render({
    url: '/',
    request: new Request('http://app.test/'),
    fetch: async (input) => {
      urls.push(input instanceof Request ? input.url : String(input));
      return Response.json({ status: 'ok' });
    },
    template: '<html><head></head><body><div id="app"></div></body></html>',
  });
  expect(html).toContain('<div id="app">');
  expect(html).not.toContain('<div id="app"></div>');
  // The home page loads the API status on the page's own origin.
  expect(urls).toEqual(['http://app.test/api/health']);
});
`,
  };
}

/** The files `vibejs generate` writes, by project-relative POSIX path. */
export const files = (kind: GeneratorKind, n: Names): Record<string, string> =>
  ({ resource, component, page, ssr })[kind](n);
