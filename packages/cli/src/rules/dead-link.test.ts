import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

const page = `import type { Component } from '@usevibejs/ui';\ndeclare const Page: Component;\n`;
const ROUTES = `import { defineRoutes, type Router } from '@usevibejs/ui/router';
${page}
export const routes = defineRoutes([
  { path: '/', name: 'home', component: Page },
  { path: '/todos', name: 'todos', component: Page },
  { path: '/todos/new', component: Page },
  { path: '/todos/:id', name: 'todo', component: Page },
  { path: '/users', component: Page, children: [
    { path: ':id(\\\\d+)/edit', name: 'edit-user', component: Page },
    { path: 'by/:name?', component: Page },
  ] },
  { path: '/files/:path+', component: Page },
  { path: '/docs/:path*', component: Page },
  { path: '/raw/:path(.*)', component: Page },
  { path: '/\u00fcber uns', component: Page },
  { path: '/:lang(en|tr)?/about', component: Page },
  { path: '/people', redirect: '/users' },
  { path: '/persons', redirect: /*!VIBE8703*/'/userz' },
  { path: '/tasks', redirect: { name: 'todos' } },
  { path: '/works', redirect: { name: /*!VIBE8703*/'todoz' } },
  { path: '/work', redirect: { name: /*!VIBE8703*/'todo' } },
  { path: '/work/other', redirect: { name: /*!VIBE8703*/'todo', params: {} } },
  { path: '/work/first', redirect: { name: 'todo', params: { id: '1' } } },
  { path: '/work/:id', redirect: (to) => ({ name: 'todo', params: to.params }) },
  { path: '/work/:id/show', redirect: (to) => ({ name: 'todo', params: { ...to.params } }) },
  { path: '/work/:id/open', redirect: ({ params: { id } }) => ({ name: 'todo', params: { id } }) },
  { path: '/old', component: Page, beforeEnter: () => /*!VIBE8703*/'/newer' },
  { path: '/older', component: Page, beforeEnter: [(to) => { if (to.hash) return (/*!VIBE8703*/'/newer'); return to.query.a ? '/' : /*!VIBE8703*/'/new'; }] },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: Page },
]);
declare module '@usevibejs/ui/router' {
  interface Register { router: Router<typeof routes> }
}
`;

