import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { AsExpression, Expression, Node, TemplateExpression } from 'typescript/ast';
import { rel } from '../check/parse.ts';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { names } from './names.ts';
import { written } from './template.ts';

/** Elements that load the file in their `src`; the `src` of an `<iframe>` can be a page. */
const FILE_TAG = /^__vibe\.el\(__vibe\.tags\.(?:img|source|video|audio|track)\)$/;
/** Names of values that have no character with a meaning in an address. */
const SAFE =
  /(?:id|token|sig|signature|key|code|hash|lang|locale|slug|page|cursor|limit|offset|sort|order|status|kind|type|date|day|month|encoded)$/i;

/**
 * VIBE8703, the addresses that need no route: a picture whose file is not there, text in a query
 * without encoding, and a value of the query that is taken as one string although it can be a list.
 */
export const address: Rule = (ctx) => {
  const { ts, checker, root, report } = ctx;
  const { bare, declarationOf } = names(ctx);
  const fail = (node: Node, what: string, fix: string) =>
    report(node, vibeError('VIBE8703', { what, fix }));

  /** Whether a `public` folder next to `file` or above it has `path`. */
  function isPublic(file: string, path: string): boolean {
    for (let dir = dirname(file); dir.length >= root.length; dir = dirname(dir)) {
      if (existsSync(join(dir, 'public', path))) return true;
    }
    return false;
  }

  /** Whether the settings of Vite or the server can give the files at `path` from another place. */
  function isElsewhere(path: string): boolean {
    const settings = ['ui/vite.config.ts', 'vite.config.ts'].map((name) => join(root, name));
    if (
      settings.some(
        (file) => existsSync(file) && /\b(?:base|publicDir)\s*:/.test(readFileSync(file, 'utf8')),
      )
    ) {
      return true;
    }
    const first = /^\/[^/]*/.exec(path)![0];
    return ctx.sources.names().some((name) => {
      const isServer = rel(root, name).startsWith('server/');
      return isServer && ["'", '"', '`'].some((q) => ctx.sources.read(name).includes(q + first));
    });
  }

  /** `<img src="/logo.png">`. */
  function checkFile(value: Expression): void {
    if (!ts.isStringLiteral(value)) return;
    const [path] = value.text.split(/[?#]/);
    if (!/\.\w+$/.test(path) || /^(?:\w+:|\/\/)/.test(path)) return;
    const file = value.getSourceFile().fileName;
    // The compiler imports a relative address, and leaves every other one to the browser.
    if (path.startsWith('.')) {
      if (existsSync(resolve(dirname(file), path))) return;
      return fail(
        value,
        `There is no file \`${path}\` next to this component, so the build stops`,
        'Add the file, or correct the address',
      );
    }
    if (isPublic(file, path) || isElsewhere(path)) return;
    fail(
      value,
      `There is no file \`${path}\` in \`ui/public\`, so the page cannot show it`,
      'Add the file to `ui/public`, or correct the address',
    );
  }

  /** Whether `e` is free text: a plain `string` that no function has encoded. */
  function isText(e: Expression): boolean {
    const node = bare(e);
    if (ts.isCallExpression(node)) {
      const f = node.expression;
      return (
        ts.isPropertyAccessExpression(f) &&
        /^(?:trim|toLowerCase|toUpperCase)$/.test(f.name.text) &&
        isText(f.expression)
      );
    }
    const isAccess = ts.isPropertyAccessExpression(node);
    if (!isAccess && !ts.isIdentifier(node)) return false;
    const name = isAccess ? (node.name.text === 'value' ? node.expression : node.name) : node;
    if (SAFE.test(name.getText())) return false;
    const type = checker.getTypeAtLocation(node);
    if (!type.isIntrinsicType() || type.intrinsicName !== 'string') return false;
    const d = declarationOf(node);
    return d && ts.isVariableDeclaration(d) && d.initializer ? isText(d.initializer) : true;
  }

  /** `` `/projects?q=${text}` ``. */
  function checkQuery(node: TemplateExpression): void {
    const file = node.getSourceFile();
    if (!file.spanMap && !rel(root, file.fileName).startsWith('ui/')) return;
    let before = node.head.text;
    for (const { expression: e, literal } of node.templateSpans) {
      const expression = written(ctx, e);
      if (/\?(?:.*&)?[\w-]+=$/s.test(before) && isText(expression)) {
        const text = expression.getText();
        fail(
          expression,
          `\`${text}\` goes into the address as it is, so a \`&\`, \`#\`, \`+\` or \`%\` in it cuts or changes the value`,
          `Write \`\${encodeURIComponent(${text})}\`, or give the router \`{ query: { … } }\``,
        );
      }
      before += `~${literal.text}`;
    }
  }

  /** `route.query.q as string`. */
  function checkCast({ expression, type }: AsExpression): void {
    if (!/^string(?:\s*\||$)/.test(type.getText())) return;
    const value = bare(expression);
    if (!/\bquery\b/.test(value.getText())) return;
    const from = checker.getTypeAtLocation(value);
    if (!from.isUnionType() || !from.getTypes().some((t) => checker.isArrayType(t))) return;
    const text = value.getText();
    fail(
      expression,
      `\`${text}\` is a list when the address has the key twice, as in \`?q=a&q=b\`, and \`as\` only hides that, so a method of a string throws here`,
      `Ask for it: \`typeof ${text} === 'string' ? ${text} : ''\``,
    );
  }

  return (node) => {
    if (ts.isTemplateExpression(node)) return checkQuery(node);
    if (ts.isAsExpression(node)) return checkCast(node);
    if (!ts.isCallExpression(node) || !FILE_TAG.test(node.expression.getText())) return;
    for (const attributes of node.arguments) {
      attributes.forEachChild((p) => {
        if (ts.isPropertyAssignment(p) && /^(?:src|poster)$/.test(p.name.getText())) {
          checkFile(p.initializer);
        }
      });
    }
  };
};
