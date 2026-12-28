import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Expression, Node, ObjectLiteralExpression } from 'typescript/ast';
import type { Type } from 'typescript/sync';
import { ROUTES, uiRoutes, type UiRoute } from '../commands/routes.ts';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { template } from './template.ts';

/** Stands in a link for a part that is not known; `URL` keeps it as it is. */
const ANY = '~any~';

interface Param {
  name: string;
  test: RegExp;
  optional: boolean;
  repeatable: boolean;
}
type Segment = string | Param;

/** The segments of a path as the router compares them: encoded, in lower case, without a query. */
const segmentsOf = (path: string): string[] =>
  new URL(path, 'http://x/').pathname.toLowerCase().split('/').filter(Boolean);

/** The segments of a route path; `/` in a custom regex is not allowed by the router. */
function parseRoute(path: string): Segment[] {
  return path.split('/').flatMap((segment): Segment[] => {
    const param = /^:(\w+)(?:\((.*)\))?([?*+]?)$/.exec(segment);
    if (!param) return segmentsOf(`/${segment}`);
    const [, name, regex = '[^/]+', modifier] = param;
    const test = new RegExp(`^(?:${regex})$`, 'i');
    const one: Param = { name, test, optional: false, repeatable: false };
    // `/:path(.*)` also matches several segments.
    const repeatable = /[*+]/.test(modifier) || test.test('a/b');
    const more: Param = { ...one, optional: true, repeatable: true };
    if (modifier === '?' || modifier === '*')
      return [repeatable ? more : { ...one, optional: true }];
    return repeatable ? [one, more] : [one];
  });
}

/** Whether a path of the route can equal the link, for some value of its unknown parts. */
function overlaps(route: readonly Segment[], link: readonly string[]): boolean {
  const [segment, ...rest] = route;
  if (!link.length) {
    return route.every((s) => typeof s !== 'string' && s.optional);
  }
  const [text, ...others] = link;
  const at = text.indexOf(ANY);
  // An unknown part can have several segments, and be empty at the end of the link.
  if (at === 0 && !others.length && overlaps(route, others)) return true;
  if (!route.length) return false;
  if (typeof segment === 'string') {
    if (at < 0) return text === segment && overlaps(rest, others);
    return segment.startsWith(text.slice(0, at)) && reaches(rest, others);
  }
  if (segment.optional && overlaps(rest, link)) return true;
  if (at >= 0) return reaches(segment.repeatable ? route : rest, others);
  return segment.test.test(text) && overlaps(segment.repeatable ? route : rest, others);
}

/** Whether the link can go on somewhere in the route, after an unknown part. */
const reaches = (route: readonly Segment[], link: readonly string[]): boolean =>
  overlaps(route, link) || route.some((_, i) => overlaps(route.slice(i + 1), link));

/** A route for every path that no other one matches, such as `/:pathMatch(.*)*`. */
const isNotFound = ({ path, name = '', component = '', redirect }: UiRoute) => {
  const param = /^\/:(\w+)(?:\(\.[*+]\)[?*+]?|[*+])$/.exec(path)?.[1];
  return (
    param !== undefined &&
    (redirect !== undefined ||
      /^(?:pathMatch|catchAll|notFound)$/i.test(param) ||
      /not-?_?found|404/i.test(`${name} ${component}`))
  );
};

const isRelative = (link: string) => /^(?:\.|\w[^:]*$)/.test(link);

/** Whether `type` is a location of the router: a path, or an object with a path or a name. */
const isLocationType = (type: Type | undefined): boolean =>
  type?.isUnionType() === true &&
  type.getTypes().some((t) => ['hash', 'query', 'replace'].every((name) => t.getProperty(name)));

/**
 * VIBE8703: a link inside the app must match a route of `ui/src/routes.ts`. Checks what the types
 * accept as a location of the router, and the `href` of an `<a>`. A part of a link that the code
 * does not tell matches everything.
 */