const script: Record<string, string> = {
  push: `() => { router.push(/*!VIBE8703*/'/todoz'); router.replace(/*!VIBE8703*/'/todo/1'); router.resolve(/*!VIBE8703*/\`/user\`); }`,
  'a change of the location outside of a component': `() => { location.href = '/todos'; }`,
  'an object with a path': `() => router.push({ path: /*!VIBE8703*/'/todoz', query: { a: '1' } })`,
  'both branches': `(a: boolean) => router.push(a ? '/todos' : /*!VIBE8703*/'/todoz')`,
  'a template literal': `(id: string) => { router.push(/*!VIBE8703*/\`/todo/\${id}\`); router.push(/*!VIBE8703*/\`/todos/\${id}/edit\`); router.push(/*!VIBE8703*/\`/todos\${id}x/\${id}/a\`); }`,
  'more segments than the route': `() => router.push(/*!VIBE8703*/'/todos/1/2')`,
  'fewer segments than the route': `() => { router.push(/*!VIBE8703*/'/files'); router.push(/*!VIBE8703*/'/raw'); }`,
  'a param that its regex refuses': `() => { router.push(/*!VIBE8703*/'/xx/about'); router.push(/*!VIBE8703*/'/users/ada/edit'); }`,
  'a constant': `() => { const to = '/todoz'; router.push(/*!VIBE8703*/to); router.push((/*!VIBE8703*/to)); }`,
  'a constant with a wide type': `(id: string) => { const a: string = '/todoz'; const b = \`/todo/\${id}\`; router.push(/*!VIBE8703*/a); router.push(id ? /*!VIBE8703*/b : a.trim()); }`,
  'a constant that chooses': `(open: boolean) => { const to: string = open ? '/todos' : ('/todoz'); router.push(/*!VIBE8703*/to); }`,
  'a union of literals': `(to: '/todos' | '/todoz') => router.push(/*!VIBE8703*/to)`,
  'a list of links': `() => { const links = [{ to: '/todos' }, { to: '/todoz' }, null!]; for (const link of links) router.push(/*!VIBE8703*/link.to); }`,
  'a shorthand': `() => { const to: string = '/todoz'; const own = { to }; const links = [{ to: '/todos' }, { to }]; router.push(/*!VIBE8703*/own.to); router.push(/*!VIBE8703*/links[1].to); }`,
  'an object of links': `() => { const links = { list: '/todoz' }; router.push(/*!VIBE8703*/links.list); }`,
  'a computed or a block that the rule does not follow': `(a: () => string) => { const b = computed(a); const c = () => { return '/todoz'; }; router.push(b.value); router.push(c()); router.push(computed(c).value); let d = '/todoz' as string; router.push(d); let e: string; e = '/x'; router.push(e); const f = { get to(): string { return '/todoz'; } }; router.push(f.to); }`,
  'an own function': `() => { const todo = (id: string) => \`/todo/\${id}\`; router.push(/*!VIBE8703*/todo('1')); }`,
  'a guard': `() => { router.beforeEach((to) => { if (to.name === 'home') return /*!VIBE8703*/'/loginn'; return true; }); router.beforeEach(async () => /*!VIBE8703*/'/loginn'); }`,
  'a typed value': `() => { const to: RouteLocationRaw = /*!VIBE8703*/'/todoz'; const all: { to: RouteLocationRaw }[] = [{ to: /*!VIBE8703*/'/todoz' }]; return [to, all]; }`,

  'paths of the app': `() => { for (const to of ['/', '/todos', '/todos/', '/TODOS/new', '/todos/12?a=1#b', '/users/7/edit', '/users/by', '/users/by/ada', '/files/a', '/files/a/b', '/docs', '/docs/a/b', '/raw/a/b', '/%C3%BCber%20uns', '/\u00fcber uns', '/people', '/about', '/tr/about'] as const) router.push(to); }`,
  'unknown parts': `(id: string, rest: string) => {
    router.push(\`/todos/\${id}\`); router.push(\`/todos\${rest}\`); router.push(\`/todos/\${id}?tab=\${rest}\`); router.push(\`/users/\${id}/edit\`);
    router.push(\`/\${rest}\`); router.push(\`/\${rest}/new\`); router.push(\`/\${rest}/7/edit\`); router.push(\`/docs/\${rest}/b\`); router.push(\`/to\${rest}\`); router.push(\`/files/x-\${id}/\${rest}\`);
    router.push(\`\${rest}/todoz\`); router.push(\`/users/by\${rest}\`);
  }`,
  'values that the code does not tell': `(a: string, load: () => string, o: { to: string }) => { let b = '/todoz'; b = a; const { to } = o; router.push(a); router.push(b); router.push(to); router.push(o.to); router.push(load()); router.push(a.slice(1)); router.push({ query: {} }); router.push([a][0]); const c = [{ to: a }]; router.push(c[0].to); }`,
  'names, which the types check': `() => { router.push({ name: 'todo', params: { id: 1 } }); router.push({ name: 'not-found', params: { pathMatch: ['x'] } }); }`,
  'strings that are no links': `() => { const list = ['a']; list.push('/todoz'); void 'a'.replace('/x', '/todoz'); fetch('/todoz'); const o = { path: '/todoz', to: '/todoz', name: 'todoz' }; list.push(); return o; }`,
  'relative and external links': `() => { router.push('?page=2'); router.push('#top'); router.push('//example.com/x'); }`,
};

const template: Record<string, string> = {
  'a bound to': `<RouterLink :to="/*!VIBE8703*/'/todoz'">x</RouterLink><RouterLink :to="/*!VIBE8703*/\`/todo/\${id}\`">x</RouterLink>`,
  'a constant': `<RouterLink :to="/*!VIBE8703*/typo">x</RouterLink><RouterLink :to="/*!VIBE8703*/current">x</RouterLink>`,
  'a list': `<RouterLink v-for="link in links" :key="link.to" :to="/*!VIBE8703*/link.to">x</RouterLink>`,
  'an event': `<button @click="router.push(/*!VIBE8703*/'/todoz')">x</button>`,
  'an anchor': `<a :href="/*!VIBE8703*/\`/todo/\${id}\`">x</a><a :href="/*!VIBE8703*/typo">x</a>`,

  'links that lead somewhere': `<RouterLink to="/todos">x</RouterLink><RouterLink :to="{ name: 'todo', params: { id } }">x</RouterLink><RouterLink :to="\`/todos/\${id}\`">x</RouterLink><RouterLink :to="props.to">x</RouterLink>`,
  'a relative link': `<RouterLink :to="/*!VIBE8703*/'new'">x</RouterLink><RouterLink :to="/*!VIBE8703*/'../todos'">x</RouterLink><RouterLink :to="/*!VIBE8703*/near">x</RouterLink><RouterLink to="#top">x</RouterLink><RouterLink to="?a=1">x</RouterLink><RouterLink to="https://example.com">x</RouterLink><RouterLink :to="\`\${id}/a\`">x</RouterLink>`,
  'an anchor that loads the app again': `<a :href="/*!VIBE8703*/'/todos'">x</a><a :href="/*!VIBE8703*/\`/todos/\${id}\`">x</a><a :href="/*!VIBE8703*/'/'">x</a><a target="_blank" href="/todos">x</a><a href="/todos" @click.prevent="router.push('/todos')">x</a><a href="/todos" rel="external">x</a><a href="/todos" v-bind="$attrs">x</a><a href="/en/about">x</a>`,
  'a change of the location': `<a @focus="leave" @blur="go" @focus="signOut">x</a>`,
  'anchors that the router does not show': `<a href="#top">x</a><a>x</a><a href="https://example.com/todoz">x</a><a href="//example.com/todos">x</a><a :href="id">x</a><a v-bind="$attrs">x</a>`,
  'anchors that the server or a file answers': `<a href="/api/todos.csv">x</a><a href="/api/todoz">x</a><a :href="\`/api/\${id}\`">x</a><a href="/manual.pdf">x</a><a href="/press">x</a><a href="/press/kit?a">x</a><a href="/auth/github">x</a><a href="/export" download>x</a>`,
};

const files = {
  'ui/src/routes.ts': ROUTES,
  'ui/public/press/kit': '',
  'server/src/app.module.ts': `export const appOptions = { basePath: '/api' };\nexport const login = "/auth/github";\n`,
  'server/src/app.module.test.ts': `export const other = '/todoz';\n`,
  'tsconfig.json': `{ "extends": "./tsconfig.options.json", "include": ["src", "ui"] }`,
};

let ts: Awaited<ReturnType<typeof runCases>>;
let vibe: typeof ts;
beforeAll(async () => {
  ts = await runCases('.ts', script, files, (source) =>
    [
      `import { computed } from '@usevibejs/ui';\nimport { useRouter, type RouteLocationRaw } from '@usevibejs/ui/router';`,
      `const router = useRouter();\nexport const run = ${source};\n`,
    ].join('\n'),
  );
  vibe = await runCases('.vibe', template, files, (source) =>
    [
      `<script setup lang="ts">\nimport { computed } from '@usevibejs/ui';`,
      `import { RouterLink, useRouter } from '@usevibejs/ui/router';`,
      `const props = defineProps<{ id: string; to: string }>();\nconst router = useRouter();`,
      `const typo: string = '/todoz';\nconst near: string = 'new';\nconst go = () => { const path = '/users'; /*!VIBE8703*/location.href = path; /*!VIBE8703*/window.location.assign(\`/todos/\${props.id}\`); location.replace('/api/file'); document.location = props.id; title.href = '/todos'; };\n/*!VIBE8703*/location.href = '/todos'; function leave() { /*!VIBE8703*/location.href = '/users'; }\nconst signOut = () => { location.href = '/'; };\nconst title = { href: '' };\nconst current = computed(() => \`/todo/\${props.id}\`);`,
      `const links = [{ to: '/todos', text: 'a' }, { to: '/todoz', text: 'b' }];`,
      `</script>\n\n<template>\n  ${source}\n</template>\n`,
    ].join('\n'),
  );
}, 60_000);

const home = `{ path: '/', component: Page }`;
/** The kinds of link that are reported when no literal route matches `/todoz`. */
async function kinds(routes: string, more: Record<string, string> = {}) {
  const { diagnostics } = await runOn({
    'tsconfig.json': files['tsconfig.json'],
    'server/src/app.module.ts': files['server/src/app.module.ts'],
    'ui/src/routes.ts': `import { defineRoutes } from '@usevibejs/ui/router';\n${page}\nconst NotFoundPage = Page;\nconst path = '/x';\nexport const routes = defineRoutes(${routes});\n`,
    'ui/src/App.vibe': `<script setup lang="ts">
import { RouterLink } from '@usevibejs/ui/router';
</script>
<template><RouterLink to="/todoz">x</RouterLink><a href="/todoz">x</a></template>
`,
    ...more,
  });
  const links = diagnostics.filter((d) => d.code === 'VIBE8703');
  return links.map((d) => (d.range.start.character < 40 ? 'RouterLink' : 'a'));
}