export const deadLink: Rule = ({ ts, checker, root, own, report }) => {
  const file = join(root, ROUTES);
  const all = existsSync(file) ? uiRoutes(readFileSync(file, 'utf8')) : [];
  // A route whose path is not a literal can match every link.
  if (
    all instanceof Error ||
    !all.length ||
    all.some(({ dynamic }) => dynamic?.includes('path') || dynamic?.includes('children'))
  ) {
    return () => {};
  }
  const anyName = all.some(({ dynamic }) => dynamic?.includes('name'));
  const { nameInScript } = template({ ts });
  const known = all.map((route) => ({
    ...route,
    segments: parseRoute(route.path),
    notFound: isNotFound(route),
  }));

  const read = (pattern: string) =>
    globSync(pattern, { cwd: root, exclude: ['**/*.test.ts'] })
      .map((path) => readFileSync(join(root, path), 'utf8'))
      .join('\n');
  const ui = read('ui/src/**/*.ts');
  // The router gets more than the routes of the file.
  if (/\bcreateRouter\(\{[^}]*\broutes\s*:(?!\s*routes\b)/.test(ui)) return () => {};
  const hasBase = /\bcreateWebHistory\(\s*[^\s)]/.test(ui);
  let server: string | undefined;

  /** Whether the browser gets `path` from the server or as a file, not from the router. */
  function isServed(link: string, isUnknown = true): boolean {
    const [path] = link.split(/[?#]/);
    // With a base, the links of an `<a>` start with it.
    if (path === '/' && !isUnknown) return hasBase;
    if (hasBase || /\.[^/]*$/.test(path) || existsSync(join(root, 'ui/public', path))) return true;
    // `basePath` and every other path that the code of the server names belong to the server.
    server ??= read('server/src/**/*.ts');
    const first = /^\/[^/]*/.exec(path)![0];
    return (!server && isUnknown) || ["'", '"', '`'].some((q) => server!.includes(q + first));
  }

  const isDead = (link: string) =>
    /^\/(?!\/)/.test(link) &&
    !known.some((r) => !r.notFound && overlaps(r.segments, segmentsOf(link)));

  /**
   * Whether `e` is where a route leads: its `redirect`, or what its `beforeEnter` returns. The
   * types do not tell, because `defineRoutes()` gives each value its own literal type.
   */
  function isRedirect(e: Node): boolean {
    const p = e.parent;
    if (ts.isParenthesizedExpression(p) || ts.isConditionalExpression(p)) return isRedirect(p);
    const f = ts.isReturnStatement(p) ? ts.findAncestor(p, ts.isFunctionLike)! : p;
    let owner = ts.isFunctionLike(f) ? f.parent : p;
    if (ts.isArrayLiteralExpression(owner)) owner = owner.parent;
    return (
      ts.isPropertyAssignment(owner) &&
      /^(?:redirect|beforeEnter)$/.test(owner.name.getText()) &&
      ts.findAncestor(
        owner,
        (node) => ts.isCallExpression(node) && node.expression.getText() === 'defineRoutes',
      ) !== undefined
    );
  }

  const isLocation = (e: Expression) =>
    isLocationType(checker.getContextualType(e)) || isRedirect(e);

  /** The text of a string or template literal, with `ANY` for each part that is not known. */
  function literal(e: Node): string | undefined {
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
    if (!ts.isTemplateExpression(e)) return undefined;
    return e.head.text + e.templateSpans.map((span) => ANY + span.literal.text).join('');
  }

  /** The literals that the value of `e` comes from, as far as the code tells. */
  function origins(e: Node | undefined): Node[] {
    if (!e) return [];
    if (literal(e) !== undefined) return [e];
    if (ts.isParenthesizedExpression(e)) return origins(e.expression);
    if (ts.isConditionalExpression(e)) return [...origins(e.whenTrue), ...origins(e.whenFalse)];
    if (ts.isCallExpression(e)) {
      if (e.expression.getText() === 'computed') return bodyOf(e.arguments.at(0));
      return bodyOf(checker.getResolvedSignature(e).declaration?.resolve());
    }
    if (!ts.isIdentifier(e) && !ts.isPropertyAccessExpression(e)) return [];
    const symbol = ts.isShorthandPropertyAssignment(e.parent)
      ? checker.getShorthandAssignmentValueSymbol(e.parent)
      : checker.getSymbolAtLocation(e);
    const declaration = symbol?.valueDeclaration?.resolve();
    if (!declaration || !own(declaration)) return [];
    if (ts.isVariableDeclaration(declaration)) {
      return declaration.parent.flags & ts.NodeFlags.Const ? origins(declaration.initializer) : [];
    }
    if (ts.isPropertyAssignment(declaration) || ts.isShorthandPropertyAssignment(declaration)) {
      // The items of a list have one type, so they have the declaration of the first one.
      const name = declaration.name.getText();
      const list = declaration.parent.parent;
      const items = ts.isArrayLiteralExpression(list) ? list.elements : [declaration.parent];
      return items.flatMap((item) =>
        ts.isObjectLiteralExpression(item) ? origins(property(item, name)) : [],
      );
    }
    return origins(nameInScript(declaration));
  }

  /** The value that the arrow function `f` gives without a block. */
  const bodyOf = (f: Node | undefined) =>
    f && ts.isArrowFunction(f) && own(f) ? origins(f.body) : [];

  function property(object: ObjectLiteralExpression, name: string): Expression | undefined {
    for (const p of object.properties) {
      if (ts.isPropertyAssignment(p) && p.name.getText() === name) return p.initializer;
      if (ts.isShorthandPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === name)
        return p.name;
    }
    return undefined;
  }

  /** The links that `e` can stand for, each with the code to report. */
  function linksOf(e: Expression): { node: Expression; link: string }[] {
    if (ts.isParenthesizedExpression(e)) return linksOf(e.expression);
    if (ts.isConditionalExpression(e)) return [...linksOf(e.whenTrue), ...linksOf(e.whenFalse)];
    const text = literal(e);
    if (text !== undefined) return [{ node: e, link: text }];
    const type = checker.getTypeAtLocation(e);
    const values = (type.isUnionType() ? type.getTypes() : [type]).flatMap((t) =>
      t.isStringLiteralType() ? [t.value] : [],
    );
    const links = values.length ? values : origins(e).map((origin) => literal(origin)!);
    return links.map((link) => ({ node: e, link }));
  }

  const fail = (node: Node, link: string) => {
    const text = link.replaceAll(ANY, '…');
    const [what, fix] = isRelative(link)
      ? [
          `\`${text}\` has no \`/\` at the start. The router does not add the path of the page, so this leads to \`/${text.replace(/^(?:\.\.?\/)+/, '')}\``,
          'Write the whole path, or link by name',
        ]
      : [
          `\`${text}\` matches no route of the app, so it leads to an empty or a not-found page`,
          'Correct the path. `vibejs routes --kind ui` lists the routes',
        ];
    report(node, vibeError('VIBE8703', { what, fix }));
  };

  /** Reports a link of the browser to a page of the router, which starts the app again. */
  const failReload = (node: Node, link: string, fix: string) =>
    report(
      node,
      vibeError('VIBE8703', {
        what: `\`${link.replaceAll(ANY, '…')}\` is a page of this app, and this loads the whole app again: what the user typed and all loaded data are lost`,
        fix,
      }),
    );

  /** Whether the router shows `link`, by a route with a fixed start, and nothing else answers it. */
  const isPage = (link: string) =>
    /^\/(?!\/)/.test(link) &&
    !isServed(link, false) &&
    known.some(
      ({ segments, notFound }) =>
        !notFound &&
        (typeof segments[0] === 'string' || !segments.length) &&
        overlaps(segments, segmentsOf(link)),
    );

  /** Checks a location of the router; its literals are checked where they are. */
  function checkLocation(e: Expression): void {
    if (!isLocation(e)) return;
    const dead = linksOf(e).find(
      ({ node, link }) => literal(node) === undefined && (isDead(link) || isRelative(link)),
    );
    if (dead) fail(dead.node, dead.link);
  }

  /** Checks `<a href>`, whose attributes are `element`. */
  function checkAnchor(element: ObjectLiteralExpression): void {
    const href = property(element, 'href');
    if (!href || property(element, 'download')) return;
    // A handler can do the navigation itself, and `v-bind` can bring one.
    const isPlain =
      !['target', 'onClick', 'rel'].some((name) => property(element, name)) &&
      !element.properties.some((p) => ts.isSpreadAssignment(p));
    for (const { node, link } of linksOf(href)) {
      if (isDead(link) && !isServed(link)) fail(node, link);
      else if (isPlain && isPage(link)) {
        failReload(node, link, 'Use `<RouterLink to="…">` from `@usevibejs/ui/router`');
      }
    }
  }

  /**
   * Checks `location.href = …` and `location.assign(…)` in a component. After a login, a logout or
   * a change of the language the app has to start again.
   */
  function checkLocationObject(node: Node, value: Expression): void {
    if (!node.getSourceFile().spanMap) return;
    const f = ts.findAncestor(node, ts.isFunctionLike) ?? node;
    if (
      /(?:sign|log)_?(?:in|out)|session|locale|language|reload/i.test(
        (ts.isVariableDeclaration(f.parent) ? f.parent : f).getText(),
      )
    )
      return;
    const page = linksOf(value).find(({ link }) => isPage(link));
    if (page)
      failReload(node, page.link, 'Call `router.push()` with the `router` of `useRouter()`');
  }

  /** Checks a route name whose type is any string, as in the `redirect` of a route. */
  function checkName(name: Expression, location: ObjectLiteralExpression): void {
    if (anyName || !ts.isStringLiteral(name)) return;
    const isUntyped = checker.getContextualType(name)?.id === checker.getStringType().id;
    if (!(isUntyped ? isLocation(location) : isRedirect(location))) return;
    const route = known.find((r) => r.name === name.text);
    if (!route) return fail(name, `name: '${name.text}'`);
    const params = property(location, 'params');
    if (params && !ts.isObjectLiteralExpression(params)) return;
    const given = params?.properties ?? [];
    if ([...location.properties, ...given].some((p) => ts.isSpreadAssignment(p))) return;
    const missing = route.segments.find(
      (s): s is Param =>
        typeof s !== 'string' &&
        !s.optional &&
        !given.some((p) => 'name' in p && p.name.getText() === s.name),
    );
    if (missing) fail(name, `name: '${name.text}' without the param ${missing.name}`);
  }

  return (node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateExpression(node)
    ) {
      const link = literal(node)!;
      if (!isDead(link) && !isRelative(link)) return;
      const p = node.parent;
      const inPath = ts.isPropertyAssignment(p) && p.name.getText() === 'path';
      if (isLocation(inPath && ts.isObjectLiteralExpression(p.parent) ? p.parent : node)) {
        fail(node, link);
      }
    } else if (ts.isPropertyAssignment(node)) {
      const name = node.name.getText();
      if (name === 'to' || name === 'redirect') checkLocation(node.initializer);
      if (name === 'name' && ts.isObjectLiteralExpression(node.parent)) {
        checkName(node.initializer, node.parent);
      }
    } else if (ts.isBinaryExpression(node)) {
      if (
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        /^(?:(?:window|document)\.)?location(?:\.href)?$/.test(node.left.getText())
      ) {
        checkLocationObject(node, node.right);
      }
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const first = node.arguments.at(0);
      if (!first) return;
      if (ts.isPropertyAccessExpression(callee)) {
        if (/^(?:push|replace|resolve)$/.test(callee.name.text)) checkLocation(first);
        if (/^(?:window\.)?location\.(?:assign|replace)$/.test(callee.getText())) {
          checkLocationObject(node, first);
        }
      } else if (
        callee.getText() === '__vibe.el(__vibe.tags.a)' &&
        ts.isObjectLiteralExpression(first)
      ) {
        checkAnchor(first);
      }
    }
  };
};