/** Creates the router with `routes`. */
const router = (routes: string) => ({
  'ui/src/main.ts': `import { createMemoryHistory, createRouter } from '@usevibejs/ui/router';\nimport { routes } from './routes.ts';\nexport const router = createRouter({ history: createMemoryHistory(), ${routes} });\n`,
});

describe('VIBE8703', () => {
  it.each(Object.keys(script))('in script: %s', (title) => {
    const { reported, marked } = ts(title);
    expect(reported.toSorted()).toEqual(marked.toSorted());
  });

  it.each(Object.keys(template))('in a template: %s', (title) => {
    const { reported, marked } = vibe(title);
    expect(reported).toEqual(marked);
  });

  it('checks a plain attribute', async () => {
    const { diagnostics } = await runOn({
      ...files,
      'src/App.vibe': `<script setup lang="ts">
import { RouterLink } from '@usevibejs/ui/router';
</script>
<template>
  <RouterLink to="/todoz">x</RouterLink>
  <a href="/todo/1">x</a>
</template>
`,
    });
    const found = diagnostics.filter((d) => d.file === 'src/App.vibe');
    expect(found).toMatchObject([
      { code: 'VIBE8703', loc: 'src/App.vibe:5:18', message: expect.stringContaining('/todoz') },
      { code: 'VIBE8703', loc: 'src/App.vibe:6:11' },
    ]);
  }, 60_000);

  it('checks the routes file itself', async () => {
    const { diagnostics } = await runOn(files);
    const marks = ROUTES.split('\n').flatMap((line, i) =>
      line
        .split('/*!')
        .slice(1)
        .map(() => i + 1),
    );
    expect(diagnostics.map((d) => [d.file, d.range.start.line + 1])).toEqual(
      marks.map((line) => ['ui/src/routes.ts', line]),
    );
  }, 60_000);

  it.each([
    [`{ path: '/:pathMatch(.*)*', component: Page }`],
    [`{ path: '/:catchAll(.+)', component: Page }`],
    [`{ path: '/:path*', name: 'not-found', component: Page }`],
    [`{ path: '/:path+', name: '404', component: Page }`],
    [`{ path: '/:rest(.*)', redirect: '/' }`],
  ])('does not count %s as the page of a link', async (route) => {
    expect(await kinds(`[${home}, ${route}]`)).toEqual(['RouterLink', 'a']);
  });

  it.each([
    [`[${home}, { path: '/:slug(.*)*', component: Page }]`],
    [`[${home}, { path: '/:page', component: Page }]`],
    [`[${home}, { path, component: Page }]`],
    [`[${home}, ...[{ path: '/a', component: Page }]]`],
    [`[{ path: '/a', component: Page, children: [...[]] , ...{} }]`],
    [`[{ path: '/a', component: Page, children: [].concat([]) }]`],
    [`[]`],
    [`path as never`],
  ])('reports nothing when the routes %s can match every path', async (routes) => {
    expect(await kinds(routes)).toEqual([]);
  });

  it('reports nothing without a routes file', async () => {
    const { diagnostics } = await runOn({
      'src/run.ts': `import { useRouter } from '@usevibejs/ui/router';\nvoid useRouter().push('/todoz');\n`,
    });
    expect(diagnostics).toEqual([]);
  });

  it('checks no anchor when the router has a base or the server is not known', async () => {
    const base = `import { createWebHistory } from '@usevibejs/ui/router';\nexport const history = createWebHistory('/app');\n`;
    expect(await kinds(`[${home}]`, { 'ui/src/main.ts': base })).toEqual(['RouterLink']);
    expect(await kinds(`[${home}]`, { 'server/src/app.module.ts': '' })).toEqual(['RouterLink']);
  });

  it('reports nothing when the router gets more routes', async () => {
    expect(await kinds(`[${home}]`, router('routes: [...routes]'))).toEqual([]);
    expect(await kinds(`[${home}]`, router('routes: routes'))).toEqual(['RouterLink', 'a']);
    expect(await kinds(`[${home}]`, router('routes'))).toEqual(['RouterLink', 'a']);
  });

  it('checks no name when a name is not a literal', async () => {
    const routes = `[${home}, { path: '/a', name: path, redirect: { name: 'b' } }]`;
    expect(await kinds(routes)).toEqual(['RouterLink', 'a']);
  });
}, 60_000);
